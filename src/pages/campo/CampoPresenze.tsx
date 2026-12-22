/**
 * Presenze dell'operaio — calendario mensile con stato giornaliero.
 * Timbrature, richieste e ore personali attribuite dal registro mensile.
 */
import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  format, startOfMonth, endOfMonth, eachDayOfInterval,
  getDay, addMonths, subMonths, isSameDay, parseISO,
} from "date-fns";
import { ChevronLeft, ChevronRight, Clock, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useMyHrProfilo } from "@/hooks/useTimbratura";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { campoWorkDay, shiftWorkDay, workDayStart } from "@/lib/campo/workDay";
import { aggiungiOreRapportini, type GiornoPresenza, type OreRapportino } from "@/lib/campo/presenzeDaRapportini";
import { oreBrevi } from "@/lib/campo/numeriItaliani";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { useMieOre } from "@/hooks/useMieOre";
import { OreApprovateMese } from "@/components/campo/OreApprovateMese";

const oraRoma = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit" });
const GIORNI_SETTIMANA = ["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"];

const STATUS_COLORS: Record<string, string> = {
  presente: "bg-green-500",
  assente: "bg-red-400",
  ferie: "bg-blue-400",
  permesso: "bg-amber-400",
  malattia: "bg-allerta-400",
  smart_working: "bg-sky-400",
  trasferta: "bg-teal-500",
  festivita: "bg-sky-300",
  infortunio: "bg-red-600",
};

const STATUS_LABELS: Record<string, string> = {
  presente: "Presente",
  assente: "Assente",
  ferie: "Ferie",
  permesso: "Permesso",
  malattia: "Malattia",
  smart_working: "Smart Working",
  trasferta: "Trasferta",
  festivita: "Festivita",
  infortunio: "Infortunio",
};

export default function CampoPresenze() {
  const tr = useT();
  const { user, profile, effectiveCompany } = useAuth();
  const azienda = profile?.company_id;
  const abilitato = !!user?.id && !!azienda && azienda === effectiveCompany?.id;
  const oggi = campoWorkDay();
  const [currentMonth, setCurrentMonth] = useState(() => parseISO(oggi));
  const [selectedDay, setSelectedDay] = useState<Date | null>(null);

  const monthStart = useMemo(() => startOfMonth(currentMonth), [currentMonth]);
  const monthEnd = useMemo(() => endOfMonth(currentMonth), [currentMonth]);
  // Il mese va da mezzanotte di Roma a mezzanotte di Roma: scritto come data senza fuso il database lo legge in UTC e le
  // timbrature delle prime due ore del primo giorno finivano nel mese prima.
  const meseDa = workDayStart(format(monthStart, "yyyy-MM-dd")).toISOString();
  const meseA = workDayStart(shiftWorkDay(format(monthEnd, "yyyy-MM-dd"), 1)).toISOString();

  const profilo = useMyHrProfilo();
  const hrProfilo = profilo.data;
  const profiloId = hrProfilo?.id ?? null;

  // Timbrature del mese: campo_timbrature UNITE a hr_timbrature (quelle
  // inserite/corrette dall'ufficio vivono solo lì — il commento del file
  // le prometteva ma la query non le leggeva). Dedup per tipo+minuto:
  // la copia HR della stessa timbratura non deve contare doppio.
  const orari = useQuery({
    queryKey: ["campo-presenze", user?.id, azienda, profiloId, format(monthStart, "yyyy-MM")],
    queryFn: async () => {
      const [campoRes, hrRes] = await Promise.all([
        supabase
          .from("campo_timbrature")
          .select("tipo, timestamp_evento")
          .eq("company_id", azienda!)
          .eq("user_id", user!.id)
          .gte("timestamp_evento", meseDa)
          .lt("timestamp_evento", meseA)
          .order("timestamp_evento", { ascending: true }),
        profiloId
          ? supabase
              .from("hr_timbrature")
              .select("tipo, timestamp")
              .eq("company_id", azienda!)
              .eq("profilo_id", profiloId)
              .gte("timestamp", meseDa)
              .lt("timestamp", meseA)
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (campoRes.error) throw campoRes.error;
      if (hrRes.error) throw hrRes.error;

      const unite: Array<{ tipo: string; timestamp_evento: string }> = [
        ...((campoRes.data ?? []) as Array<{ tipo: string; timestamp_evento: string }>),
        ...(((hrRes.data ?? []) as Array<{ tipo: string; timestamp: string }>).map(h => ({
          tipo: h.tipo,
          timestamp_evento: h.timestamp,
        }))),
      ];
      const visti = new Set<string>();
      return unite
        .filter(t => {
          const key = `${t.tipo}|${Math.floor(Date.parse(t.timestamp_evento) / 60000)}`;
          if (visti.has(key)) return false;
          visti.add(key);
          return true;
        })
        .sort((a, b) => Date.parse(a.timestamp_evento) - Date.parse(b.timestamp_evento));
    },
    enabled: abilitato && !profilo.isPending,
  });

  // Richieste approvate (ferie/permessi/malattia)
  const assenze = useQuery({
    queryKey: ["campo-richieste-approvate", user?.id, azienda, format(monthStart, "yyyy-MM")],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("hr_richieste")
        .select("tipo, data_inizio, data_fine")
        .eq("company_id", azienda!)
        .eq("user_id", user!.id)
        .eq("stato", "approvata")
        .gte("data_fine", format(monthStart, "yyyy-MM-dd"))
        .lte("data_inizio", format(monthEnd, "yyyy-MM-dd"));
      if (error) throw error;
      return data ?? [];
    },
    enabled: abilitato,
  });

  // Stessa lettura del prospetto, incluse le ore assegnate dal caposquadra.
  const registro = useMieOre(currentMonth);
  // Per i profili storici privi di scheda dipendente il registro può non attribuire
  // le ore personali. Recuperiamo solo rapportini individuali, mai ore di squadra.
  const storico = abilitato && !profilo.isPending && !profilo.isError && !hrProfilo?.employee_id;
  const personali = useQuery({
    queryKey: ["campo-presenze-rapportini", azienda, user?.id, format(monthStart, "yyyy-MM")],
    enabled: storico,
    queryFn: async (): Promise<OreRapportino[]> => {
      const { data, error } = await supabase.from("campo_rapportini")
        .select("data_lavoro, ore_lavorate, ore_straordinario, stato, annullato_at")
        .eq("company_id", azienda!).eq("user_id", user!.id)
        .or("presenze.is.null,presenze.eq.[]")
        .gte("data_lavoro", format(monthStart, "yyyy-MM-dd"))
        .lte("data_lavoro", format(monthEnd, "yyyy-MM-dd"));
      if (error) throw error;
      return data ?? [];
    },
  });
  const fonti = [orari, assenze, registro, profilo, ...(storico ? [personali] : [])];
  const isError = fonti.some(q => q.isError) || (!!azienda && !!effectiveCompany && !abilitato);
  const isLoading = !abilitato || fonti.some(q => q.isPending);

  // Mappa giorno → stato
  const dayStatusMap = useMemo(() => {
    const map: Record<string, GiornoPresenza> = {};

    // Raggruppa timbrature per giorno
    const perGiorno: Record<string, { tipo: string; timestamp_evento: string }[]> = {};
    for (const t of orari.data ?? []) {
      const key = campoWorkDay(new Date(t.timestamp_evento));
      if (!perGiorno[key]) perGiorno[key] = [];
      perGiorno[key].push(t);
    }

    // Calcola stato, ore, entrata e uscita per ogni giorno
    for (const [key, timbs] of Object.entries(perGiorno)) {
      const entrata = timbs.find(t => t.tipo === "entrata");
      const uscita = [...timbs].reverse().find(t => t.tipo === "uscita");

      // Calcola ore lavorate
      let totaleMs = 0;
      let ultimaEntrata: Date | null = null;
      for (const t of timbs) {
        const ts = new Date(t.timestamp_evento);
        if (t.tipo === "entrata" || t.tipo === "pausa_fine") ultimaEntrata = ts;
        else if ((t.tipo === "uscita" || t.tipo === "pausa_inizio") && ultimaEntrata) {
          totaleMs += ts.getTime() - ultimaEntrata.getTime();
          ultimaEntrata = null;
        }
      }
      const ore = Math.round(totaleMs / 36000) / 100;

      map[key] = {
        status: "presente",
        ore,
        entrata: entrata ? oraRoma.format(new Date(entrata.timestamp_evento)) : undefined,
        uscita: uscita ? oraRoma.format(new Date(uscita.timestamp_evento)) : undefined,
      };
    }

    // Richieste approvate
    for (const r of assenze.data ?? []) {
      if (!["ferie", "permesso", "malattia", "rol", "infortunio", "maternita", "paternita", "lutto", "legge_104", "sciopero", "congedo_studio", "smart_working", "trasferta", "formazione"].includes(r.tipo)) continue;
      const start = parseISO(r.data_inizio);
      const end = parseISO(r.data_fine);
      const days = eachDayOfInterval({ start: start < monthStart ? monthStart : start, end: end > monthEnd ? monthEnd : end });
      for (const d of days) {
        const key = format(d, "yyyy-MM-dd");
        // La richiesta approvata vince se quel giorno non ha ore lavorate
        // vere: una timbratura vuota non deve nascondere ferie/malattia.
        if (!map[key] || (map[key].ore ?? 0) === 0) {
          map[key] = { status: r.tipo || "permesso" };
        }
      }
    }

    const righe = (registro.data?.giorni ?? []).map(g => ({
      data_lavoro: g.giorno, ore_lavorate: g.approvate + g.da_approvare,
    }));
    const calendario = aggiungiOreRapportini(map, righe);
    return storico ? aggiungiOreRapportini(calendario, personali.data ?? []) : calendario;
  }, [orari.data, assenze.data, registro.data, storico, personali.data, monthStart, monthEnd]);

  // Giorni del calendario
  const days = eachDayOfInterval({ start: monthStart, end: monthEnd });
  const startPadding = (getDay(monthStart) + 6) % 7; // Lunedi = 0

  // KPI
  const giorniPresente = Object.values(dayStatusMap).filter(d => d.status === "presente").length;
  const oreTotali = Object.values(dayStatusMap).reduce((sum, d) => sum + (d.ore ?? 0), 0);
  const giorniFerie = Object.values(dayStatusMap).filter(d => d.status === "ferie").length;
  const giorniMalattia = Object.values(dayStatusMap).filter(d => d.status === "malattia").length;

  const giornoAttivo = selectedDay ? format(selectedDay, "yyyy-MM-dd") : null;
  const selectedDayData = giornoAttivo ? dayStatusMap[giornoAttivo] : null;
  const consuntivo = registro.data?.giorni.find(g => g.giorno === giornoAttivo);
  const statiMese = new Set(Object.values(dayStatusMap).map(g => g.status));

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <div>
        <h1 className="text-xl md:text-2xl font-semibold tracking-tight">{tr("Le mie presenze")}</h1>
        <p className="text-xs md:text-sm text-muted-foreground mt-0.5">{tr("I giorni e le ore che hai lavorato")}</p>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 divide-x divide-y overflow-hidden rounded-lg border bg-card sm:grid-cols-4 sm:divide-y-0">
        {[
          { label: tr("Giorni presente"), value: giorniPresente },
          { label: tr("Ore totali"), value: oreBrevi(oreTotali) },
          { label: tr("Giorni ferie"), value: giorniFerie },
          { label: tr("Giorni malattia"), value: giorniMalattia },
        ].map(kpi => (
          <div key={kpi.label} className="p-3 sm:px-5">
            <p className="text-xs font-medium text-muted-foreground">{kpi.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{isError || isLoading ? "—" : kpi.value}</p>
          </div>
        ))}
      </div>

      <div className="grid items-start gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,29rem),1fr))]">
        <div className="min-w-0 space-y-3">
          {/* Calendario */}
          <Card className="rounded-lg shadow-none">
            <CardHeader className="border-b px-3 py-1">
              <div className="flex items-center justify-between">
                <button aria-label={tr("Mese precedente")} onClick={() => { setSelectedDay(null); setCurrentMonth(m => subMonths(m, 1)); }} className="grid size-11 place-items-center rounded-md hover:bg-muted active:bg-muted">
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <CardTitle className="text-base capitalize">
                  {format(currentMonth, "MMMM yyyy", { locale: dateFnsCampo() })}
                </CardTitle>
                <button aria-label={tr("Mese successivo")} onClick={() => { setSelectedDay(null); setCurrentMonth(m => addMonths(m, 1)); }} className="grid size-11 place-items-center rounded-md hover:bg-muted active:bg-muted">
                  <ChevronRight className="w-5 h-5" />
                </button>
              </div>
            </CardHeader>
            <CardContent className="p-2 sm:p-4">
              {isError ? (
                <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-4 text-center text-sm text-destructive">
                  {tr("Non riesco a caricare le presenze. Controlla la connessione e riapri la pagina.")}
                </p>
              ) : isLoading ? (
                <div className="flex justify-center py-12">
                  <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
                </div>
              ) : (
                <>
                  {/* Header giorni */}
                  <div className="grid grid-cols-7 gap-1 mb-1">
                    {GIORNI_SETTIMANA.map(g => (
                      <div key={g} className="text-center text-xs font-medium text-muted-foreground py-1">{tr(g)}</div>
                    ))}
                  </div>

                  {/* Griglia giorni */}
                  <div className="grid grid-cols-7 gap-1">
                    {Array.from({ length: startPadding }).map((_, i) => (
                      <div key={`pad-${i}`} />
                    ))}
                    {days.map(day => {
                      const key = format(day, "yyyy-MM-dd");
                      const data = dayStatusMap[key];
                      const isSelected = selectedDay && isSameDay(day, selectedDay);
                      const isCurrentDay = key === oggi;
                      const isFuture = key > oggi;

                      return (
                        <button
                          key={key}
                          aria-pressed={isSelected ?? false}
                          aria-current={isCurrentDay ? "date" : undefined}
                          aria-label={[format(day, "d MMMM yyyy", { locale: dateFnsCampo() }),
                            data && tr(STATUS_LABELS[data.status] ?? data.status),
                            data?.ore != null && oreBrevi(data.ore)].filter(Boolean).join(" · ")}
                          onClick={() => setSelectedDay(isSelected ? null : day)}
                          className={cn(
                            "flex min-h-12 min-w-0 flex-col items-center justify-center rounded-md text-sm tabular-nums hover:bg-muted sm:min-h-14",
                            data?.status === "presente" && "bg-emerald-50 text-emerald-950",
                            isSelected ? "ring-2 ring-primary" : "",
                            isCurrentDay ? "font-bold" : "",
                            isFuture && !data ? "text-muted-foreground" : "",
                          )}
                        >
                          <span>{format(day, "d")}</span>
                          {data?.ore ? (
                            <span className="max-w-full truncate text-[10px] font-medium text-emerald-800 sm:text-xs">{oreBrevi(data.ore)}</span>
                          ) : data ? (
                            <span className={cn("mt-1 size-2 rounded-full", STATUS_COLORS[data.status] || "bg-gray-300")} />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>

                  {/* Legenda */}
                  <div className="mt-3 flex flex-wrap items-center gap-3 border-t pt-3">
                    <span className="mr-auto text-xs text-muted-foreground">{tr("Seleziona un giorno per vedere il dettaglio")}</span>
                    {Object.entries(STATUS_LABELS).filter(([key]) => statiMese.has(key)).map(([key, label]) => (
                      <div key={key} className="flex items-center gap-1.5">
                        <div className={cn("w-2.5 h-2.5 rounded-full", STATUS_COLORS[key])} />
                        <span className="text-xs text-muted-foreground">{tr(label)}</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          {/* Dettaglio giorno selezionato */}
          {selectedDay && !isError && !isLoading && (
            <Card className="rounded-lg shadow-none">
              <CardContent aria-live="polite" className="p-4">
                <p className="text-sm font-semibold text-foreground capitalize mb-2">
                  {format(selectedDay, "EEEE d MMMM yyyy", { locale: dateFnsCampo() })}
                </p>
                {!!consuntivo?.cantieri.length && (
                  <p className="mb-2 break-words text-sm text-muted-foreground">{consuntivo.cantieri.join(" · ")}</p>
                )}
                {selectedDayData ? (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="rounded-md text-xs">
                        {STATUS_LABELS[selectedDayData.status] ? tr(STATUS_LABELS[selectedDayData.status]) : selectedDayData.status}
                      </Badge>
                    </div>
                    {selectedDayData.entrata && (
                      <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <Clock className="w-4 h-4" />
                        <span>{tr("Entrata: {ora}", { ora: selectedDayData.entrata?.slice(0, 5) ?? "" })}</span>
                        {selectedDayData.uscita && <span>{tr("— Uscita: {ora}", { ora: selectedDayData.uscita.slice(0, 5) })}</span>}
                      </div>
                    )}
                    {selectedDayData.ore != null && (
                      <p className="text-sm text-muted-foreground">
                        {tr("Ore lavorate:")} <span className="text-primary font-semibold">{oreBrevi(selectedDayData.ore)}</span>
                        {selectedDayData.daRapportino && <span> · {tr("dal rapportino")}</span>}
                      </p>
                    )}
                  </div>
                ) : !consuntivo ? (
                  <p className="text-sm text-muted-foreground">{tr("Nessun dato per questo giorno")}</p>
                ) : null}
                {consuntivo && (
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm font-medium">
                    {consuntivo.approvate > 0 && <span className="text-emerald-800">{oreBrevi(consuntivo.approvate)} {tr("approvate")}</span>}
                    {consuntivo.da_approvare > 0 && <span className="text-amber-900">{oreBrevi(consuntivo.da_approvare)} {tr("da approvare")}</span>}
                    {consuntivo.respinte > 0 && <span className="text-red-800">{oreBrevi(consuntivo.respinte)} {tr("respinte")}</span>}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>
        {abilitato && <OreApprovateMese mese={currentMonth} registro={registro} giornoAttivo={giornoAttivo} />}
      </div>
    </div>
  );
}
