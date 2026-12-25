import { useMemo, type ReactNode } from "react";
import { Users } from "lucide-react";
import { Attesa, Pannello, Vuoto } from "@/components/dashboard/PezziCruscotti";
import { RigaMobile } from "@/components/mobile/FiltriMobile";
import { TABELLA_REPORT, importoReport, numeroReport, percentoReport } from "@/components/reporting/PezziReport";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { SortableTableHead } from "@/components/ui/sortable-table-head";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useColonneTabella } from "@/hooks/useColonneTabella";
import { useTableSort } from "@/hooks/useTableSort";
import type { VendorKPI } from "@/hooks/useVendorReport";
import { aggregateTeamKPI, semaforoVenditori, type CampoConSoglia, type Semaforo } from "@/lib/reporting/venditoriRegole";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const COLORE: Record<Semaforo, string> = {
  buono: "font-semibold text-emerald-700 dark:text-emerald-400",
  medio: "font-semibold text-orange-700 dark:text-orange-300",
  critico: "font-semibold text-red-700 dark:text-red-400",
};
/** Sotto questo numero di casi la cifra si legge ma non si colora. */
const CASI_MINIMI = 5;

const euro = (v: number | null | undefined) => importoReport(v == null ? null : Math.round(v) * 100);

/** Un numero col giudizio delle soglie comuni; «—» quando non c'è. */
function Voto({ v, campo, casi, testo }: { v: number | null; campo: CampoConSoglia; casi: number; testo: string }) {
  const s = casi < CASI_MINIMI ? null : semaforoVenditori(campo, campo === "avg_giorni_chiusura" ? Math.max(v ?? 0, 0.1) : v);
  return <span className={s ? COLORE[s] : undefined}>{testo}</span>;
}

export function VenditoriRanking({
  kpiList,
  isLoading,
  onApriVenditore,
  obiettivi,
}: {
  kpiList: VendorKPI[];
  isLoading: boolean;
  /** Clic su una riga: le opportunità di quel venditore. */
  onApriVenditore?: (agentId: string) => void;
  /** Obiettivi del periodo per venditore (somma dei mesi che tocca). */
  obiettivi?: Map<string, { fatturato: number; contratti: number }>;
}) {
  const t = useT();
  const accessors = useMemo(() => ({
    nome_agente: (k: VendorKPI) => k.nome_agente,
    fatturato_generato: (k: VendorKPI) => k.fatturato_generato,
    // null (non calcolabile) finisce sempre in fondo, in entrambi i versi
    tasso_chiusura: (k: VendorKPI) => k.tasso_chiusura,
    tasso_show_up: (k: VendorKPI) => k.tasso_show_up,
    importo_medio_chiusura: (k: VendorKPI) => k.importo_medio_chiusura,
    opp_vinte: (k: VendorKPI) => k.opp_vinte,
    tasso_app_to_close: (k: VendorKPI) => k.tasso_app_to_close,
    // crescente = il più veloce per primo; chi non ha vendite non ha un ciclo
    avg_giorni_chiusura: (k: VendorKPI) => (k.opp_vinte > 0 ? k.avg_giorni_chiusura : null),
    pipeline_valore: (k: VendorKPI) => k.pipeline_valore,
    nuovi_contatti: (k: VendorKPI) => k.nuovi_contatti,
  }), []);

  const { sortConfig, toggleSort, sortedItems } = useTableSort(kpiList, accessors);
  // Colonne a scelta (07/12/2026): l'ordinamento resta quello delle teste.
  const colonne = useColonneTabella("classifica_venditori", [
    { chiave: "rank", etichetta: "#", fissa: true, ancorata: "inizio" },
    { chiave: "agente", etichetta: t("Venditore"), fissa: true, ancorata: "inizio" },
    { chiave: "fatturato", etichetta: t("Venduto") },
    { chiave: "chiusura", etichetta: t("Vinte su chiuse") },
    { chiave: "show", etichetta: t("Appuntamenti fatti") },
    { chiave: "medio", etichetta: t("Importo medio") },
    { chiave: "vinte", etichetta: t("Vinte / chiuse") },
    { chiave: "appClose", etichetta: t("Vendite su appuntamenti") },
    { chiave: "ciclo", etichetta: t("Tempo per vendere") },
    { chiave: "pipeline", etichetta: t("Trattative aperte") },
    { chiave: "contatti", etichetta: t("Contatti") },
    { chiave: "obiettivo", etichetta: t("Obiettivo") },
  ]);
  const obiettivoDi = (id: string) => obiettivi?.get(id)?.fatturato ?? 0;
  const obiettivoTeam = kpiList.reduce((a, k) => a + obiettivoDi(k.agent_id), 0);
  // Senza obiettivi la colonna sarebbe tutta «—».
  const visibili = colonne.colonne.filter((c) => c.chiave !== "obiettivo" || obiettivoTeam > 0);
  /** La colonna e il campo per cui ordina. */
  const ORDINA: Partial<Record<string, keyof typeof accessors>> = {
    agente: "nome_agente", fatturato: "fatturato_generato", chiusura: "tasso_chiusura", show: "tasso_show_up", medio: "importo_medio_chiusura",
    vinte: "opp_vinte", appClose: "tasso_app_to_close", ciclo: "avg_giorni_chiusura", pipeline: "pipeline_valore", contatti: "nuovi_contatti",
  };
  const sinistra = (chiave: string) => chiave === "rank" || chiave === "agente";

  const celle = (k: VendorKPI, posto: ReactNode, obiettivo: number): Record<string, ReactNode> => ({
    rank: <span className="text-xs text-muted-foreground">{posto}</span>,
    agente: <span className="font-medium" title={k.email_agente}>{k.agent_id === "team" ? t("Totale team") : k.nome_agente}</span>,
    fatturato: <strong>{euro(k.fatturato_generato)}</strong>,
    chiusura: <Voto v={k.tasso_chiusura} campo="tasso_chiusura" casi={k.opp_vinte + k.opp_perse} testo={percentoReport(k.tasso_chiusura)} />,
    show: <Voto v={k.tasso_show_up} campo="tasso_show_up" casi={k.appuntamenti_effettuati + k.appuntamenti_no_show} testo={percentoReport(k.tasso_show_up)} />,
    medio: k.opp_vinte > 0 ? euro(k.importo_medio_chiusura) : "—",
    vinte: <>{numeroReport(k.opp_vinte)} <span className="text-muted-foreground">/ {numeroReport(k.opp_vinte + k.opp_perse)}</span></>,
    appClose: <Voto v={k.tasso_app_to_close} campo="tasso_app_to_close" casi={k.appuntamenti_effettuati} testo={percentoReport(k.tasso_app_to_close)} />,
    ciclo: <Voto v={k.avg_giorni_chiusura} campo="avg_giorni_chiusura" casi={k.opp_vinte} testo={k.opp_vinte > 0 ? t("{n} giorni", { n: numeroReport(k.avg_giorni_chiusura) }) : "—"} />,
    pipeline: euro(k.pipeline_valore),
    contatti: numeroReport(k.nuovi_contatti),
    obiettivo: obiettivo > 0 ? <span title={t("{accesi} su {totale}", { accesi: euro(k.fatturato_generato), totale: euro(obiettivo) })}>{percentoReport((k.fatturato_generato / obiettivo) * 100, 0)}</span> : "—",
  });
  // Totale con le regole del database (tassi dai conteggi), lo stesso della Panoramica.
  const team = aggregateTeamKPI(sortedItems);

  return (
    <Pannello icona={Users} titolo={t("Classifica venditori")} nota={onApriVenditore && kpiList.length > 0 ? <span className="max-sm:hidden">{t("un clic apre le sue trattative")}</span> : undefined}
      azione={kpiList.length > 0 && <span className="max-sm:hidden"><SceltaColonne colonne={colonne} compatto /></span>}>
      {isLoading ? <Attesa righe={5} /> : !kpiList.length ? <Vuoto>{t("Nessun numero nel periodo. Contano le trattative con un venditore assegnato.")}</Vuoto> : (
        <>
          {/* Telefono: una riga per venditore; la tabella resta al computer. */}
          <div className="elenco-telefono -mx-3 divide-y border-t sm:hidden">
            {sortedItems.map((k, idx) => (
              <RigaMobile key={k.agent_id} onClick={onApriVenditore ? () => onApriVenditore(k.agent_id) : undefined}
                sinistra={<span className="w-5 shrink-0 text-center text-xs font-semibold text-muted-foreground">{idx + 1}</span>}
                titolo={k.nome_agente}
                sottotitolo={t("{vinte} vinte su {chiuse} chiuse · aperte {pipeline}", { vinte: numeroReport(k.opp_vinte), chiuse: numeroReport(k.opp_vinte + k.opp_perse), pipeline: euro(k.pipeline_valore) })}
                valore={euro(k.fatturato_generato)}
                stato={<span className="text-xs text-muted-foreground">{percentoReport(k.tasso_chiusura)}</span>} />
            ))}
          </div>
          <div className={`${TABELLA_REPORT} max-sm:hidden`}>
            <Table>
              <TableHeader>
                <TableRow>{visibili.map(({ chiave, etichetta }) => {
                  const campo = ORDINA[chiave], className = sinistra(chiave) ? undefined : "text-right";
                  return campo
                    ? <SortableTableHead key={chiave} column={campo} label={etichetta} sortConfig={sortConfig} onSort={toggleSort} className={className} />
                    : <TableHead key={chiave} className={className}>{etichetta}</TableHead>;
                })}</TableRow>
              </TableHeader>
              <TableBody>
                {sortedItems.map((k, idx) => {
                  const c = celle(k, idx + 1, obiettivoDi(k.agent_id));
                  const apri = onApriVenditore ? () => onApriVenditore(k.agent_id) : undefined;
                  return (
                    <TableRow key={k.agent_id} className={apri && "cursor-pointer hover:bg-muted/50"} onClick={apri} tabIndex={apri ? 0 : undefined}
                      onKeyDown={apri && ((e) => { if (e.key === "Enter") apri(); })}
                      title={apri ? t("Apri le opportunità di {nome_agente}", { nome_agente: String(k.nome_agente ?? "") }) : undefined}>
                      {visibili.map(({ chiave }) => <TableCell key={chiave} className={sinistra(chiave) ? undefined : "text-right tabular-nums"}>{c[chiave]}</TableCell>)}
                    </TableRow>
                  );
                })}
              </TableBody>
              {sortedItems.length > 1 && team && (
                <TableFooter>
                  <TableRow>{visibili.map(({ chiave }) => <TableCell key={chiave} className={sinistra(chiave) ? undefined : "text-right tabular-nums"}>{celle(team, null, obiettivoTeam)[chiave]}</TableCell>)}</TableRow>
                </TableFooter>
              )}
            </Table>
          </div>
        </>
      )}
    </Pannello>
  );
}
