/**
 * Scheda persona: quello che prima si andava a cercare in altre pagine. Le ore del mese, i saldi, i cedolini e le
 * dotazioni sono in sola lettura e arrivano dagli stessi conti di Presenze, Ferie e Paghe; da qui si va a cambiarli.
 */
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, FileText } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { HrQueryError } from "@/components/hr/HrQueryError";
import { MezziInCaricoProfilo } from "@/components/mezzi/MezziInCaricoProfilo";
import { useContrattiPersonale } from "@/hooks/useContrattiPersonale";
import { useGiornate } from "@/hooks/useGiornate";
import { useHrFestivita } from "@/hooks/useHrFestivita";
import { useMezziInCaricoA } from "@/hooks/useMezzi";
import { oggiRoma } from "@/hooks/useOperai";
import { useRegistroPersonale } from "@/hooks/useRegistroPersonale";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { apriDocumentoPaghe } from "@/lib/paghe/apriDocumentoPaghe";
import { etichettaMensilita } from "@/lib/paghe/mensilita";
import { periodoMensile } from "@/lib/personale/hrMensile";
import { giornataDaVerificare, giorniMese, orePresenze, spostaMese, statoPresenzaHr } from "@/lib/personale/presenze";
import { readAllPages } from "@/lib/personale/readAllPages";
import type { MovimentoEdile, RigaRegistro } from "@/lib/personale/registroEdile";
import { saldoRichiesta, type TipoConSaldo } from "@/lib/personale/saldoRichiesta";
import { cn } from "@/lib/utils";
import type { HrProfilo } from "@/types/hr";
import { SezioneScheda } from "./CampiScheda";

function Numeri({ voci }: { voci: { nome: string; valore: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-3 divide-x rounded-lg border bg-muted/40">
      {voci.map((v) => <div key={v.nome} className="min-w-0 px-3 py-2"><dt className="truncate text-xs text-muted-foreground">{v.nome}</dt><dd className="truncate text-base font-semibold tabular-nums">{v.valore}</dd></div>)}
    </dl>
  );
}

/** Quanto resta oggi: lo stesso conto che vede chi approva una richiesta. */
export function SaldiPersona({ persona }: { persona: HrProfilo }) {
  const t = useT();
  const registro = useRegistroPersonale(persona.company_id, persona.id);
  const contratti = useContrattiPersonale(persona.company_id, persona.id);
  const festivita = useHrFestivita();
  const fonti = [registro, contratti, festivita], oggi = oggiRoma();
  if (fonti.some((q) => q.isLoading)) return <Skeleton className="h-14 w-full rounded-lg" />;
  if (fonti.some((q) => q.isError)) return <HrQueryError label={t("Saldo non disponibile")} onRetry={() => fonti.forEach((q) => void q.refetch())} />;
  const scritto: Record<TipoConSaldo, unknown> = { ferie: persona.ferie_residue, permesso: persona.permessi_residui_ore, rol: persona.rol_residuo_ore };
  const saldo = (tipo: TipoConSaldo) => {
    const s = saldoRichiesta({
      richiesta: { tipo, data_inizio: oggi, data_fine: oggi, ore_richieste: null }, persona, oggi, contratti: contratti.data ?? [], festivita: festivita.data ?? [],
      movimenti: (registro.data ?? []).filter((r) => r.tipo === "movimento") as RigaRegistro<MovimentoEdile>[],
    });
    // Un saldo mai scritto non è zero.
    if (!s.attuale && scritto[tipo] == null && !(registro.data ?? []).length) return "—";
    return s.attuale === 1 && s.unita === "giorni" ? t("1 giorno") : `${s.attuale.toLocaleString(intlCampo(), { maximumFractionDigits: 2 })} ${s.unita === "giorni" ? t("giorni") : t("ore")}`;
  };
  return <Numeri voci={[{ nome: t("Ferie residue"), valore: saldo("ferie") }, { nome: t("Permessi residui"), valore: saldo("permesso") }, { nome: t("ROL residui"), valore: saldo("rol") }]} />;
}

const LUNEDI = new Date(Date.UTC(2026, 0, 5));

/** Il mese della persona come un calendario da parete: ore o motivo dell'assenza, giorno per giorno. */
export function PresenzePersona({ persona }: { persona: HrProfilo }) {
  const t = useT();
  const oggi = oggiRoma();
  const [mese, setMese] = useState(oggi.slice(0, 7));
  const { inizio, fine } = periodoMensile(mese);
  const q = useGiornate(inizio, fine);
  const giorni = useMemo(() => new Map((q.data ?? []).filter((g) => g.profilo_id === persona.id).map((g) => [g.data, g])), [q.data, persona.id]);
  const righe = [...giorni.values()];
  const ore = righe.reduce((s, g) => s + Number(g.ore_lavorate ?? 0), 0), extra = righe.reduce((s, g) => s + Number(g.ore_straordinario ?? 0), 0);
  const nomeMese = new Date(`${mese}-15T12:00:00`).toLocaleDateString(intlCampo(), { month: "long", year: "numeric" });
  return (
    <SezioneScheda titolo={t("Presenze del mese")} azione={
      <div className="flex shrink-0 items-center gap-1">
        <Button type="button" size="icon" variant="outline" className="h-8 w-8 max-sm:h-11 max-sm:w-11" aria-label={t("Mese precedente")} onClick={() => setMese(spostaMese(mese, -1))}><ChevronLeft className="h-4 w-4" aria-hidden="true" /></Button>
        <span className="min-w-28 text-center text-sm font-medium" aria-live="polite">{nomeMese}</span>
        <Button type="button" size="icon" variant="outline" className="h-8 w-8 max-sm:h-11 max-sm:w-11" aria-label={t("Mese successivo")} disabled={mese >= oggi.slice(0, 7)} onClick={() => setMese(spostaMese(mese, 1))}><ChevronRight className="h-4 w-4" aria-hidden="true" /></Button>
      </div>
    }>
      {q.isError ? <HrQueryError label={t("Presenze non disponibili")} onRetry={() => void q.refetch()} /> : q.isLoading ? <Skeleton className="h-64 w-full rounded-lg" /> : <>
        <Numeri voci={[{ nome: t("Ore lavorate"), valore: righe.length ? orePresenze(ore) : "—" }, { nome: t("Straordinario"), valore: righe.length ? orePresenze(extra) : "—" }, { nome: t("Giornate registrate"), valore: righe.length }]} />
        <div className="overflow-hidden rounded-lg border">
          <div aria-hidden="true" className="grid grid-cols-7 border-b bg-muted/40 text-center text-[11px] text-muted-foreground">
            {Array.from({ length: 7 }, (_, i) => <span key={i} className="py-1">{new Date(LUNEDI.getTime() + i * 86_400_000).toLocaleDateString(intlCampo(), { weekday: "short", timeZone: "UTC" })}</span>)}
          </div>
          <ol className="grid grid-cols-7">
            {giorniMese(mese).map((d, i) => {
              if (!d) return <li key={i} aria-hidden="true" className="min-h-12 border-b border-r bg-muted/20" />;
              const g = giorni.get(d), stato = g && statoPresenzaHr(g.stato), daVedere = !!g && giornataDaVerificare(g, oggi);
              const conOre = g?.ore_lavorate != null && Number(g.ore_lavorate) > 0;
              return (
                <li key={d} className={cn("min-h-12 border-b border-r px-1 py-0.5 text-[11px] leading-tight", d === oggi && "bg-primary/10", i % 7 > 4 && "bg-muted/30")}
                  title={stato ? t(stato.label) : undefined}>
                  <span className="text-muted-foreground">{Number(d.slice(8))}</span>{daVedere && <span className="ml-0.5 font-bold text-orange-700 dark:text-orange-300" title={t("Da verificare")} aria-label={t("Da verificare")}>!</span>}
                  {conOre && <span className="block font-semibold tabular-nums">{orePresenze(Number(g!.ore_lavorate))}</span>}
                  {stato && !conOre && <span className="block truncate text-muted-foreground">{t(stato.label)}</span>}
                </li>
              );
            })}
          </ol>
        </div>
        <Link className="inline-block text-sm font-medium text-primary underline-offset-4 hover:underline" to={`/azienda/personale?tab=presenze&vista_presenze=mensile&mese=${mese}`}>{t("Correggi in Presenze")}</Link>
      </>}
    </SezioneScheda>
  );
}

type RigaCedolino = { id: string; mese: number; anno: number; lordo: number | null; netto: number | null; stato: string; documento_id: string | null; mensilita: string | null };
const STATO_CEDOLINO: Record<string, { nome: string; classe: string }> = {
  bozza: { nome: "Bozza", classe: "text-muted-foreground" },
  emesso: { nome: "Da pagare", classe: "text-orange-700 dark:text-orange-300" },
  pagato: { nome: "Pagato", classe: "text-emerald-700 dark:text-emerald-300" },
};

/** Solo per chi vede già i cedolini: la voce non compare agli altri. */
export function PagamentiPersona({ persona }: { persona: HrProfilo }) {
  const t = useT();
  return <SezioneScheda titolo={t("Cedolini e pagamenti")}><TabellaPagamenti persona={persona} /></SezioneScheda>;
}

/** I cedolini in fila, dal più recente. `massimo` = solo gli ultimi, per la pagina della persona. */
export function TabellaPagamenti({ persona, massimo }: { persona: HrProfilo; massimo?: number }) {
  const t = useT();
  const q = useQuery({
    queryKey: ["cedolini", persona.company_id, "persona", persona.employee_id],
    enabled: !!persona.employee_id,
    queryFn: ({ signal }) => readAllPages<RigaCedolino>((da, a) => supabase.from("cedolini").select("id, mese, anno, lordo, netto, stato, documento_id, mensilita")
      .eq("company_id", persona.company_id).eq("employee_id", persona.employee_id!).order("anno", { ascending: false }).order("mese", { ascending: false }).order("id")
      .range(da, a).abortSignal(signal).overrideTypes<RigaCedolino[], { merge: false }>()),
  });
  const righe = (q.data ?? []).slice(0, massimo);
  return (
    <>
      {q.isError ? <HrQueryError label={t("Cedolini non disponibili")} onRetry={() => void q.refetch()} /> : q.isLoading ? <Skeleton className="h-40 w-full rounded-lg" />
        : !righe.length ? <p className="py-6 text-center text-sm text-muted-foreground">{t("Nessun cedolino per questa persona.")}</p> : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full whitespace-nowrap text-sm">
              <thead className="border-b bg-muted/40 text-xs text-muted-foreground"><tr>
                <th scope="col" className="px-3 py-2 text-left font-medium">{t("Mese")}</th><th scope="col" className="px-3 py-2 text-right font-medium max-sm:hidden">{t("Lordo")}</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">{t("Netto")}</th><th scope="col" className="px-3 py-2 text-left font-medium">{t("Stato")}</th><th scope="col"><span className="sr-only">{t("Documento")}</span></th>
              </tr></thead>
              <tbody className="divide-y">{righe.map((c) => {
                const stato = STATO_CEDOLINO[c.stato];
                return (
                  <tr key={c.id}>
                    <td className="px-3 py-1.5"><Link className="font-medium hover:underline" to={`/azienda/personale?tab=cedolini&anno=${c.anno}&mese=${c.mese}`}>
                      {new Date(c.anno, c.mese - 1, 15).toLocaleDateString(intlCampo(), { month: "long", year: "numeric" })}</Link>
                      {c.mensilita && c.mensilita !== "ordinaria" && <span className="ml-1 text-xs text-muted-foreground">{t(etichettaMensilita(c.mensilita))}</span>}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums max-sm:hidden">{c.lordo == null ? "—" : formatCurrency(Number(c.lordo))}</td>
                    <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{c.netto == null ? "—" : formatCurrency(Number(c.netto))}</td>
                    <td className={cn("px-3 py-1.5 text-xs font-medium", stato?.classe)}>{stato ? t(stato.nome) : c.stato}</td>
                    <td className="px-1 py-1 text-right">{c.documento_id && <Button type="button" size="icon" variant="ghost" className="h-8 w-8 max-sm:h-11 max-sm:w-11" aria-label={t("Apri il documento")}
                      onClick={() => apriDocumentoPaghe(c.documento_id!).catch(() => toast.error(t("Non riesco ad aprire il documento. Riprova tra poco.")))}><FileText className="h-4 w-4" aria-hidden="true" /></Button>}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
        )}
    </>
  );
}

/** Mezzi e attrezzi in carico; si assegnano dalla scheda del mezzo. */
export function DotazioniPersona({ profiloId }: { profiloId: string }) {
  const t = useT();
  const { data, isLoading, isError, refetch } = useMezziInCaricoA(profiloId);
  if (isError) return <HrQueryError label={t("Dotazioni non disponibili")} onRetry={() => void refetch()} />;
  if (isLoading) return <Skeleton className="h-24 w-full rounded-lg" />;
  if (data?.length) return <MezziInCaricoProfilo hrProfiloId={profiloId} />;
  return <p className="py-6 text-center text-sm text-muted-foreground">{t("Nessun mezzo o attrezzo in carico.")} <Link className="font-medium text-primary underline-offset-4 hover:underline" to="/azienda/mezzi">{t("Apri i mezzi")}</Link></p>;
}
