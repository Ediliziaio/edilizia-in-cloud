/**
 * La quadratura dello scadenzario (30/11/2026).
 *
 * Una riga sola, sopra l'elenco: i numeri che devono stare a zero, e quanti non
 * lo sono. Aperta, mostra ogni distinta Ri.Ba. che la banca ha addebitato
 * accanto alle Ri.Ba. che risultano per quella scadenza — la banca è l'unica
 * prova di quello che è uscito davvero.
 *
 * Su Impresa Vulcano, con questo confronto, la spia si sarebbe accesa il 31
 * agosto: la banca aveva ritirato 49.287,74 € e la piattaforma ne contava
 * 24.616. Se n'è accorto il titolare tre mesi dopo, guardando l'estratto conto.
 *
 * Se tutto è a zero il riquadro non c'è: niente rumore per chi ha i conti in
 * ordine. Con una sola eccezione, dal 01/12/2026: i mesi che la banca NON copre
 * si dicono comunque. Da gennaio al 18 agosto su Vulcano il confronto non
 * guardava niente e taceva, e il silenzio sembrava «tutto a posto»: un
 * controllo che non può guardare deve dirlo, e offrire l'estratto conto.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, CircleHelp, EyeOff, Landmark, UploadCloud } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import {
  DOVE_QUADRATURA, raggruppaDistinte, scartoGrave, vociDaMostrare,
  type ChiaveQuadratura, type Quadratura, type RigaDistinta,
} from "@/lib/finance/quadraturaScadenzario";
import {
  coperturaDaDire, periodiScoperti, puoCaricareSubito, senzaContoCollegato,
  type CoperturaBanca,
} from "@/lib/finance/coperturaBanca";
import { useManualTreasury } from "@/hooks/useManualTreasury";
import { BankStatementImportDialog } from "@/components/tesoreria/BankStatementImportDialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

// Le due funzioni sono del 30/11/2026 e in `types.ts` non ci sono: su questo
// progetto i tipi generati non si rigenerano a ogni migrazione.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export function QuadraturaScadenzario({ companyId }: { companyId: string | null | undefined }) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  const [importaAperto, setImportaAperto] = useState(false);
  const { accounts } = useManualTreasury();
  const quadratura = useQuery<Quadratura>({
    queryKey: ["scadenzario", "quadratura", companyId],
    enabled: !!companyId,
    staleTime: 120_000,
    queryFn: async () => {
      const { data, error } = await db.rpc("scadenzario_quadratura", { p_company_id: companyId });
      if (error) throw new Error(error.message);
      return data as Quadratura;
    },
  });
  // I mesi che la banca non copre: si chiedono sempre, perché è l'unica voce
  // che va detta anche quando tutto il resto è a zero.
  const copertura = useQuery<CoperturaBanca>({
    queryKey: ["scadenzario", "banca-copertura", companyId],
    enabled: !!companyId,
    staleTime: 300_000,
    queryFn: async () => {
      const { data, error } = await db.rpc("banca_copertura", { p_company_id: companyId });
      if (error) throw new Error(error.message);
      return (data ?? {}) as CoperturaBanca;
    },
  });
  const distinte = useQuery<RigaDistinta[]>({
    queryKey: ["scadenzario", "quadratura-distinte", companyId],
    enabled: !!companyId && aperto,
    staleTime: 120_000,
    queryFn: async () => {
      const { data, error } = await db.rpc("riba_quadratura_distinte", { p_company_id: companyId });
      if (error) throw new Error(error.message);
      return (data ?? []) as RigaDistinta[];
    },
  });

  const ETICHETTE: Record<ChiaveQuadratura, string> = {
    distinte_con_scarto: t("addebiti Ri.Ba./RID che non quadrano"),
    distinte_non_riconciliate: t("distinte Ri.Ba. da abbinare"),
    rid_non_abbinati: t("addebiti RID da abbinare"),
    note_credito_scollegate: t("note di credito da collegare"),
    fatture_non_registrate: t("fatture ricevute da registrare"),
    rate_senza_data: t("rate senza scadenza"),
    uscite_banca_non_abbinate: t("uscite in banca da abbinare"),
  };

  const voci = vociDaMostrare(quadratura.data);
  const periodi = periodiScoperti(copertura.data);
  const scoperto = coperturaDaDire(copertura.data);
  const senzaConto = senzaContoCollegato(copertura.data);
  const conto = accounts[0];
  const siPuoCaricare = puoCaricareSubito(copertura.data?.conti_manuali) && !!conto;

  // Il riquadro c'è se c'è qualcosa da dire: un numero fuori posto, oppure un
  // periodo che la banca non copre. I mesi scoperti si dicono anche quando i
  // contatori non si leggono: è la stessa lezione, un passo più avanti.
  if (quadratura.isLoading) return null;
  if (voci.length === 0 && !scoperto) return null;

  const gruppi = raggruppaDistinte(distinte.data ?? []);

  return (
    <section aria-label={t("Quadratura dello scadenzario")}
      className="rounded-xl border border-amber-300 bg-amber-50/60 px-3 py-2 dark:border-amber-500/40 dark:bg-amber-500/10">
      <div className="flex flex-wrap items-center gap-2">
        <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" />
        <span className="text-xs font-semibold text-amber-900 dark:text-amber-200">
          {voci.length === 0 ? t("Il confronto con la banca non copre tutto l'anno") : t("Lo scadenzario non è completo")}
        </span>
        <Button type="button" size="sm" variant="ghost" aria-expanded={aperto}
          className="ml-auto h-7 gap-1 px-2 text-xs text-amber-900 hover:bg-amber-100 dark:text-amber-200"
          onClick={() => setAperto((v) => !v)}>
          {aperto ? <ChevronDown aria-hidden="true" className="h-3.5 w-3.5" /> : <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />}
          {t("Confronto con la banca")}
        </Button>
      </div>

      {voci.length > 0 && <div className="mt-1.5 flex flex-wrap gap-1.5">
        {voci.map(({ chiave, voce }) => {
          const cifra = chiave === "distinte_con_scarto"
            ? (voce.scarto_massimo ? `${t("fino a")} ${formatCurrency(voce.scarto_massimo)}` : "")
            : (voce.importo ? formatCurrency(voce.importo) : "");
          const dove = DOVE_QUADRATURA[chiave];
          const contenuto = <>
            <span className="font-semibold tabular-nums">{voce.quante}</span>
            <span>{ETICHETTE[chiave]}</span>
            {cifra && <span className="font-medium tabular-nums text-amber-800 dark:text-amber-300">{cifra}</span>}
          </>;
          const classi = "inline-flex items-center gap-1 rounded-md border border-amber-300/70 bg-white/70 px-2 py-1 text-[11px] text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/30 dark:text-amber-200";
          return dove
            ? <Link key={chiave} to={dove} className={cn(classi, "hover:border-amber-400 hover:bg-white dark:hover:bg-amber-950/50")}>{contenuto}</Link>
            : <span key={chiave} className={classi}>{contenuto}</span>;
        })}
      </div>}

      {/* I mesi che la banca non copre. Non è un numero fuori posto: è il
          confronto che su quel periodo non ha guardato niente, e finché non si
          dice sembra che lì tutto torni. Il pulsante porta all'import
          dell'estratto conto, che esiste già. */}
      {scoperto && <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5 border-t border-amber-300/60 pt-1.5 text-xs text-amber-900 dark:border-amber-500/30 dark:text-amber-200">
        <EyeOff aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
        <span className="min-w-0 flex-1 basis-[18rem]">
          {senzaConto
            ? t("Nessun conto bancario collegato: il confronto con la banca non c'è.")
            : t("Non ho i movimenti della banca {periodi}: il confronto con la banca non copre quel periodo.", {
                periodi: periodi
                  .map((p) => t("dal {dal} al {al}", { dal: formatDateIt(p.dal ?? ""), al: formatDateIt(p.al ?? "") }))
                  .join(", "),
              })}
        </span>
        {siPuoCaricare
          ? <Button type="button" size="sm" variant="outline"
              className="ml-auto h-7 shrink-0 gap-1 border-amber-300 bg-white/70 px-2 text-xs text-amber-900 hover:bg-white dark:border-amber-500/40 dark:bg-amber-950/30 dark:text-amber-200"
              onClick={() => setImportaAperto(true)}>
              <UploadCloud aria-hidden="true" className="h-3.5 w-3.5" />
              {t("Carica l'estratto conto")}
            </Button>
          : <Link to="/azienda/tesoreria" className="ml-auto shrink-0 underline underline-offset-2">
              {t("Crea un conto e carica l'estratto conto")}
            </Link>}
      </div>}

      {conto && <BankStatementImportDialog
        account={conto}
        open={importaAperto}
        onOpenChange={setImportaAperto}
        onImported={() => { void copertura.refetch(); void quadratura.refetch(); void distinte.refetch(); }}
      />}

      {aperto && <div className="mt-2 overflow-x-auto rounded-lg border bg-card">
        {distinte.isLoading ? <p className="p-3 text-xs">{t("Caricamento…")}</p>
          : distinte.isError ? <p role="alert" className="p-3 text-xs text-destructive">
              {t("Confronto non disponibile.")} <Button variant="link" size="sm" onClick={() => void distinte.refetch()}>{t("Riprova")}</Button>
            </p>
          : <table className="w-full whitespace-nowrap text-left text-xs [&_td]:px-2.5 [&_th]:px-2.5 [&_td]:py-1 [&_th]:py-1.5">
              <thead className="bg-muted/50 text-[11px]"><tr>
                <th><Landmark aria-hidden="true" className="mr-1 inline h-3 w-3" />{t("Addebito della banca")}</th>
                <th className="text-right">{t("Addebitato")}</th>
                <th className="text-right">{t("Nelle nostre rate")}</th>
                <th className="text-right">{t("Scarto")}</th>
                <th>{t("Abbinata")}</th>
              </tr></thead>
              {([
                { righe: gruppi.daVerificare, etichetta: t("Da verificare"), Icona: AlertTriangle, classi: "bg-red-50 text-red-800 dark:bg-red-950/30 dark:text-red-300" },
                { righe: gruppi.aPosto, etichetta: t("Quadrano"), Icona: CheckCircle2, classi: "bg-emerald-50/70 text-emerald-800 dark:bg-emerald-950/20 dark:text-emerald-300" },
                { righe: gruppi.senzaAddebito, etichetta: t("Non ancora confrontabili"), Icona: CircleHelp, classi: "bg-muted/40 text-muted-foreground" },
              ] as const).map(({ righe, etichetta, Icona, classi }) => righe.length === 0 ? null : (
                <tbody key={etichetta} className="border-t">
                  <tr className={classi}>
                    <td colSpan={5} className="!py-1 text-[11px] font-semibold uppercase tracking-wide">
                      <Icona aria-hidden="true" className="mr-1 inline h-3 w-3" />{etichetta}
                      <span className="ml-1 font-normal normal-case tabular-nums opacity-80">({righe.length})</span>
                    </td>
                  </tr>
                  {righe.map((r, i) => {
                    const scarto = r.scarto ?? 0;
                    const grave = scartoGrave(r.scarto);
                    return <tr key={`${r.movimento_id ?? r.strumento}-${r.riga}-${r.data_distinta ?? ""}-${i}`} className="border-t">
                      <td><span className="mr-1.5 rounded bg-muted px-1 py-0.5 text-[10px] uppercase text-muted-foreground">{r.strumento === "rid" ? t("RID") : t("Ri.Ba.")}</span>
                        {r.data_distinta ? formatDateIt(r.data_distinta)
                        : r.riga === "futura" ? t("Non ancora addebitate")
                        : r.riga === "senza_distinta" ? t("Scadute e mai addebitate")
                        : t("Senza scadenza")}
                        <span className="ml-1.5 text-muted-foreground">{r.riba_nostre === 0 && r.riga === "distinta" ? t("nessuna rata nostra") : t("{n} rate", { n: r.riba_nostre })}</span>
                        {/* La causale della banca, dove non c'è nessuna rata da
                            mostrare: dice quale addebito andare a cercare. */}
                        {r.riba_nostre === 0 && r.causale
                          ? <span className="ml-1.5 text-[10px] text-muted-foreground">{r.causale.slice(0, 48)}</span>
                          : null}</td>
                      <td className="text-right tabular-nums">{r.importo_banca != null ? formatCurrency(r.importo_banca) : "—"}</td>
                      <td className="text-right tabular-nums">{formatCurrency(r.importo_nostro)}</td>
                      <td className={cn("text-right font-semibold tabular-nums", grave && "text-destructive")}>
                        {r.scarto == null ? "—" : formatCurrency(scarto)}
                        {r.scarto_pct != null && grave ? ` (${r.scarto_pct > 0 ? "+" : ""}${r.scarto_pct}%)` : ""}
                      </td>
                      <td>{r.data_distinta == null ? "—"
                        : r.riconciliata
                          ? <Badge variant="outline" className="border-emerald-300 bg-emerald-50 px-1.5 text-[10px] font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">{t("sì")}</Badge>
                          : <Badge variant="outline" className="border-red-300 bg-red-50 px-1.5 text-[10px] font-medium text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">{t("no")}</Badge>}</td>
                    </tr>;
                  })}
                </tbody>
              ))}
            </table>}
        <p className="border-t px-2.5 py-1.5 text-[11px] text-muted-foreground">
          {t("Una distinta Ri.Ba. è il blocco che la banca ritira in un giorno; un RID è un singolo addebito, accoppiato a una rata dello stesso importo entro una settimana dalla scadenza, e solo quando la scelta è unica. «Scadute e mai addebitate» comprende anche il periodo precedente al collegamento della banca, che non si può confrontare.")}
        </p>
      </div>}
    </section>
  );
}
