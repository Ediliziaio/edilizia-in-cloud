import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuth } from "@/contexts/AuthContext";
import { useDailyHours } from "@/hooks/useDailyHours";
import { daily } from "@/lib/attivita/operazioni";
import { giornoRoma } from "@/lib/attivita/squadra";
import { supabase } from "@/integrations/supabase/client";
import { campoDayWindow, summarizeCampoTime } from "@/lib/campo/timeSummary";
import { orePreviste, oreTesto, oraRoma } from "@/lib/attivita/giornata";
import { Clock3, CalendarDays, HardHat, ClipboardList } from "lucide-react";
import { Link } from "react-router-dom";
type Props = { company: string; day: string; person: string };
function Presenze({ company, day, person }: Props) {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: ["registro-giornata", "presenze", company, user?.id, person, day],
    gcTime: 0,
    retry: false,
    refetchInterval: 60000,
    queryFn: async () => {
      const pr = await supabase
        .from("hr_profili")
        .select(
          "id,employee_id,user_id,ore_giornaliere,orario_inizio,orario_fine,giorni_lavorativi,orario_tipo,data_assunzione,data_cessazione",
        )
        .eq("company_id", company)
        .eq("user_id", person);
      if (pr.error) throw pr.error;
      const matches = pr.data.filter(
        (x) =>
          x.user_id === person &&
          (!x.data_assunzione || x.data_assunzione <= day) &&
          (!x.data_cessazione || x.data_cessazione >= day),
      );
      if (matches.length !== 1) return null;
      const profile = matches[0];
      const { start, end } = campoDayWindow(day);
      const [hr, clock] = await Promise.all([
        supabase
          .from("hr_giornate")
          .select("ore_previste,ore_lavorate,ore_straordinario,anomalia")
          .eq("company_id", company)
          .eq("profilo_id", profile.id)
          .eq("data", day)
          .maybeSingle(),
        supabase
          .from("hr_timbrature")
          .select("tipo,timestamp,ora_evento")
          .eq("company_id", company)
          .eq("profilo_id", profile.id)
          .eq("data_evento", day)
          .order("timestamp"),
      ]);
      const stamps = clock.data ?? [];
      const summary = summarizeCampoTime(
        stamps.map((r) => ({
          tipo:
            r.tipo === "inizio_pausa"
              ? "pausa_inizio"
              : r.tipo === "fine_pausa"
                ? "pausa_fine"
                : r.tipo,
          timestamp_evento: r.timestamp,
          order_id: null as string | null,
        })),
        { start, end, now: new Date(), includeOpen: false },
      );
      return {
        profile,
        hr: hr.data,
        stamps,
        summary,
        clockError: !!clock.error,
        hrError: !!hr.error,
      };
    },
  });
  const hours = useDailyHours(
    undefined,
    { da: day, a: day },
    { enabled: !!q.data?.profile.employee_id },
  );
  if (q.isPending) return <p>Caricamento presenze…</p>;
  if (q.isError || !q.data)
    return (
      <p>
        {q.isError
          ? "Presenze non disponibili"
          : "Profilo HR non collegato o non univoco per questa data"}
      </p>
    );
  const { profile, hr, stamps, summary, clockError, hrError } = q.data;
  const planned = orePreviste(day, profile, hr?.ore_previste);
  const entries =
    hours.allowed && profile.employee_id
      ? hours.data?.lines.filter(
          (x) => x.employeeId === profile.employee_id && x.day === day,
        )
      : undefined;
  const cards = [
    {
      icon: CalendarDays,
      title: "Ore previste",
      value: oreTesto(planned),
      hint:
        hr?.ore_previste != null
          ? "Giornata HR"
          : planned == null
            ? "Da verificare in Personale"
            : "Orario standard attuale",
    },
    {
      icon: Clock3,
      title: "Presenza HR",
      value: oreTesto(hr?.ore_lavorate),
      hint: hrError
        ? "Lettura non riuscita"
        : hr?.anomalia
          ? "Anomalia da verificare"
          : hr
            ? "Registro presenze"
            : "Giornata non registrata",
    },
    {
      icon: ClipboardList,
      title: "Turni chiusi",
      value: oreTesto(
        stamps.length && !summary.issues.length
          ? summary.workMinutes / 60
          : null,
      ),
      hint: clockError
        ? "Lettura non riuscita"
        : summary.issues.length
          ? "Timbrature incomplete"
          : stamps.length
            ? "Al netto delle pause"
            : "Senza timbrature",
    },
    ...(hours.allowed
      ? [
          {
            icon: HardHat,
            title: "Rapportini",
            value: oreTesto(
              entries?.length ? entries.reduce((a, x) => a + x.hours, 0) : null,
            ),
            hint: !profile.employee_id
              ? "Dipendente da collegare"
              : hours.error
                ? "Lettura non riuscita"
                : hours.loading
                  ? "Caricamento…"
                  : entries?.length
                    ? entries.filter((x) => x.pending).length + " da approvare"
                    : "Nessuna ora attribuita",
          },
        ]
      : []),
  ];
  return (
    <>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map(({ icon: Icon, title, value, hint }) => (
          <div
            key={title}
            className="rounded-xl border bg-background px-3 py-2"
          >
            <div className="flex items-center gap-2 text-muted-foreground">
              <Icon size={15} />
              {title}
            </div>
            <b className="text-xl tabular-nums">{value}</b>
            <p className="text-xs text-muted-foreground">{hint}</p>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {profile.orario_inizio && profile.orario_fine && (
          <span className="rounded-md bg-muted px-2 py-1">
            Standard {profile.orario_inizio.slice(0, 5)} –{" "}
            {profile.orario_fine.slice(0, 5)}
          </span>
        )}
        {stamps.map((r, i) => (
          <span
            key={i}
            className="rounded-md bg-emerald-50 px-2 py-1 text-emerald-900"
          >
            {r.ora_evento?.slice(0, 5) || oraRoma(r.timestamp)} ·{" "}
            {r.tipo.replaceAll("_", " ")}
          </span>
        ))}
      </div>
      {entries?.map((x) => (
        <Link
          className="block text-primary underline"
          key={x.key}
          to={"/azienda/ordini/" + x.orderId}
        >
          {hours.data?.orders.find((o) => o.id === x.orderId)?.name ||
            "Commessa"}{" "}
          · {oreTesto(x.hours)} {x.activity}
        </Link>
      ))}
      <p className="text-xs text-muted-foreground">
        Presenze, timbrature e rapportini possono riferirsi alle stesse ore. I
        valori sono separati.
      </p>
    </>
  );
}
function AgendaRegistro({ company, person, day }: Props) {
  const p = usePermissions(),
    { user } = useAuth();
  const agenda =
    p.canViewMarketingAppointments &&
    (person === user?.id || p.canViewAllTeamCalendar);
  const calls =
    p.canViewCallcenterDashboard && (person === user?.id || p.isAdmin);
  const q = useQuery({
    queryKey: [
      "registro-giornata",
      "agenda",
      company,
      user?.id,
      person,
      day,
      agenda,
      calls,
    ],
    enabled: !p.isLoading && (agenda || calls),
    gcTime: 0,
    retry: false,
    queryFn: async () => {
      const { start, end } = campoDayWindow(day);
      const [a, c, h] = await Promise.all([
        agenda
          ? supabase
              .from("appointments")
              .select("appointment_time,is_completed,cancelled_at")
              .eq("company_id", company)
              .eq("assigned_to", person)
              .eq("appointment_date", day)
              .eq("is_blocked_slot", false)
          : null,
        calls
          ? supabase
              .from("call_logs")
              .select("started_at,duration_sec")
              .eq("company_id", company)
              .eq("user_id", person)
              .gte("started_at", start.toISOString())
              .lt("started_at", end.toISOString())
          : null,
        calls
          ? supabase
              .from("human_call_logs")
              .select("started_at,duration_seconds")
              .eq("company_id", company)
              .eq("user_id", person)
              .gte("started_at", start.toISOString())
              .lt("started_at", end.toISOString())
          : null,
      ]);
      const rows = (a?.data ?? []).map((x) => ({
        time: x.appointment_time?.slice(0, 5) ?? "—",
        label:
          "Appuntamento · " +
          (x.cancelled_at
            ? "annullato"
            : x.is_completed
              ? "completato"
              : "pianificato"),
      }));
      for (const x of [
        ...(c?.data ?? []).map((x) => ({
          ...x,
          duration: x.duration_sec,
          source: "Registro chiamate",
        })),
        ...(h?.data ?? []).map((x) => ({
          ...x,
          duration: x.duration_seconds,
          source: "Centralino",
        })),
      ]) {
        if (x.started_at)
          rows.push({
            time: oraRoma(x.started_at),
            label:
              x.source +
              " · " +
              (x.duration == null ? "durata assente" : x.duration + " s"),
          });
      }
      return {
        rows: rows.sort((x, y) => x.time.localeCompare(y.time)),
        partial: !!(a?.error || c?.error || h?.error),
      };
    },
  });
  if (p.isLoading || !(agenda || calls)) return null;
  return (
    <details className="rounded-lg border p-3">
      <summary className="cursor-pointer font-medium">
        {[agenda && "Appuntamenti", calls && "Chiamate"]
          .filter(Boolean)
          .join(" · ")}{" "}
        · {q.data?.rows.length ?? "…"}{" "}
        {q.data?.partial || q.isError ? " · dati incompleti" : ""}
      </summary>
      {q.data?.rows.map((r, i) => (
        <div key={i} className="flex gap-3 border-t py-2">
          <b>{r.time}</b>
          {r.label}
        </div>
      ))}
    </details>
  );
}
function Scadenze({ person, day, company }: Props) {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: ["registro-giornata", "storico", company, user?.id, person, day],
    queryFn: () => daily(company, person, day),
    gcTime: 0,
    retry: false,
    refetchInterval: 60000,
  });
  if (!q.data)
    return q.isError ? (
      <button onClick={() => void q.refetch()}>
        Storico non disponibile · Riprova
      </button>
    ) : null;
  const { open, sessions, available } = q.data;
  const seconds = sessions.reduce(
    (n, r) => n + (Date.parse(r.end) - Date.parse(r.start)) / 1000,
    0,
  );
  return (
    <>
      {sessions.length > 0 && (
        <details className="rounded-lg border p-3" open>
          <summary className="cursor-pointer font-medium">
            Tempo su attività · {oreTesto(seconds / 3600)}{" "}
            {sessions.some((r) => r.live) && " · provvisorio"}
          </summary>
          {sessions.map((r) => (
            <p className="mt-1 text-sm" key={r.id}>
              {oraRoma(r.start)} – {oraRoma(r.end)} · {r.title}
            </p>
          ))}
        </details>
      )}
      {available ? (
        <details className="rounded-lg border p-3">
          <summary className="cursor-pointer font-medium">
            {open.length} attività aperte con scadenza entro il giorno scelto ·{" "}
            {day === giornoRoma(new Date())
              ? "situazione attuale"
              : "a fine giornata"}
          </summary>
          {open.map((r) => (
            <Link
              className="mt-2 flex justify-between gap-2 border-t pt-2 hover:underline"
              key={r.id}
              to={"/azienda/attivita?tab=regia&vista=progetti&commenti=" + r.id}
            >
              {r.title}
              <span>
                {r.due} · {r.status.replaceAll("_", " ")}
              </span>
            </Link>
          ))}
          <small>Solo schede ancora visibili, con il titolo attuale.</small>
        </details>
      ) : (
        <p className="text-xs text-muted-foreground">
          Nessuno storico delle scadenze disponibile per questa data.
        </p>
      )}
    </>
  );
}
type Event = { id: string; created_at: string; label: string };
export default function Giornata(
  props: Props & { name: string; events: Event[]; partial: boolean },
) {
  const p = usePermissions();
  const [hour, setHour] = useState("");
  const slots = Array.from({ length: 24 }, (_, i) =>
    String(i).padStart(2, "0"),
  );
  const buckets = new Map<string, Event[]>();
  for (const e of props.events) {
    const h = oraRoma(e.created_at).slice(0, 2);
    if (!buckets.has(h)) buckets.set(h, []);
    buckets.get(h)!.push(e);
  }
  const peak = Math.max(1, ...Array.from(buckets.values(), (x) => x.length));
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4 text-sm">
      <h3 className="text-base font-semibold">Giornata di {props.name}</h3>
      <AgendaRegistro {...props} />
      {!p.isLoading && p.canViewPersone && <Presenze {...props} />}
      {!p.isLoading && (p.isAdmin || p.canViewTeamTasks) && (
        <Scadenze {...props} />
      )}
      <div className="flex items-center justify-between gap-2">
        <b>Operazioni per ora · Roma</b>
        <span className="text-xs text-muted-foreground">
          {props.partial ? "Pagina corrente" : "Registro filtrato"}
        </span>
      </div>
      <div className="overflow-auto">
        <div className="flex min-w-[690px] gap-1">
          {slots.map((h) => {
            const count = buckets.get(h)?.length || 0;
            return (
              <button
                key={h}
                disabled={!count}
                aria-pressed={hour === h}
                aria-label={
                  h +
                  ":00 · " +
                  count +
                  (count === 1 ? " operazione" : " operazioni")
                }
                onClick={() => setHour(hour === h ? "" : h)}
                className="flex flex-1 flex-col items-center justify-end gap-1 rounded-md bg-muted/40 py-1 text-xs tabular-nums enabled:hover:bg-blue-50 aria-pressed:ring-1 aria-pressed:ring-inset aria-pressed:ring-blue-500"
              >
                <span>{count || ""}</span>
                <span
                  className="w-2/3 rounded-t bg-blue-500"
                  style={{
                    height: count ? Math.max(4, (count / peak) * 42) : 1,
                    opacity: count ? 1 : 0.15,
                  }}
                />
                {h}
              </button>
            );
          })}
        </div>
      </div>
      {hour && (
        <div className="max-h-56 divide-y overflow-auto rounded-lg bg-muted/30 px-3">
          {buckets.get(hour)?.map((e) => (
            <div className="flex gap-3 py-2" key={e.id}>
              <b className="tabular-nums">{oraRoma(e.created_at)}</b>
              {e.label}
            </div>
          ))}
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Seleziona un’ora per leggere le operazioni. Il registro può raggruppare
        modifiche ravvicinate. Le ore senza eventi non indicano inattività.
      </p>
    </section>
  );
}
