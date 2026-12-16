import { UniformSelect } from "@/components/ui/uniform-select";
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import type { TeamAccount } from "@/hooks/useTeamCalendars";

export function warning(a: TeamAccount, enabled: boolean) {
  if (a.status !== "connected") {
    return "Il titolare deve ricollegare l’account dal proprio profilo.";
  }
  if (!enabled || a.provider !== "google") return null;
  const last = a.history?.find((h) => h.status !== "in_progress");
  if (last?.status === "error") {
    return "Ultimo ciclo automatico fallito. Verifica accesso e permessi.";
  }
  if (!a.last_sync_at && !last) return "Nessuna sincronizzazione rilevata.";
  if (
    Date.now() -
        Math.max(
          Date.parse(a.last_sync_at || "") || 0,
          Date.parse(last?.at || "") || 0,
        ) > 86400000
  ) return "Nessun aggiornamento da oltre 24 ore.";
  return null;
}
export function History({ a }: { a: TeamAccount }) {
  if (a.provider !== "google") return null;
  return (
    <details className="rounded-lg border p-3">
      <summary className="cursor-pointer font-medium">
        Storico delle sincronizzazioni automatiche
      </summary>
      <p className="my-2 text-xs text-muted-foreground">
        Esiti dell’utente per questa azienda negli ultimi 12 cicli del servizio.
      </p>
      {a.history?.length
        ? a.history.map((h) => (
          <div
            key={h.at}
            className="flex justify-between border-t py-2 text-xs"
          >
            <time dateTime={h.at}>
              {new Date(h.at).toLocaleString("it-IT")}
            </time>
            <strong className={h.status === "error" ? "text-destructive" : ""}>
              {h.status === "ok"
                ? "Completata"
                : h.status === "error"
                ? "Errore"
                : "Già in corso"}
            </strong>
          </div>
        ))
        : (
          <p>
            {a.history ? "Nessun esito recente" : "Storico non disponibile"}
          </p>
        )}
    </details>
  );
}
export function CalendarCheck(
  { company, options }: {
    company: string;
    options: { id: string; name: string; route: string; owner: string }[];
  },
) {
  const [id, pick] = useState("");
  const selected = options.find((o) => o.id === id) ?? options[0];
  const rome = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" });
  const today = rome.format(new Date());
  const [date, setDate] = useState(today);
  const [time, setTime] = useState("");
  const check = useMutation({
    mutationFn: async (params: { calendarId: string; date: string }) => {
      const { data, error } = await supabase.functions.invoke(
        "google-calendar-auth",
        { body: { companyId: company, action: "team-preview", ...params } },
      );
      if (error || !Array.isArray(data?.slots)) {
        throw new Error("Verifica non riuscita");
      }
      return data.slots as string[];
    },
  });
  if (!selected) return null;
  const slots =
    check.variables?.calendarId === selected.id && check.variables.date === date
      ? check.data
      : undefined;
  return (
    <details className="rounded-lg border bg-card px-4 py-3">
      <summary className="cursor-pointer font-semibold">
        Simula prenotazione
      </summary>
      <p className="mt-2 text-xs text-muted-foreground">
        Verifica gli orari disponibili per WhatsApp e centralino. Nessun evento
        o messaggio verrà creato.
      </p>
      <form
        className="my-3 flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          check.mutate({ calendarId: selected.id, date });
        }}
      >
        <label className="min-w-0 flex-1 basis-52">
          Calendario<UniformSelect
            className="mt-1 h-10 w-full rounded-md border bg-background px-2"
            value={selected.id}
            onChange={(e) => {
              pick(e.target.value);
              check.reset();
            }}
          >
            {options.map((o) => (
              <option key={o.id} value={o.id}>{o.name} · {o.owner}</option>
            ))}
          </UniformSelect>
        </label>
        <label>
          Giorno{" "}
          <Input
            required
            type="date"
            min={today}
            max={new Date(Date.parse(today) + 60 * 86400000).toISOString()
              .slice(0, 10)}
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              check.reset();
            }}
          />
        </label>
        <label>
          Ora di Roma (facoltativa)<Input
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
          />
        </label>
        <Button disabled={check.isPending} type="submit">
          {check.isPending ? "Verifica…" : "Verifica orari"}
        </Button>
      </form>
      <p className="text-sm">Destinazione configurata · {selected.route}</p>
      {check.isError && (
        <p role="alert">
          Disponibilità non verificabile. Riprova senza confermare l’orario.
        </p>
      )}
      {slots && (
        <div role="status" className="mt-3 space-y-2 border-t pt-3">
          <strong>
            {time
              ? (slots.includes(time)
                ? "Orario disponibile"
                : "Orario non disponibile o fuori fascia")
              : slots.length
              ? "Orari disponibili"
              : "Nessun orario disponibile"}
          </strong>
          <div className="flex flex-wrap gap-2">
            {slots.map((s) => (
              <span
                key={s}
                className={s === time
                  ? "rounded bg-primary px-2 text-primary-foreground"
                  : "rounded bg-muted px-2"}
              >
                {s}
              </span>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            La verifica usa i dati sincronizzati e le regole del calendario. La
            disponibilità verrà ricontrollata alla prenotazione.
          </p>
        </div>
      )}
    </details>
  );
}
