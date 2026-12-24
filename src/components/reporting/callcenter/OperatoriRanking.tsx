import { Fragment, type ReactNode, useState } from "react";
import { useColonneTabella } from "@/hooks/useColonneTabella";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { ChevronUp, ChevronDown, Crown, Medal, Award, Trophy } from "lucide-react";
import { cn } from "@/lib/utils";
import { RigaMobile } from "@/components/mobile/FiltriMobile";
import type { CallCenterKPI } from "@/hooks/useCallCenterReport";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { aggregaKpiTeam } from "@/lib/reporting/callCenterNumeri";

type SortField =
  | "appuntamenti_fissati" | "tasso_app_su_assegnati"
  | "tasso_contatto" | "avg_speed_to_lead_min"
  | "tentativi_per_contatto" | "chiamate_per_giorno"
  | "tasso_app_su_contattati" | "pct_lead_lavorati";

const SORT_OPTIONS: { value: SortField; label: string; inverti?: boolean }[] = [
  { value: "appuntamenti_fissati",    label: "Appuntamenti fissati" },
  { value: "tasso_app_su_assegnati",  label: "App % su lead totali" },
  { value: "tasso_app_su_contattati", label: "App % su contattati" },
  { value: "tasso_contatto",          label: "Contatto sui lead lavorati" },
  { value: "avg_speed_to_lead_min",   label: "Speed to Lead (più veloce)", inverti: true },
  { value: "tentativi_per_contatto",  label: "Efficienza (meno tentativi)", inverti: true },
  { value: "chiamate_per_giorno",     label: "Volume chiamate/giorno" },
  { value: "pct_lead_lavorati",       label: "Lead lavorati %" },
];

function semaforoClass(field: string, val: number): string {
  if (field === "tasso_contatto")
    return val >= 60 ? "text-green-700 bg-green-50" : val >= 40 ? "text-amber-700 bg-amber-50" : "text-red-700 dark:text-red-400 bg-red-50";
  if (field === "tasso_app_su_contattati" || field === "tasso_app_su_assegnati")
    return val >= 20 ? "text-green-700 bg-green-50" : val >= 10 ? "text-amber-700 bg-amber-50" : "text-red-700 dark:text-red-400 bg-red-50";
  if (field === "avg_speed_to_lead_min")
    return val <= 10 ? "text-green-700 bg-green-50" : val <= 60 ? "text-amber-700 bg-amber-50" : "text-red-700 dark:text-red-400 bg-red-50";
  if (field === "tentativi_per_contatto")
    return val <= 2.5 ? "text-green-700 bg-green-50" : val <= 4 ? "text-amber-700 bg-amber-50" : "text-red-700 dark:text-red-400 bg-red-50";
  if (field === "pct_lead_lavorati")
    return val >= 90 ? "text-green-700 bg-green-50" : val >= 70 ? "text-amber-700 bg-amber-50" : "text-red-700 dark:text-red-400 bg-red-50";
  return "";
}

/** Senza dato (divisore zero) si scrive «—», senza colore: non è né un voto buono né uno cattivo. */
function CellBadge({ val, field, suffix = "" }: { val: number | null | undefined; field: string; suffix?: string }) {
  if (val == null) return <span className="text-muted-foreground">—</span>;
  const cls = semaforoClass(field, val);
  if (!cls) return <span>{val}{suffix}</span>;
  return <span className={cn("px-1.5 py-0.5 rounded text-xs font-semibold", cls)}>{val}{suffix}</span>;
}

const RANK_ICONS = [Crown, Medal, Award];
const RANK_COLORS = ["text-yellow-500", "text-gray-400", "text-amber-600"];

interface Props {
  kpiList: CallCenterKPI[];
  isLoading: boolean;
}

export function OperatoriRanking({ kpiList, isLoading }: Props) {
  const t = useT();
  const [sortBy, setSortBy] = useState<SortField>("appuntamenti_fissati");
  const [ascending, setAscending] = useState(false);
  // Colonne a scelta (07/12/2026): l'ordinamento resta quello del menu «Ordina per».
  const colonne = useColonneTabella("classifica_operatori", [
    { chiave: "rank", etichetta: "#", fissa: true, ancorata: "inizio" },
    { chiave: "operatore", etichetta: t("Operatore"), fissa: true, ancorata: "inizio" },
    { chiave: "lead", etichetta: "Lead" },
    { chiave: "lavorati", etichetta: t("Lead lavorati %") },
    { chiave: "contatto", etichetta: t("Cont. %") },
    { chiave: "stl", etichetta: t("Tempo di risposta") },
    { chiave: "tentativi", etichetta: t("Tentativi per contatto") },
    { chiave: "app", etichetta: t("Appuntamenti") },
    { chiave: "appC", etichetta: t("App%C") },
    { chiave: "appL", etichetta: t("App%L") },
    { chiave: "show", etichetta: t("Show%") },
    { chiave: "call", etichetta: t("Chiamate al giorno") },
    { chiave: "durata", etichetta: t("Durata media") },
  ]);
  const chiavi = colonne.colonne.map((c) => c.chiave);
  const celle = (c: Record<string, ReactNode>) => chiavi.map((k) => <Fragment key={k}>{c[k]}</Fragment>);

  if (isLoading) {
    return (
      <Card>
        <CardHeader><Skeleton className="h-6 w-48" /></CardHeader>
        <CardContent className="space-y-3">
          {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
        </CardContent>
      </Card>
    );
  }

  if (!kpiList.length) {
    return (
      <Card>
        <CardContent className="py-10">
          <p className="text-center text-muted-foreground">{t("Nessun operatore trovato nel periodo")}</p>
        </CardContent>
      </Card>
    );
  }

  const sortOpt = SORT_OPTIONS.find(o => o.value === sortBy);
  const shouldInvert = sortOpt?.inverti ?? false;

  // Chi non ha il dato va in fondo, in qualunque verso: «nessun dato» non è il valore più basso né il più veloce.
  const sorted = [...kpiList].sort((a, b) => {
    const av = a[sortBy] as number | null;
    const bv = b[sortBy] as number | null;
    if (av == null || bv == null) return av == null ? (bv == null ? 0 : 1) : -1;
    return (ascending !== shouldInvert) ? av - bv : bv - av;
  });

  const len = sorted.length;
  // La riga del team: conteggi sommati e tassi sui totali, non la media dei tassi degli operatori.
  const team = aggregaKpiTeam(kpiList);
  const testo = (v: number | null | undefined, suffix = "") => (v == null ? "—" : `${v}${suffix}`);

  // Telefono: niente tabella a 13 colonne; una riga per operatore (appuntamenti,
  // lead, contatto, velocità) ordinata come scelto, senza titolo né legenda.
  return (
    <Card className="max-sm:border-0 max-sm:bg-transparent max-sm:shadow-none">
      <CardHeader className="max-sm:p-0 max-sm:pb-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle className="text-base flex items-center gap-2 max-sm:hidden">
            <Trophy className="h-4 w-4 text-primary" />
            {t("Classifica Operatori")}
          </CardTitle>
          <div className="flex items-center gap-2 max-sm:w-full">
            <span className="text-sm text-muted-foreground max-sm:hidden">{t("Ordina per:")}</span>
            <Select value={sortBy} onValueChange={(v) => setSortBy(v as SortField)}>
              <SelectTrigger className="w-[220px] h-8 text-xs max-sm:h-9 max-sm:w-auto max-sm:min-w-0 max-sm:flex-1 max-sm:text-[13px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SORT_OPTIONS.map(o => (
                  <SelectItem key={o.value} value={o.value}>{t(o.label)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="outline"
              size="sm"
              className="h-8 px-2 max-sm:h-9"
              onClick={() => setAscending(!ascending)}
            >
              {ascending ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              <span className="text-xs ml-1">{ascending ? t("Cresc.") : t("Decr.")}</span>
            </Button>
            <span className="max-sm:hidden"><SceltaColonne colonne={colonne} compatto /></span>
          </div>
        </div>
      </CardHeader>
      <CardContent className="max-sm:p-0">
        <div className="elenco-telefono divide-y overflow-hidden rounded-lg border bg-card sm:hidden">
          {sorted.map((k, idx) => {
            // I lead senza operatore arrivano con nome e tassi vuoti.
            const stl = k.avg_speed_to_lead_min;
            return (
              <RigaMobile
                key={k.operatore_id ?? `senza-${idx}`}
                sinistra={<span className="w-5 shrink-0 text-center text-[11px] font-semibold text-muted-foreground">{idx + 1}</span>}
                titolo={k.nome_operatore || k.email_operatore || t("Senza operatore")}
                sottotitolo={t("{lead} lead · contatto {contatto}% · {tempo}", {
                  lead: k.lead_assegnati ?? 0,
                  contatto: k.tasso_contatto ?? "—",
                  tempo: stl == null ? "—" : stl < 60 ? `${stl} min` : `${Math.round((stl / 60) * 10) / 10} h`,
                })}
                valore={t("{n} app.", { n: k.appuntamenti_fissati ?? 0 })}
                stato={<CellBadge val={k.tasso_app_su_contattati} field="tasso_app_su_contattati" suffix="%" />}
              />
            );
          })}
        </div>
        <div className="overflow-auto max-sm:hidden">
          <Table>
            <TableHeader>
              <TableRow>
                {celle({
                  rank: <TableHead className="w-10">#</TableHead>,
                  operatore: <TableHead>{t("Operatore")}</TableHead>,
                  lead: <TableHead className="text-right">Lead</TableHead>,
                  lavorati: <TableHead className="text-right">{t("Lav. %")}</TableHead>,
                  contatto: <TableHead className="text-right" title={t("Contattati ogni 100 lead lavorati")}>{t("Cont. %")}</TableHead>,
                  stl: <TableHead className="text-right">STL</TableHead>,
                  tentativi: <TableHead className="text-right">{t("Tent/C")}</TableHead>,
                  app: <TableHead className="text-right">{t("App.")}</TableHead>,
                  appC: <TableHead className="text-right">{t("App%C")}</TableHead>,
                  appL: <TableHead className="text-right">{t("App%L")}</TableHead>,
                  show: <TableHead className="text-right" title={t("Presentati ogni 100 appuntamenti fissati")}>{t("Show%")}</TableHead>,
                  call: <TableHead className="text-right">{t("Call/gg")}</TableHead>,
                  durata: <TableHead className="text-right">{t("Dur.")}</TableHead>,
                })}
              </TableRow>
            </TableHeader>
            <TableBody>
              {sorted.map((k, idx) => {
                const RankIcon = idx < 3 ? RANK_ICONS[idx] : undefined;
                const speedFmt = k.avg_speed_to_lead_min == null
                  ? ""
                  : k.avg_speed_to_lead_min < 60
                    ? `${k.avg_speed_to_lead_min}m`
                    : `${Math.round(k.avg_speed_to_lead_min / 60 * 10) / 10}h`;

                return (
                  <TableRow key={k.operatore_id}>
                    {celle({
                      rank: (
                    <TableCell>
                      {RankIcon
                        ? <RankIcon className={cn("h-4 w-4", RANK_COLORS[idx])} />
                        : <span className="text-muted-foreground text-xs">{idx + 1}</span>}
                    </TableCell>
                      ),
                      operatore: (
                    <TableCell>
                      <div className="font-medium text-sm">{k.nome_operatore}</div>
                      <div className="text-xs text-muted-foreground">{k.email_operatore}</div>
                    </TableCell>
                      ),
                      lead: (
                    <TableCell className="text-right">{k.lead_assegnati}</TableCell>
                      ),
                      lavorati: (
                    <TableCell className="text-right">
                      <CellBadge val={k.pct_lead_lavorati} field="pct_lead_lavorati" suffix="%" />
                    </TableCell>
                      ),
                      contatto: (
                    <TableCell className="text-right">
                      <CellBadge val={k.tasso_contatto} field="tasso_contatto" suffix="%" />
                    </TableCell>
                      ),
                      stl: (
                    <TableCell className="text-right">
                      <CellBadge val={k.avg_speed_to_lead_min} field="avg_speed_to_lead_min" />
                      <div className="text-xs text-muted-foreground">{speedFmt}</div>
                    </TableCell>
                      ),
                      tentativi: (
                    <TableCell className="text-right">
                      <CellBadge val={k.tentativi_per_contatto} field="tentativi_per_contatto" />
                    </TableCell>
                      ),
                      app: (
                    <TableCell className="text-right font-semibold">{k.appuntamenti_fissati}</TableCell>
                      ),
                      appC: (
                    <TableCell className="text-right">
                      <CellBadge val={k.tasso_app_su_contattati} field="tasso_app_su_contattati" suffix="%" />
                    </TableCell>
                      ),
                      appL: (
                    <TableCell className="text-right">
                      <CellBadge val={k.tasso_app_su_assegnati} field="tasso_app_su_assegnati" suffix="%" />
                    </TableCell>
                      ),
                      show: (
                    <TableCell className="text-right">{testo(k.tasso_show_up, "%")}</TableCell>
                      ),
                      call: (
                    <TableCell className="text-right">{k.chiamate_per_giorno}</TableCell>
                      ),
                      durata: (
                    <TableCell className="text-right">{testo(k.durata_media_min, "m")}</TableCell>
                      ),
                    })}
                  </TableRow>
                );
              })}

              {/* Riga del team: totali e tassi sui totali */}
              {len > 1 && team && (
                <TableRow className="bg-muted/50 font-medium border-t-2">
                  {celle({
                    rank: (
                  <TableCell />
                    ),
                    operatore: (
                  <TableCell className="text-sm">{t("Totale team")}</TableCell>
                    ),
                    lead: (
                  <TableCell className="text-right">{team.lead_assegnati}</TableCell>
                    ),
                    lavorati: (
                  <TableCell className="text-right">{testo(team.pct_lead_lavorati, "%")}</TableCell>
                    ),
                    contatto: (
                  <TableCell className="text-right">{testo(team.tasso_contatto, "%")}</TableCell>
                    ),
                    stl: (
                  <TableCell className="text-right">{testo(team.avg_speed_to_lead_min, "m")}</TableCell>
                    ),
                    tentativi: (
                  <TableCell className="text-right">{team.tentativi_per_contatto == null ? "—" : team.tentativi_per_contatto.toFixed(1)}</TableCell>
                    ),
                    app: (
                  <TableCell className="text-right">{team.appuntamenti_fissati}</TableCell>
                    ),
                    appC: (
                  <TableCell className="text-right">{testo(team.tasso_app_su_contattati, "%")}</TableCell>
                    ),
                    appL: (
                  <TableCell className="text-right">{testo(team.tasso_app_su_assegnati, "%")}</TableCell>
                    ),
                    show: (
                  <TableCell className="text-right">{testo(team.tasso_show_up, "%")}</TableCell>
                    ),
                    call: (
                  <TableCell className="text-right">{Math.round(team.chiamate_per_giorno)}/gg</TableCell>
                    ),
                    durata: (
                  <TableCell className="text-right">{team.durata_media_min == null ? "—" : `${team.durata_media_min.toFixed(1)}m`}</TableCell>
                    ),
                  })}
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>

        {/* Legend */}
        <div className="flex gap-4 mt-4 text-xs text-muted-foreground max-sm:hidden">
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-green-500" /> {t("Ottimo")}</span>
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-500" /> {t("Da migliorare")}</span>
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-500" /> {t("Critico")}</span>
        </div>
      </CardContent>
    </Card>
  );
}
