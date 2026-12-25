/**
 * La quadratura dello scadenzario (30/11/2026).
 *
 * Un bottone solo, «N da sistemare», accanto alle viste (22/12/2026: prima era una
 * fascia gialla sopra l'elenco). Aperto, un pannello mostra i numeri che devono stare
 * a zero, gli importi senza data e ogni distinta Ri.Ba. che la banca ha addebitato
 * accanto alle Ri.Ba. che risultano per quella scadenza — la banca è l'unica
 * prova di quello che è uscito davvero.
 *
 * Su Impresa Vulcano, con questo confronto, la spia si sarebbe accesa il 31
 * agosto: la banca aveva ritirato 49.287,74 € e la piattaforma ne contava
 * 24.616. Se n'è accorto il titolare tre mesi dopo, guardando l'estratto conto.
 *
 * Se tutto è a zero il bottone non c'è: niente rumore per chi ha i conti in
 * ordine. Con una sola eccezione, dal 01/12/2026: i mesi che la banca NON copre
 * si dicono comunque. Da gennaio al 18 agosto su Vulcano il confronto non
 * guardava niente e taceva, e il silenzio sembrava «tutto a posto»: un
 * controllo che non può guardare deve dirlo, e offrire l'estratto conto.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, CircleHelp, EyeOff, Landmark, UploadCloud } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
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

const RIGA = "flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors hover:bg-muted/50 max-sm:min-h-11";

interface Props {
  companyId: string | null | undefined;
  /** Importi aperti senza data, contati dallo Scadenzario stesso. */
  senzaData?: number;
  /** Apre l'elenco dei soli importi senza data. */
  onSenzaData?: () => void;
  className?: string;
}

export function QuadraturaScadenzario({ companyId, senzaData = 0, onSenzaData, className }: Props) {
  const t = useT();
  const [pannello, setPannello] = useState(false);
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

  // «Senza data» ha già il suo conteggio nello Scadenzario, quello del filtro che si apre: una voce sola.
  const voci = vociDaMostrare(quadratura.data).filter((v) => v.chiave !== "rate_senza_data" || senzaData === 0);
  const periodi = periodiScoperti(copertura.data);
  const scoperto = coperturaDaDire(copertura.data);
  const senzaConto = senzaContoCollegato(copertura.data);
  const conto = accounts[0];
  const siPuoCaricare = puoCaricareSubito(copertura.data?.conti_manuali) && !!conto;

  // Quante COSE ci sono da guardare, non la somma delle righe: le stesse distinte stanno in due voci.
  const quante = voci.length + (senzaData > 0 ? 1 : 0) + (scoperto ? 1 : 0);

  // Il bottone c'è se c'è qualcosa da dire: un numero fuori posto, oppure un
  // periodo che la banca non copre. I mesi scoperti si dicono anche quando i
  // contatori non si leggono: è la stessa lezione, un passo più avanti.
  if (quante === 0) return null;

  const gruppi = raggruppaDistinte(distinte.data ?? []);

  return (
    <>
    <Button type="button" size="sm" variant="outline" className={cn("h-8 shrink-0 gap-1.5 px-2.5 text-xs max-md:h-10", className)} onClick={() => setPannello(true)}>
      <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" /><span className="max-lg:sr-only">{t("{n} da sistemare", { n: quante })}</span><span aria-hidden="true" className="lg:hidden">{quante}</span>
    </Button>
    <Sheet open={pannello} onOpenChange={setPannello}><SheetContent side="right" className="w-full overflow-y-auto sm:max-w-3xl">
      <SheetHeader><SheetTitle>{t("Da sistemare nello scadenzario")}</SheetTitle>
        <SheetDescription>{t("Finché queste voci restano aperte, i totali possono non essere completi.")}</SheetDescription></SheetHeader>
    <section aria-label={t("Quadratura dello scadenzario")} className="mt-4 space-y-3">
      {senzaData > 0 && <button type="button" className={RIGA} onClick={() => { setPannello(false); onSenzaData?.(); }}>
        <span className="min-w-8 font-bold tabular-nums">{senzaData}</span><span className="min-w-0 flex-1">{t("importi aperti senza data")}</span>
        <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
      </button>}

      {voci.map(({ chiave, voce }) => {
        const cifra = chiave === "distinte_con_scarto"
          ? (voce.scarto_massimo ? `${t("fino a")} ${formatCurrency(voce.scarto_massimo)}` : "")
          : (voce.importo ? formatCurrency(voce.importo) : "");
        const dove = DOVE_QUADRATURA[chiave];
        const contenuto = <>
          <span className="min-w-8 font-bold tabular-nums">{voce.quante}</span>
          <span className="min-w-0 flex-1">{ETICHETTE[chiave]}</span>
          {cifra && <span className="shrink-0 font-medium tabular-nums">{cifra}</span>}
          {dove && <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />}
        </>;
        return dove ? <Link key={chiave} to={dove} className={RIGA}>{contenuto}</Link>
          : <div key={chiave} className={cn(RIGA, "hover:bg-transparent")}>{contenuto}</div>;
      })}

      {/* I mesi che la banca non copre. Non è un numero fuori posto: è il
          confronto che su quel periodo non ha guardato niente, e finché non si
          dice sembra che lì tutto torni. Il pulsante porta all'import
          dell'estratto conto, che esiste già. */}
      {scoperto && <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-lg border px-3 py-2 text-sm">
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
              className="ml-auto h-8 shrink-0 gap-1 px-2.5 text-xs max-sm:h-10"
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

      <Button type="button" size="sm" variant="ghost" aria-expanded={aperto} className="h-8 gap-1 px-2 text-xs max-sm:h-10" onClick={() => setAperto((v) => !v)}>
        {aperto ? <ChevronDown aria-hidden="true" className="h-3.5 w-3.5" /> : <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />}{t("Confronto con la banca")}
      </Button>
      {aperto && <div className="overflow-x-auto rounded-lg border bg-card">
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
          {t("Una distinta Ri.Ba. è il blocco che la banca ritira in un giorno. Un RID è un singolo addebito: si accoppia a una rata dello stesso importo entro una settimana dalla scadenza, se la scelta è unica. «Scadute e mai addebitate» comprende anche il periodo prima del collegamento della banca.")}
        </p>
      </div>}
    </section>
    </SheetContent></Sheet>
    </>
  );
}
