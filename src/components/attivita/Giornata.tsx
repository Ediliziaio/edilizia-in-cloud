import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuth } from "@/contexts/AuthContext";
import { useDailyHours } from "@/hooks/useDailyHours";
import { daily } from "@/lib/attivita/operazioni";
import { giornoRoma } from "@/lib/attivita/squadra";
import { supabase } from "@/integrations/supabase/client";
import { campoDayWindow, summarizeCampoTime } from "@/lib/campo/timeSummary";
import { orePreviste, oreTesto, oraRoma } from "@/lib/attivita/giornata";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useTaskStatuses } from "@/hooks/useTaskStatuses";
import { Button } from "@/components/ui/button";

type Props = { company: string; day: string; person: string };
type Riga = { id: string; quando?: string; testo: string; nota?: string; to?: string };
type Gruppo = { id: string; titolo: string; conto: string | number; righe: Riga[]; nota?: string };

function usePresenze({ company, day, person }: Props, attiva: boolean) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["registro-giornata", "presenze", company, user?.id, person, day],
    enabled: attiva,
    gcTime: 0,
    retry: false,
    refetchInterval: 60000,
    queryFn: async () => {
      const pr = await supabase
        .from("hr_profili")
        .select("id,employee_id,user_id,ore_giornaliere,orario_inizio,orario_fine,giorni_lavorativi,orario_tipo,data_assunzione,data_cessazione")
        .eq("company_id", company)
        .eq("user_id", person);
      if (pr.error) throw pr.error;
      const matches = pr.data.filter(x => x.user_id === person
        && (!x.data_assunzione || x.data_assunzione <= day)
        && (!x.data_cessazione || x.data_cessazione >= day));
      if (matches.length !== 1) return null;
      const profile = matches[0];
      const { start, end } = campoDayWindow(day);
      const [hr, clock] = await Promise.all([
        supabase.from("hr_giornate").select("ore_previste,ore_lavorate,ore_straordinario,anomalia")
          .eq("company_id", company).eq("profilo_id", profile.id).eq("data", day).maybeSingle(),
        supabase.from("hr_timbrature").select("tipo,timestamp,ora_evento")
          .eq("company_id", company).eq("profilo_id", profile.id).eq("data_evento", day).order("timestamp"),
      ]);
      const stamps = clock.data ?? [];
      const summary = summarizeCampoTime(stamps.map(r => ({
        tipo: r.tipo === "inizio_pausa" ? "pausa_inizio" : r.tipo === "fine_pausa" ? "pausa_fine" : r.tipo,
        timestamp_evento: r.timestamp,
        order_id: null as string | null,
      })), { start, end, now: new Date(), includeOpen: false });
      return { profile, hr: hr.data, stamps, summary, clockError: !!clock.error, hrError: !!hr.error };
    },
  });
}

function useAgenda({ company, day, person }: Props, agenda: boolean, calls: boolean) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["registro-giornata", "agenda", company, user?.id, person, day, agenda, calls],
    enabled: agenda || calls,
    gcTime: 0,
    retry: false,
    queryFn: async () => {
      const { start, end } = campoDayWindow(day);
      const [a, c, h] = await Promise.all([
        agenda ? supabase.from("appointments").select("id,title,appointment_time,is_completed,cancelled_at")
          .eq("company_id", company).eq("assigned_to", person).eq("appointment_date", day).eq("is_blocked_slot", false) : null,
        calls ? supabase.from("call_logs").select("id,started_at,duration_sec")
          .eq("company_id", company).eq("user_id", person).gte("started_at", start.toISOString()).lt("started_at", end.toISOString()) : null,
        calls ? supabase.from("human_call_logs").select("id,started_at,duration_seconds,contact_name")
          .eq("company_id", company).eq("user_id", person).gte("started_at", start.toISOString()).lt("started_at", end.toISOString()) : null,
      ]);
      return {
        appointments: (a?.data ?? []).sort((x, y) => (x.appointment_time ?? "").localeCompare(y.appointment_time ?? "")),
        calls: [
          ...(c?.data ?? []).map(x => ({ id: x.id, at: x.started_at, seconds: x.duration_sec, name: "" })),
          ...(h?.data ?? []).map(x => ({ id: x.id, at: x.started_at, seconds: x.duration_seconds, name: x.contact_name ?? "" })),
        ].filter(x => x.at).sort((x, y) => x.at.localeCompare(y.at)),
        partial: !!(a?.error || c?.error || h?.error),
      };
    },
  });
}

const durata = (seconds: number) => seconds < 60 ? seconds + " s" : Math.floor(seconds / 60) + " min" + (seconds % 60 ? " " + seconds % 60 + " s" : "");

/** La giornata di una persona in due righe: le ore a confronto e, a richiesta, un elenco alla volta. */
export default function Giornata(props: Props & { name: string }) {
  const { company, day, person, name } = props;
  const t = useT();
  const p = usePermissions();
  const { user } = useAuth();
  const [open, setOpen] = useState("");
  const pronto = !p.isLoading;
  const vedePresenze = pronto && p.canViewPersone;
  const vedeAgenda = pronto && p.canViewMarketingAppointments && (person === user?.id || p.canViewAllTeamCalendar);
  const vedeChiamate = pronto && p.canViewCallcenterDashboard && (person === user?.id || p.isAdmin);
  const vedeScadenze = pronto && (p.isAdmin || p.canViewTeamTasks);
  const presenze = usePresenze(props, vedePresenze);
  const agenda = useAgenda(props, vedeAgenda, vedeChiamate);
  const storico = useQuery({
    queryKey: ["registro-giornata", "storico", company, user?.id, person, day],
    queryFn: () => daily(company, person, day),
    enabled: vedeScadenze,
    gcTime: 0,
    retry: false,
    refetchInterval: 60000,
  });
  const hours = useDailyHours(undefined, { da: day, a: day }, { enabled: !!presenze.data?.profile.employee_id });
  const aperte = storico.data?.available ? storico.data.open : [];
  const { statuses } = useTaskStatuses(company, aperte.map(r => r.status));

  const numeri: { titolo: string; ore?: number | null; nota: string }[] = [];
  const gruppi: Gruppo[] = [];
  if (vedeAgenda && agenda.data?.appointments.length) gruppi.push({
    id: "appuntamenti", titolo: t("Appuntamenti"), conto: agenda.data.appointments.length,
    righe: agenda.data.appointments.map(a => ({
      id: a.id, quando: a.appointment_time?.slice(0, 5) ?? "—", testo: a.title,
      nota: a.cancelled_at ? t("Annullato") : a.is_completed ? t("Completato") : t("Pianificato"),
      to: `/azienda/marketing/calendario?appuntamento=${a.id}&giorno=${day}`,
    })),
  });
  if (vedeChiamate && agenda.data?.calls.length) gruppi.push({
    id: "chiamate", titolo: t("Chiamate"), conto: agenda.data.calls.length,
    righe: agenda.data.calls.map(c => ({ id: c.id, quando: oraRoma(c.at), testo: c.name || t("Chiamata"), nota: c.seconds == null ? undefined : durata(c.seconds) })),
  });
  if (presenze.data) {
    const { profile, hr, stamps, summary, clockError, hrError } = presenze.data;
    const planned = orePreviste(day, profile, hr?.ore_previste);
    const entries = hours.allowed && profile.employee_id
      ? hours.data?.lines.filter(x => x.employeeId === profile.employee_id && x.day === day) : undefined;
    const orario = profile.orario_inizio && profile.orario_fine ? profile.orario_inizio.slice(0, 5) + " – " + profile.orario_fine.slice(0, 5) : "";
    const pending = entries?.filter(x => x.pending).length ?? 0;
    numeri.push(
      { titolo: t("Ore previste"), ore: planned, nota: orario || (planned == null ? t("Da verificare in Personale") : "") },
      { titolo: t("Presenza"), ore: hr?.ore_lavorate, nota: hrError ? t("Lettura non riuscita") : hr?.anomalia ? t("Anomalia da verificare") : hr ? "" : t("Giornata non registrata") },
      { titolo: t("Timbrature"), ore: stamps.length && !summary.issues.length ? summary.workMinutes / 60 : null,
        nota: clockError ? t("Lettura non riuscita") : summary.issues.length ? t("Timbrature incomplete") : stamps.length ? t("Al netto delle pause") : t("Senza timbrature") },
    );
    if (hours.allowed) numeri.push({
      titolo: t("Rapportini"), ore: entries?.length ? entries.reduce((a, x) => a + x.hours, 0) : null,
      nota: !profile.employee_id ? t("Dipendente da collegare") : hours.error ? t("Lettura non riuscita") : hours.loading ? t("Caricamento…")
        : !entries?.length ? t("Nessuna ora attribuita") : pending ? t("{n} da approvare", { n: pending }) : "",
    });
    const tipi: Record<string, string> = {
      entrata: t("Entrata"), uscita: t("Uscita"), pausa_inizio: t("Inizio pausa"), inizio_pausa: t("Inizio pausa"), pausa_fine: t("Fine pausa"), fine_pausa: t("Fine pausa"),
    };
    if (stamps.length) gruppi.push({
      id: "timbrature", titolo: t("Timbrature"), conto: stamps.length,
      righe: stamps.map((r, i) => ({ id: String(i), quando: r.ora_evento?.slice(0, 5) || oraRoma(r.timestamp), testo: tipi[r.tipo] ?? r.tipo.replaceAll("_", " ") })),
    });
    if (entries?.length) gruppi.push({
      id: "rapportini", titolo: t("Rapportini"), conto: entries.length,
      righe: entries.map(x => ({ id: x.key, quando: oreTesto(x.hours), testo: hours.data?.orders.find(o => o.id === x.orderId)?.name || t("Commessa"), nota: x.activity || undefined, to: "/azienda/ordini/" + x.orderId })),
    });
  }
  if (storico.data?.sessions.length) {
    const { sessions } = storico.data;
    const totale = sessions.reduce((n, r) => n + (Date.parse(r.end) - Date.parse(r.start)) / 1000, 0);
    gruppi.push({
      id: "tempo", titolo: t("Tempo sulle attività"), conto: oreTesto(totale / 3600),
      righe: sessions.map(r => ({ id: String(r.id), quando: oraRoma(r.start) + " – " + (r.live ? t("in corso") : oraRoma(r.end)), testo: r.title })),
    });
  }
  if (aperte.length) gruppi.push({
    id: "scadenze", titolo: day === giornoRoma(new Date()) ? t("Attività in scadenza o scadute") : t("In scadenza o scadute a fine giornata"), conto: aperte.length,
    righe: aperte.map(r => ({
      id: r.id, quando: r.due.slice(8, 10) + "/" + r.due.slice(5, 7), testo: r.title,
      nota: statuses.find(s => s.value === r.status)?.label ?? r.status.replaceAll("_", " "),
      to: "/azienda/attivita?tab=posta&scheda=" + r.id,
    })),
    nota: t("Solo schede ancora visibili, con il titolo attuale."),
  });
  const guasto = presenze.isError || agenda.isError || storico.isError || !!agenda.data?.partial;
  const senzaProfilo = presenze.isSuccess && !presenze.data;
  if (!numeri.length && !gruppi.length && !guasto && !senzaProfilo) return null;
  const scelto = gruppi.find(g => g.id === open);
  return (
    <section aria-label={t("Giornata di {nome}", { nome: name })} className="space-y-2.5 border-b px-4 py-3 text-sm">
      {numeri.length > 0 && (
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 sm:flex sm:flex-wrap sm:gap-x-10">
          {numeri.map(n => (
            <div key={n.titolo} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{n.titolo}</dt>
              <dd className="flex flex-wrap items-baseline gap-x-2">
                <strong className="font-semibold tabular-nums">{oreTesto(n.ore)}</strong>
                {n.nota && <span className="text-xs text-muted-foreground">{n.nota}</span>}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {senzaProfilo && <p className="text-xs text-muted-foreground">{t("Ore non disponibili: profilo del personale non collegato in questa data.")}</p>}
      {(gruppi.length > 0 || guasto) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {gruppi.map(g => (
            <Button key={g.id} size="sm" variant={open === g.id ? "scelta" : "outline"} aria-expanded={open === g.id} className="h-8 gap-1.5 px-2.5 text-xs"
              onClick={() => setOpen(open === g.id ? "" : g.id)}>
              {g.titolo}<span className="tabular-nums text-muted-foreground">{g.conto}</span>
            </Button>
          ))}
          {guasto && (
            <Button size="sm" variant="ghost" className="h-8 px-2.5 text-xs text-destructive"
              onClick={() => [presenze, agenda, storico].forEach(q => { if (q.isError || q === agenda) void q.refetch(); })}>
              {t("Dati della giornata incompleti")} · {t("Riprova")}
            </Button>
          )}
        </div>
      )}
      {scelto && (
        <div>
          <ul className="max-h-64 divide-y overflow-y-auto rounded-lg border">
            {scelto.righe.map(r => (
              <li key={r.id} className="flex min-h-9 items-center gap-3 px-3 py-1.5 text-[13px]">
                {r.quando && <span className="min-w-11 shrink-0 tabular-nums text-muted-foreground">{r.quando}</span>}
                {r.to ? <Link to={r.to} className="min-w-0 truncate text-primary hover:underline">{r.testo}</Link> : <span className="min-w-0 truncate">{r.testo}</span>}
                {r.nota && <span className="ms-auto shrink-0 text-xs text-muted-foreground">{r.nota}</span>}
              </li>
            ))}
          </ul>
          {scelto.nota && <p className="mt-1 text-xs text-muted-foreground">{scelto.nota}</p>}
        </div>
      )}
      {numeri.filter(n => n.ore).length > 2 && (
        <p className="text-xs text-muted-foreground">{t("Sono misure diverse delle stesse ore: non si sommano.")}</p>
      )}
    </section>
  );
}
