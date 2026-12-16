import { UniformSelect } from "@/components/ui/uniform-select";
import { CalendarCheck, History, warning } from "./CalendarCheck";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { CalendarBrand } from "./CalendarBrand";
import { ArrowRight, RefreshCw, Search, Settings2, Unlink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import {
  type TeamAccount,
  type TeamOverview,
  useTeamCalendars,
} from "@/hooks/useTeamCalendars";
import {
  PROVIDER_LABEL,
  useCalendariDiCasella,
} from "@/hooks/useCalendariEsterni";
import {
  direzioneDaModo,
  type DirezioneSync,
  DIREZIONI_SYNC,
  etichettaDirezione,
} from "@/lib/calendar/direzioneSync";

function nome(team: TeamOverview, id: string) {
  const p = team.people.find((p) => p.id === id);
  return [p?.first_name, p?.last_name].filter(Boolean).join(" ") ||
    "Utente non disponibile";
}
function configurazione(team: TeamOverview, a: TeamAccount) {
  const s = team.settings.find((x) => x.user_id === a.user_id);
  const p = team.prefs.find((x) => x.user_id === a.user_id);
  return {
    connectionId: a.id,
    owner: a.user_id,
    version: s?.updated_at ?? null,
    prefVersion: p?.updated_at ?? null,
    primary: s?.primary_calendar_id ?? "",
    conflicts: s?.conflict_calendar_ids ?? [],
    direction: p?.sync_direction ?? direzioneDaModo(s?.sync_mode),
    enabled: p?.sync_enabled !== false,
    privacy: s?.event_privacy ?? "full",
    importAll: !!s?.import_google_events_to_crm,
  };
}
type Props = {
  userId?: string;
  hours?: (id: string) => void;
  edit?: (id: string) => void;
  canEdit?: (id: string) => boolean;
};
const selectStyle =
  "mt-1 h-10 w-full rounded-md border bg-background px-2 text-sm";
export function TeamCalendars(props: Props) {
  const { effectiveCompany, user } = useAuth();
  const query = useTeamCalendars();
  if (query.isError || !effectiveCompany) {
    return (
      <div role="alert">
        Collegamenti non verificabili.{" "}
        <Button variant="outline" onClick={() => query.refetch()}>
          Riprova
        </Button>
      </div>
    );
  }
  if (!query.data) return <p role="status">Verifica dei calendari…</p>;
  return (
    <Overview
      key={effectiveCompany.id + user?.id + props.userId}
      {...props}
      companyId={effectiveCompany.id}
      team={query.data}
      refreshing={query.isFetching}
      refresh={() => query.refetch()}
    />
  );
}
function Status(
  { tone, children }: {
    tone: "green" | "blue" | "amber" | "neutral";
    children: string;
  },
) {
  const tones = {
    green:
      "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
    blue: "bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-200",
    amber: "bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
    neutral: "bg-muted text-muted-foreground",
  };
  return (
    <span
      className={`inline-flex w-fit items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium ${
        tones[tone]
      }`}
    >
      <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-current" />
      {children}
    </span>
  );
}
function Overview(
  { team, companyId, refresh, refreshing, userId, edit, hours, canEdit }:
    & Props
    & {
      team: TeamOverview;
      companyId: string;
      refreshing: boolean;
      refresh: () => void;
    },
) {
  const [id, open] = useState("");
  const [filter, search] = useState("");
  const nav = useNavigate();
  const accounts = team.accounts.filter((a) => !userId || a.user_id === userId);
  const selected = accounts.find((a) => a.id === id);
  const matches = (...parts: (string | null)[]) =>
    parts.join(" ").toLowerCase().includes(filter.trim().toLowerCase());
  const calendars = team.calendars.filter((c) =>
    !userId || c.owner_id === userId ||
    accounts.some((a) => a.id === c.external_connection_id)
  );
  const destinations = calendars.map((c) => {
    const linked = team.accounts.find((x) => x.id === c.external_connection_id);
    const fallback = !c.external_connection_id && !c.external_calendar_id
      ? team.accounts.find((x) =>
        x.provider === "google" && x.user_id === c.owner_id &&
        x.status === "connected" && configurazione(team, x).primary
      )
      : undefined;
    const account = linked ?? fallback;
    const cfg = account?.provider === "google"
      ? configurazione(team, account)
      : null;
    const issue = !c.is_active
      ? "Disabilitato"
      : !account
      ? (c.external_connection_id ? "Account non disponibile" : "Da collegare")
      : account.status !== "connected"
      ? "Da ricollegare"
      : linked && !c.external_calendar_id
      ? "Da verificare"
      : cfg && !cfg.enabled
      ? "In pausa"
      : account.provider === "outlook" || cfg?.direction === "from_google"
      ? "Sola lettura"
      : null;
    const label = fallback
      ? "Predefinito del responsabile"
      : c.external_calendar_name ??
        (account ? "Calendario da verificare" : "Nessun calendario esterno");
    return { c, account, issue, label, fallback };
  });
  const visible = destinations.filter(({ c, account, label, issue }) =>
    matches(
      c.name,
      nome(team, c.owner_id),
      label,
      issue,
      account?.account ?? null,
      account?.provider ?? null,
      account ? nome(team, account.user_id) : null,
    )
  );
  const results = accounts.filter((a) =>
    matches(a.account, nome(team, a.user_id), a.provider) ||
    visible.some((d) => d.account?.id === a.id)
  );
  const accountGrid =
    "grid items-center gap-3 max-md:grid-cols-[minmax(0,1fr)_auto] max-md:[&>div]:col-span-2 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_8rem_7rem]";
  const calendarGrid =
    "grid items-center gap-3 max-md:grid-cols-[minmax(0,1fr)_auto] max-md:[&>div]:col-span-2 md:grid-cols-[minmax(0,1fr)_1.25rem_minmax(0,1fr)_8rem_7rem]";
  const header =
    "bg-muted/40 px-4 py-2.5 text-xs font-medium text-muted-foreground max-md:hidden";
  const row = "border-t px-4 py-3.5 transition-colors hover:bg-muted/25";
  return (
    <div className="min-w-0 space-y-5 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto text-muted-foreground">
          <strong className="text-foreground">{accounts.length}</strong>{" "}
          account ·{" "}
          <strong className="text-foreground">{calendars.length}</strong>{" "}
          {calendars.length === 1
            ? "calendario aziendale"
            : "calendari aziendali"}
        </p>
        <div className="relative w-full max-sm:order-last sm:max-w-xs">
          <Search
            aria-hidden
            className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            className="h-9 pl-9"
            type="search"
            aria-label="Cerca persona, account o calendario"
            placeholder="Cerca persona, account o calendario"
            value={filter}
            onChange={(e) => search(e.target.value)}
          />
        </div>
        <Button
          size="sm"
          variant="outline"
          disabled={refreshing}
          onClick={refresh}
        >
          <RefreshCw
            className={`mr-2 size-4 ${refreshing ? "animate-spin" : ""}`}
          />Aggiorna
        </Button>
      </div>
      <section
        className="overflow-hidden rounded-lg border bg-card"
        aria-label="Account collegati"
      >
        <div className={`${accountGrid} ${header}`}>
          <span>Persona e account</span>
          <span>Sincronizzazione</span>
          <span>Stato account</span>
          <span className="text-right">Azioni</span>
        </div>
        {results.map((a) => {
          const cfg = configurazione(team, a);
          const alert = warning(a, cfg.enabled);
          const assigned = destinations.filter((d) => d.account?.id === a.id);
          const active = a.status === "connected";
          const mode = !active
            ? "Non disponibile"
            : a.provider === "google"
            ? (!cfg.enabled
              ? "In pausa"
              : !cfg.primary
              ? "Da configurare"
              : etichettaDirezione(cfg.direction))
            : a.provider === "outlook"
            ? "Sola lettura"
            : "CalDAV";
          return (
            <div key={a.id}>
              <div className={`${accountGrid} ${row}`}>
                <div className="flex min-w-0 items-center gap-3">
                  <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg border bg-background">
                    <CalendarBrand provider={a.provider} />
                  </span>
                  <div className="min-w-0">
                    <span className="font-semibold">
                      {nome(team, a.user_id)}
                    </span>
                    <p className="break-words text-xs text-muted-foreground">
                      {PROVIDER_LABEL[a.provider]}
                      {a.account && " · " + a.account}
                    </p>
                  </div>
                </div>
                <div>
                  <p className="font-medium">{mode}</p>
                  <p className="text-xs text-muted-foreground">
                    {a.last_sync_at
                      ? "Ultimo aggiornamento · " +
                        new Date(a.last_sync_at).toLocaleString("it-IT", {
                          dateStyle: "short",
                          timeStyle: "short",
                        })
                      : "Mai sincronizzato"}
                  </p>
                </div>
                <Status tone={active && !alert ? "green" : "amber"}>
                  {active
                    ? alert ? "Verifica" : "Collegato"
                    : a.status === "disconnected"
                    ? "Scollegato"
                    : "Da ricollegare"}
                </Status>
                <Button
                  className="justify-self-end"
                  variant="outline"
                  size="sm"
                  onClick={() => open(a.id)}
                >
                  <Settings2 className="mr-2 size-4" />
                  {a.provider === "google" ? "Gestisci" : "Dettagli"}
                </Button>
              </div>
              {alert && (
                <p className="px-4 pb-2 text-xs text-amber-800 dark:text-amber-200">
                  {alert}
                </p>
              )}
              {assigned.length > 0 && (
                <details className="px-4 pb-3 text-xs">
                  <summary className="cursor-pointer font-medium text-primary">
                    Calendari associati · {assigned.length}
                  </summary>
                  <ul className="mt-2 divide-y rounded-md border bg-muted/20 px-3">
                    {assigned.map((d) => (
                      <li
                        key={d.c.id}
                        className="flex flex-wrap items-center gap-2 py-2"
                      >
                        <strong>{d.c.name}</strong>
                        <ArrowRight className="size-3" aria-hidden />
                        {d.label}
                        {d.issue && <span>· {d.issue}</span>}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          );
        })}
        {!results.length && (
          <p role="status" className="p-4 text-muted-foreground">
            {accounts.length
              ? "Nessun account corrisponde alla ricerca."
              : "Nessun account esterno collegato."}
          </p>
        )}
      </section>
      <section className="overflow-hidden rounded-lg border bg-card">
        <h3 className="border-b px-4 py-3 font-semibold">
          Destinazioni degli appuntamenti
        </h3>
        <div className={`${calendarGrid} ${header}`}>
          <span>Calendario aziendale</span>
          <span />
          <span>Calendario esterno</span>
          <span>Collegamento</span>
          <span className="text-right">Azioni</span>
        </div>
        {visible.map(({ c, account, label, issue, fallback }) => (
          <div key={c.id} className={`${calendarGrid} ${row}`}>
            <div className="min-w-0 break-words">
              <span className="font-medium">{c.name}</span>
              <p className="text-xs text-muted-foreground">
                Responsabile · {nome(team, c.owner_id)}
              </p>
              {hours && canEdit?.(c.id) && (
                <button
                  type="button"
                  className="text-xs text-primary hover:underline"
                  onClick={() => hours(c.id)}
                >
                  Gestisci orari
                </button>
              )}
            </div>
            <ArrowRight
              aria-hidden
              className="size-4 text-muted-foreground/60 max-md:hidden"
            />
            <div className="flex min-w-0 items-center gap-3">
              {account
                ? (
                  <CalendarBrand
                    provider={account.provider}
                    className="size-5"
                  />
                )
                : (
                  <Unlink
                    aria-hidden
                    className="size-5 shrink-0 text-muted-foreground"
                  />
                )}
              <div className="min-w-0 break-words">
                <p
                  className={account ? "font-medium" : "text-muted-foreground"}
                >
                  {label}
                </p>
                {account && (
                  <p className="text-xs text-muted-foreground">
                    {PROVIDER_LABEL[account.provider]} ·{" "}
                    {nome(team, account.user_id)}
                  </p>
                )}
              </div>
            </div>
            <Status
              tone={issue
                ? (!c.is_active || issue === "Sola lettura"
                  ? "neutral"
                  : "amber")
                : fallback
                ? "blue"
                : "green"}
            >
              {issue ?? (fallback ? "Predefinito" : "Diretto")}
            </Status>
            {edit
              ? canEdit?.(c.id) && (
                <Button
                  size="sm"
                  variant="outline"
                  className="justify-self-end"
                  onClick={() => edit(c.id)}
                >
                  {!account && !c.external_connection_id
                    ? "Collega"
                    : "Modifica"}
                </Button>
              )
              : (
                <Button
                  size="sm"
                  variant="link"
                  className="justify-self-end"
                  onClick={() =>
                    nav("/azienda/impostazioni/calendari?tab=connections")}
                >
                  Apri collegamenti
                </Button>
              )}
          </div>
        ))}
        {!visible.length && (
          <p role="status" className="p-4 text-muted-foreground">
            {calendars.length
              ? "Nessun calendario corrisponde alla ricerca."
              : "Nessun calendario aziendale."}
          </p>
        )}
      </section>
      <CalendarCheck
        company={companyId}
        options={visible.filter((d) => d.c.is_active).map((
          { c, account, issue, label },
        ) => ({
          id: c.id,
          name: c.name,
          owner: nome(team, c.owner_id),
          route: c.calendar_type === "team"
            ? "Il responsabile viene assegnato alla prenotazione"
            : [
              label,
              account && PROVIDER_LABEL[account.provider],
              account && nome(team, account.user_id),
              issue,
            ].filter(Boolean).join(" · "),
        }))}
      />
      <Sheet
        open={!!selected}
        onOpenChange={(v) => {
          if (!v) open("");
        }}
      >
        <SheetContent className="overflow-y-auto sm:max-w-lg">
          {selected && (
            <>
              <SheetHeader>
                <SheetTitle className="flex items-center gap-2">
                  <CalendarBrand provider={selected.provider} />
                  {PROVIDER_LABEL[selected.provider]} ·{" "}
                  {nome(team, selected.user_id)}
                </SheetTitle>
                <SheetDescription>
                  {selected.account || "Account aziendale"}
                </SheetDescription>
              </SheetHeader>
              <History a={selected} />
              {selected.status !== "connected"
                ? (
                  <div className="mt-5">
                    Il titolare deve autorizzare nuovamente il collegamento dal
                    proprio profilo.
                    <Reconnect account={selected} />
                  </div>
                )
                : (
                  <Account
                    key={id}
                    a={selected}
                    team={team}
                    companyId={companyId}
                    close={() => open("")}
                  />
                )}
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
function Account(
  { a, team, companyId, close }: {
    a: TeamAccount;
    team: TeamOverview;
    companyId: string;
    close: () => void;
  },
) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const { user } = useAuth();
  const list = useCalendariDiCasella({
    provider: a.provider,
    connectionId: a.id,
    email: a.account ?? "",
    status: a.status,
  });
  const [cfg, set] = useState(() => configurazione(team, a));
  const change = (patch: Partial<typeof cfg>) =>
    set((old) => ({ ...old, ...patch }));
  const refresh = async () => {
    await Promise.all(
      [
        "team-calendars",
        "marketing-appointments", "gcal-busy-slots", "unified-calendar-busy-slots", "calendar-origins",
        "user-calendar-prefs",
        "google-calendar-settings",
        "google-calendar-connection",
        "caselle-calendario",
        "calendari-per-account",
        "google-calendars-list",
        "calendari-di-casella",
      ].map((key) => qc.invalidateQueries({ queryKey: [key] })),
    );
  };
  const action = useMutation({
    mutationFn: async (op: "save" | "sync" | "disconnect") => {
      const { error, data } = await supabase.functions.invoke(
        op === "sync" ? "google-calendar-sync" : "google-calendar-auth",
        {
          body: op === "save" ? { ...cfg, companyId, action: "team-save" } : {
            companyId,
            userId: a.user_id,
            action: op === "sync" ? "full-sync" : "disconnect",
          },
        },
      );
      if (error?.context?.status === 409 && op === "save") {
        await refresh();
        throw new Error(
          "Preferenze modificate altrove. Chiudi e riapri per verificare i nuovi valori.",
        );
      }
      if (
        error || data?.error || data?.skipped || (op === "save" && !data?.saved)
      ) throw new Error("Operazione non confermata");
    },
    onSuccess: async (_, op) => {
      await refresh();
      close();
      toast.success(
        op === "save"
          ? "Preferenze salvate"
          : op === "sync"
          ? "Sincronizzazione completata"
          : "Account scollegato",
      );
    },
  });
  const items = list.data ?? [];
  const canonical = (id: string) =>
    id === "primary" ? items.find((i) => i.principale)?.id ?? id : id;
  const primary = canonical(cfg.primary);
  const linked = team.calendars.filter((c) =>
    c.external_connection_id === a.id
  );
  const fixed = new Set(
    [
      ...linked.map((c) => c.external_calendar_id),
      ...team.teams.filter((t) => t.google_connection_id === a.id).map((t) =>
        t.google_calendar_id
      ),
    ].filter(Boolean).map((id) => canonical(id!)),
  );
  const conflicts = new Set(cfg.conflicts.map(canonical));
  const missing = cfg.conflicts.filter((id) =>
    !items.some((i) => i.id === canonical(id))
  );
  const inbound = cfg.direction !== "to_google";
  const valid =
    items.some((i) =>
      i.id === primary && (i.scrivibile || cfg.direction === "from_google") &&
      i.leggibile
    ) && !missing.length && (!cfg.enabled || !inbound || team.flags.inbound) &&
    (!cfg.importAll ||
      team.flags.importAll && inbound && cfg.privacy === "full");
  return (
    <div className="space-y-5 py-5 text-sm">
      <div className="space-y-2 rounded-lg border p-3">
        {warning(a, configurazione(team, a).enabled) && (
          <p role="status" className="text-amber-700">
            {warning(a, configurazione(team, a).enabled)}
          </p>
        )}
        <Button
          type="button"
          variant="outline"
          disabled={list.isFetching}
          onClick={() => list.refetch()}
        >
          {list.isFetching
            ? "Verifica…"
            : a.provider === "outlook"
            ? "Rileggi cache Outlook"
            : "Verifica collegamento"}
        </Button>
        {list.isSuccess && !list.isFetching && (
          <p className="text-xs text-muted-foreground">
            {a.provider === "outlook"
              ? "Elenco locale, accesso Microsoft non verificato"
              : "Elenco del servizio letto"} · {list.dataUpdatedAt
              ? new Date(list.dataUpdatedAt).toLocaleTimeString("it-IT")
              : ""}
          </p>
        )}
        {a.provider === "google" && list.isSuccess && !valid && (
          <p role="alert">
            Controlla il calendario principale, i permessi e la direzione prima
            di salvare.
          </p>
        )}
        {a.provider === "google" && list.isSuccess && [...fixed].some((id) =>
          !items.some((i) =>
            i.id === id && i.leggibile &&
            (cfg.direction === "from_google" || i.scrivibile)
          )
        ) && (
          <p role="alert">
            Un calendario associato è assente o ha permessi insufficienti.
            Verifica le destinazioni.
          </p>
        )}
      </div>
      {list.isError
        ? (
          <p role="alert">
            Accesso non verificato.{" "}
            <Button
              variant="outline"
              onClick={() => list.refetch()}
            >
              Riprova
            </Button>
          </p>
        )
        : list.isPending
        ? <p>Caricamento…</p>
        : (
          <p className="text-muted-foreground">
            {items.length} calendari disponibili · {linked.length}{" "}
            associazioni aziendali
          </p>
        )}
      {a.provider !== "google"
        ? (
          <>
            {items.map((i) => <p key={i.id}>{i.nome}</p>)}
            <p>
              Le associazioni si modificano dalla riga del calendario aziendale.
            </p>
          </>
        )
        : (
          <>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={cfg.enabled}
                onChange={(e) => change({ enabled: e.target.checked })}
              />Sincronizza appuntamenti
            </label>
            <label className="block font-medium">
              Direzione<UniformSelect
                className={selectStyle}
                value={cfg.direction}
                onChange={(e) => {
                  const direction = e.target.value as DirezioneSync;
                  change({
                    direction,
                    importAll: direction === "to_google"
                      ? false
                      : cfg.importAll,
                  });
                }}
              >
                {DIREZIONI_SYNC.map((d) => (
                  <option
                    key={d.value}
                    value={d.value}
                    disabled={!team.flags.inbound && d.value !== "to_google"}
                  >
                    {d.label}
                  </option>
                ))}
              </UniformSelect>
            </label>
            {!team.flags.inbound && (
              <p>Importazione disabilitata a livello di piattaforma.</p>
            )}
            <label className="block font-medium">
              Calendario predefinito<UniformSelect
                className={selectStyle}
                value={primary}
                onChange={(e) =>
                  change({
                    primary: e.target.value,
                    conflicts: cfg.conflicts.filter((id) =>
                      canonical(id) !== e.target.value
                    ),
                  })}
              >
                <option value="">Scegli un calendario</option>
                {items.map((i) => (
                  <option
                    key={i.id}
                    value={i.id}
                    disabled={!i.leggibile ||
                      !i.scrivibile && cfg.direction !== "from_google"}
                  >
                    {i.nome}
                    {!i.scrivibile ? " · Sola lettura" : ""}
                  </option>
                ))}
              </UniformSelect>
            </label>
            <fieldset className="space-y-2">
              <legend className="font-medium">
                Calendari che bloccano gli orari
              </legend>
              <p className="text-xs text-muted-foreground">
                Il predefinito e i calendari associati a sedi o squadre sono
                inclusi automaticamente. Le associazioni specifiche prevalgono
                sul predefinito.
              </p>
              {items.map((i) => {
                const locked = primary === i.id || fixed.has(i.id);
                return (
                  <label key={i.id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      disabled={locked || !i.leggibile}
                      checked={locked || conflicts.has(i.id)}
                      onChange={(e) =>
                        change({
                          conflicts: e.target.checked
                            ? [...cfg.conflicts, i.id]
                            : cfg.conflicts.filter((id) =>
                              canonical(id) !== i.id
                            ),
                        })}
                    />
                    {i.nome}
                    {locked && <small>Incluso</small>}
                  </label>
                );
              })}
              {!!missing.length && list.isSuccess && (
                <Button
                  variant="outline"
                  onClick={() =>
                    change({
                      conflicts: cfg.conflicts.filter((id) =>
                        !missing.includes(id)
                      ),
                    })}
                >
                  Rimuovi {missing.length} calendari non disponibili
                </Button>
              )}
            </fieldset>
            <label className="block font-medium">
              Cosa vedono i colleghi nelle fasce occupate<UniformSelect
                className={selectStyle}
                value={cfg.privacy}
                onChange={(e) =>
                  change({
                    privacy: e.target.value,
                    importAll: e.target.value === "busy_only"
                      ? false
                      : cfg.importAll,
                  })}
              >
                <option value="busy_only">Solo occupato, senza titolo</option>
                <option value="full">Orario e titolo</option>
              </UniformSelect>
            </label>
            {inbound && (
              <label className="flex gap-2">
                <input
                  type="checkbox"
                  checked={cfg.importAll}
                  disabled={!cfg.importAll &&
                    (!team.flags.importAll || cfg.privacy === "busy_only")}
                  onChange={(e) => change({ importAll: e.target.checked })}
                />Importa tutti gli eventi come appuntamenti, anche quelli
                personali
              </label>
            )}
            <p className="text-xs text-muted-foreground">
              {cfg.privacy === "busy_only"
                ? "Gli eventi Google sono mostrati solo come occupati. Anche gli appuntamenti importati vengono nascosti finché la protezione è attiva. Quelli creati nel gestionale restano visibili."
                : inbound && !cfg.importAll && "Vengono importati solo i nuovi eventi con prefisso [CRM]. "}
              Le modifiche non spostano gli eventi già creati.
            </p>
            {action.isError && (
              <p role="alert">
                {action.error.message.startsWith("Preferenze modificate")
                  ? action.error.message
                  : "Operazione non confermata. Verifica i permessi e ricarica prima di riprovare."}
              </p>
            )}
            <div className="flex flex-wrap gap-2 border-t pt-4">
              <Button
                disabled={!valid || action.isPending || !list.isSuccess}
                onClick={() => action.mutate("save")}
              >
                Salva preferenze
              </Button>
              <Button
                variant="outline"
                disabled={action.isPending || !cfg.enabled ||
                  JSON.stringify(cfg) !==
                    JSON.stringify(configurazione(team, a))}
                onClick={() => {
                  if (
                    window.confirm(
                      "Avviare la sincronizzazione completa? Può aggiornare appuntamenti e rimuovere duplicati. Per il solo controllo usa Verifica collegamento.",
                    )
                  ) action.mutate("sync");
                }}
              >
                Sincronizza ora
              </Button>
              <Button
                variant="ghost"
                disabled={action.isPending}
                onClick={() => {
                  if (
                    window.confirm(
                      "Scollegare Google? Si interromperà la sincronizzazione anche per i calendari associati: " +
                        linked.map((c) => c.name).join(", "),
                    )
                  ) action.mutate("disconnect");
                }}
              >
                Scollega
              </Button>
            </div>
          </>
        )}
      {user?.id === a.user_id && (
        <Button
          variant="link"
          onClick={() => nav("/azienda/impostazioni/mio-profilo?tab=calendari")}
        >
          Apri il mio profilo
        </Button>
      )}
    </div>
  );
}

function Reconnect({ account }: { account: TeamAccount }) {
  const { user } = useAuth();
  const nav = useNavigate();
  return user?.id === account.user_id
    ? (
      <Button
        onClick={() => nav("/azienda/impostazioni/mio-profilo?tab=calendari")}
      >
        Apri il mio profilo
      </Button>
    )
    : null;
}
