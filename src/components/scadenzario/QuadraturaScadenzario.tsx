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
 * ordine.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ChevronDown, ChevronRight, Landmark } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import {
  scartoGrave, vociDaMostrare,
  type ChiaveQuadratura, type Quadratura, type RigaDistinta,
} from "@/lib/finance/quadraturaScadenzario";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

// Le due funzioni sono del 30/11/2026 e in `types.ts` non ci sono: su questo
// progetto i tipi generati non si rigenerano a ogni migrazione.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

const DOVE: Record<ChiaveQuadratura, string | null> = {
  distinte_con_scarto: null,
  distinte_non_riconciliate: "/azienda/tesoreria",
  rid_non_abbinati: "/azienda/tesoreria",
  note_credito_scollegate: "/azienda/documenti/fatture-ricevute?tipo=TD04",
  fatture_non_registrate: "/azienda/documenti/fatture-ricevute?contab=non",
  rate_senza_data: null,
  // La coda vera di quelle uscite sta in Tesoreria, nella panoramica, accanto al saldo (01/12/2026).
  uscite_banca_non_abbinate: "/azienda/tesoreria?tab=overview#uscite-senza-documento",
};

export function QuadraturaScadenzario({ companyId }: { companyId: string | null | undefined }) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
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
  if (quadratura.isLoading || quadratura.isError || !quadratura.data || voci.length === 0) return null;

  return (
    <section aria-label={t("Quadratura dello scadenzario")}
      className="rounded-xl border border-amber-300 bg-amber-50/60 px-3 py-2 dark:border-amber-500/40 dark:bg-amber-500/10">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-amber-900 dark:text-amber-200">
        <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0" />
        <span className="font-semibold">{t("Lo scadenzario non è completo")}</span>
        {voci.map(({ chiave, voce }) => {
          const testo = `${voce.quante} ${ETICHETTE[chiave]}`;
          const cifra = chiave === "distinte_con_scarto"
            ? (voce.scarto_massimo ? ` · ${t("fino a")} ${formatCurrency(voce.scarto_massimo)}` : "")
            : (voce.importo ? ` · ${formatCurrency(voce.importo)}` : "");
          const dove = DOVE[chiave];
          return dove
            ? <Link key={chiave} to={dove} className="underline underline-offset-2">{testo}{cifra}</Link>
            : <span key={chiave}>{testo}{cifra}</span>;
        })}
        <Button type="button" size="sm" variant="ghost" aria-expanded={aperto}
          className="ml-auto h-7 gap-1 px-2 text-xs text-amber-900 hover:bg-amber-100 dark:text-amber-200"
          onClick={() => setAperto((v) => !v)}>
          {aperto ? <ChevronDown aria-hidden="true" className="h-3.5 w-3.5" /> : <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />}
          {t("Confronto con la banca")}
        </Button>
      </div>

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
              <tbody>{(distinte.data ?? []).map((r, i) => {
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
                  <td>{r.data_distinta == null ? "—" : r.riconciliata ? t("sì") : <span className="text-destructive">{t("no")}</span>}</td>
                </tr>;
              })}</tbody>
            </table>}
        <p className="border-t px-2.5 py-1.5 text-[11px] text-muted-foreground">
          {t("Una distinta Ri.Ba. è il blocco che la banca ritira in un giorno; un RID è un singolo addebito, accoppiato a una rata dello stesso importo entro una settimana dalla scadenza, e solo quando la scelta è unica. «Scadute e mai addebitate» comprende anche il periodo precedente al collegamento della banca, che non si può confrontare.")}
        </p>
      </div>}
    </section>
  );
}
