/** La classifica degli operatori: una riga ciascuno, ordinata come si sceglie, col totale del team sui totali. */
import { Fragment, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Users } from "lucide-react";
import { Attesa, Pannello, Vuoto } from "@/components/dashboard/PezziCruscotti";
import { RigaMobile } from "@/components/mobile/FiltriMobile";
import { TABELLA_REPORT, numeroReport, percentoReport, useDurata } from "@/components/reporting/PezziReport";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { CallCenterKPI } from "@/hooks/useCallCenterReport";
import { useColonneTabella } from "@/hooks/useColonneTabella";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { aggregaKpiTeam, fasciaSoglie } from "@/lib/reporting/callCenterNumeri";
import { cn } from "@/lib/utils";

type Ordine =
  | "appuntamenti_fissati" | "tasso_app_su_assegnati" | "tasso_app_su_contattati" | "tasso_contatto"
  | "avg_speed_to_lead_min" | "tentativi_per_contatto" | "chiamate_per_giorno" | "pct_lead_lavorati";

const ORDINI: { id: Ordine; nome: string; minoreEMeglio?: boolean }[] = [
  { id: "appuntamenti_fissati", nome: "Appuntamenti fissati" },
  { id: "tasso_app_su_assegnati", nome: "Appuntamenti sui contatti" },
  { id: "tasso_app_su_contattati", nome: "Appuntamenti su chi risponde" },
  { id: "tasso_contatto", nome: "Hanno risposto" },
  { id: "avg_speed_to_lead_min", nome: "Tempo alla prima chiamata", minoreEMeglio: true },
  { id: "tentativi_per_contatto", nome: "Chiamate per avere una risposta", minoreEMeglio: true },
  { id: "chiamate_per_giorno", nome: "Chiamate al giorno" },
  { id: "pct_lead_lavorati", nome: "Contatti chiamati" },
];

/** Sotto questo numero di casi la cifra si legge ma non si colora: 1 su 1 non è «ottimo». */
const CASI_MINIMI = 5;
const COLORE = { buono: "font-semibold text-emerald-700 dark:text-emerald-400", medio: "font-semibold text-orange-700 dark:text-orange-300", scarso: "font-semibold text-red-700 dark:text-red-400" } as const;

/** Un numero col suo giudizio. Senza dato, o con pochi casi, resta del colore del testo. */
function Voto({ v, testo, casi, soglie, minore }: { v: number | null | undefined; testo: string; casi: number; soglie: readonly [number, number]; minore?: boolean }) {
  const f = casi < CASI_MINIMI ? null : fasciaSoglie(v, soglie, minore);
  return <span className={cn(f && COLORE[f])}>{testo}</span>;
}

export function OperatoriRanking({ kpiList, isLoading }: { kpiList: CallCenterKPI[]; isLoading: boolean }) {
  const t = useT();
  const durata = useDurata();
  const [ordine, setOrdine] = useState<Ordine>("appuntamenti_fissati");
  const [rovescia, setRovescia] = useState(false);
  // Colonne a scelta (07/12/2026): l'ordinamento resta quello del menu «Ordina per».
  const colonne = useColonneTabella("classifica_operatori", [
    { chiave: "rank", etichetta: "#", fissa: true, ancorata: "inizio" },
    { chiave: "operatore", etichetta: t("Operatore"), fissa: true, ancorata: "inizio" },
    { chiave: "lead", etichetta: t("Contatti") },
    { chiave: "lavorati", etichetta: t("Chiamati") },
    { chiave: "contatto", etichetta: t("Hanno risposto") },
    { chiave: "stl", etichetta: t("Prima chiamata") },
    { chiave: "tentativi", etichetta: t("Chiamate per risposta") },
    { chiave: "app", etichetta: t("Appuntamenti") },
    { chiave: "appC", etichetta: t("Su chi risponde") },
    { chiave: "appL", etichetta: t("Sui contatti") },
    { chiave: "show", etichetta: t("Presentati") },
    { chiave: "call", etichetta: t("Chiamate al giorno") },
    { chiave: "durata", etichetta: t("Durata media") },
  ]);

  const migliorePrimaIlMinore = ORDINI.find((o) => o.id === ordine)?.minoreEMeglio ?? false;
  const crescente = rovescia !== migliorePrimaIlMinore;
  // Chi non ha il dato va in fondo, in qualunque verso: «nessun dato» non è il valore più basso né il più veloce.
  const righe = [...kpiList].sort((a, b) => {
    const x = a[ordine], y = b[ordine];
    if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
    return crescente ? x - y : y - x;
  });
  // La riga del team: conteggi sommati e tassi sui totali, non la media dei tassi degli operatori.
  const team = aggregaKpiTeam(kpiList);

  const celle = (k: CallCenterKPI): Record<string, ReactNode> => ({
    lead: numeroReport(k.lead_assegnati),
    lavorati: <Voto v={k.pct_lead_lavorati} testo={percentoReport(k.pct_lead_lavorati)} casi={k.lead_assegnati} soglie={[70, 90]} />,
    contatto: <Voto v={k.tasso_contatto} testo={percentoReport(k.tasso_contatto)} casi={k.lead_lavorati} soglie={[40, 60]} />,
    stl: <Voto v={k.avg_speed_to_lead_min} testo={durata(k.avg_speed_to_lead_min)} casi={k.lead_lavorati} soglie={[5, 60]} minore />,
    tentativi: numeroReport(k.tentativi_per_contatto),
    app: <strong>{numeroReport(k.appuntamenti_fissati)}</strong>,
    appC: <Voto v={k.tasso_app_su_contattati} testo={percentoReport(k.tasso_app_su_contattati)} casi={k.lead_contattati} soglie={[10, 20]} />,
    appL: percentoReport(k.tasso_app_su_assegnati),
    show: <Voto v={k.tasso_show_up} testo={percentoReport(k.tasso_show_up)} casi={k.appuntamenti_fissati} soglie={[50, 70]} />,
    call: numeroReport(k.chiamate_per_giorno),
    durata: durata(k.durata_media_min),
  });
  const riga = (id: string, posto: ReactNode, nome: ReactNode, k: CallCenterKPI, className?: string) => {
    const c: Record<string, ReactNode> = { ...celle(k), rank: posto, operatore: nome };
    return (
      <TableRow key={id} className={className}>
        {colonne.colonne.map(({ chiave }) => <TableCell key={chiave} className={cn(chiave !== "rank" && chiave !== "operatore" && "text-right tabular-nums")}>{c[chiave]}</TableCell>)}
      </TableRow>
    );
  };

  return (
    <Pannello icona={Users} titolo={t("Classifica operatori")} azione={kpiList.length > 0 && (
      <div className="flex items-center gap-1.5 max-sm:w-full">
        <Select value={ordine} onValueChange={(v) => { setOrdine(v as Ordine); setRovescia(false); }}>
          <SelectTrigger className="h-8 w-60 text-xs max-sm:w-auto max-sm:min-w-0 max-sm:flex-1" aria-label={t("Ordina per")}><SelectValue /></SelectTrigger>
          <SelectContent>{ORDINI.map((o) => <SelectItem key={o.id} value={o.id}>{t(o.nome)}</SelectItem>)}</SelectContent>
        </Select>
        <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => setRovescia(!rovescia)} aria-label={t("Inverti l'ordine")} title={t("Inverti l'ordine")}>
          {crescente ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />}
        </Button>
        <span className="max-sm:hidden"><SceltaColonne colonne={colonne} compatto /></span>
      </div>
    )}>
      {isLoading ? <Attesa righe={4} /> : !kpiList.length ? <Vuoto>{t("Nessun operatore con contatti assegnati nel periodo.")}</Vuoto> : (
        <>
          <div className="elenco-telefono -mx-3 divide-y border-t sm:hidden">
            {righe.map((k, i) => (
              <RigaMobile key={k.operatore_id ?? `senza-${i}`}
                sinistra={<span className="w-5 shrink-0 text-center text-xs font-semibold text-muted-foreground">{i + 1}</span>}
                titolo={k.nome_operatore || k.email_operatore || t("Senza operatore")}
                sottotitolo={t("{n} contatti · risponde il {percentuale} · {tempo}", { n: numeroReport(k.lead_assegnati ?? 0), percentuale: percentoReport(k.tasso_contatto), tempo: durata(k.avg_speed_to_lead_min) })}
                valore={numeroReport(k.appuntamenti_fissati ?? 0)}
                stato={<span className="text-xs text-muted-foreground">{t("appuntamenti")}</span>} />
            ))}
          </div>
          <div className={cn(TABELLA_REPORT, "max-sm:hidden")}>
            <Table>
              <TableHeader>
                <TableRow>{colonne.colonne.map(({ chiave, etichetta }) => (
                  <Fragment key={chiave}><TableHead className={cn(chiave !== "rank" && chiave !== "operatore" && "text-right")}>{etichetta}</TableHead></Fragment>
                ))}</TableRow>
              </TableHeader>
              <TableBody>
                {righe.map((k, i) => riga(k.operatore_id ?? `senza-${i}`, <span className="text-xs text-muted-foreground">{i + 1}</span>, <span className="font-medium" title={k.email_operatore}>{k.nome_operatore || k.email_operatore || t("Senza operatore")}</span>, k))}
                {righe.length > 1 && team && riga("team", null, t("Totale team"), team, "border-t-2 bg-muted/50 font-medium")}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </Pannello>
  );
}
