import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { RefreshCw, Settings2 } from "lucide-react";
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
      refresh={() => query.refetch()}
    />
  );
}
function Overview(
  { team, companyId, refresh, userId, edit, canEdit }: Props & {
    team: TeamOverview;
    companyId: string;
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
  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="mr-auto">
          {accounts.length} account · {calendars.length} calendari aziendali
        </strong>
        <Input
          className="max-w-xs"
          type="search"
          aria-label="Cerca persona, account o calendario"
          placeholder="Persona, account o calendario"
          value={filter}
          onChange={(e) => search(e.target.value)}
        />
        <Button size="sm" variant="outline" onClick={refresh}>
          <RefreshCw className="mr-2 size-4" />Aggiorna
        </Button>
      </div>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full whitespace-nowrap text-left text-sm [&_td]:p-3 [&_th]:p-3">
          <thead className="bg-muted/50 text-xs text-muted-foreground">
            <tr>
              {[
                "Persona e account",
                "Servizio",
                "Stato",
                "Sincronizzazione",
                "Ultimo aggiornamento",
                "Azioni",
              ].map((h) => <th key={h}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {accounts.filter((a) =>
              matches(
                a.account,
                nome(team, a.user_id),
                a.provider,
                ...calendars.filter((c) => c.external_connection_id === a.id)
                  .map((c) => c.name),
              )
            ).map((a) => {
              const cfg = configurazione(team, a);
              return (
                <tr key={a.id} className="border-t">
                  <td>
                    <strong>{nome(team, a.user_id)}</strong>
                    <div className="text-xs text-muted-foreground">
                      {a.account}
                    </div>
                  </td>
                  <td>{PROVIDER_LABEL[a.provider]}</td>
                  <td>
                    {a.status === "connected"
                      ? <span className="text-emerald-700">Collegato</span>
                      : a.status === "disconnected"
                      ? "Scollegato"
                      : "Da ricollegare"}
                  </td>
                  <td>
                    {a.status !== "connected"
                      ? "—"
                      : a.provider === "google"
                      ? (!cfg.enabled
                        ? "In pausa"
                        : !cfg.primary
                        ? "Da configurare"
                        : etichettaDirezione(cfg.direction))
                      : a.provider === "outlook"
                      ? "Sola lettura"
                      : "CalDAV"}
                  </td>
                  <td>
                    {a.last_sync_at
                      ? new Date(a.last_sync_at).toLocaleString("it-IT", {
                        dateStyle: "short",
                        timeStyle: "short",
                      })
                      : "Mai"}
                  </td>
                  <td>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => open(a.id)}
                    >
                      <Settings2 className="size-4 mr-2" />
                      {a.provider === "google" ? "Gestisci" : "Dettagli"}
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!accounts.length && (
          <p className="p-4">Nessun account esterno collegato.</p>
        )}
      </div>
      <div className="divide-y rounded-lg border">
        <h3 className="px-3 py-2 font-semibold">
          Destinazioni degli appuntamenti
        </h3>
        {calendars.map((c) => {
          const a = team.accounts.find((x) =>
            x.id === c.external_connection_id
          );
          const personal = team.accounts.find((x) =>
            x.provider === "google" && x.user_id === c.owner_id &&
            x.status === "connected"
          );
          if (
            !matches(
              c.name,
              nome(team, c.owner_id),
              a?.account ?? null,
              c.external_calendar_name,
              a ? nome(team, a.user_id) : null,
            )
          ) return null;
          return (
            <div key={c.id} className="flex flex-wrap items-center gap-3 p-3">
              <div className="flex-1 min-w-44">
                <strong>{c.name}</strong>
                {!c.is_active && " · Disabilitato"}
                <p className="text-xs text-muted-foreground">
                  Responsabile · {nome(team, c.owner_id)}
                </p>
              </div>
              <div className="flex-1 min-w-48">
                {a
                  ? (
                    <>
                      {c.external_calendar_name || "Destinazione da verificare"}
                      <p className="text-xs text-muted-foreground">
                        {PROVIDER_LABEL[a.provider]} · {nome(team, a.user_id)}
                        {a.provider === "outlook" ? " · Sola lettura" : ""}
                      </p>
                    </>
                  )
                  : c.external_connection_id
                  ? "Account non disponibile"
                  : personal && configurazione(team, personal).primary
                  ? "Predefinito del responsabile (Google)"
                  : "Senza destinazione esplicita"}
              </div>
              {edit
                ? canEdit?.(c.id) && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => edit(c.id)}
                  >
                    Modifica
                  </Button>
                )
                : (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      nav("/azienda/impostazioni/calendari?tab=connections")}
                  >
                    Apri collegamenti
                  </Button>
                )}
            </div>
          );
        })}
      </div>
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
                <SheetTitle>
                  {PROVIDER_LABEL[selected.provider]} ·{" "}
                  {nome(team, selected.user_id)}
                </SheetTitle>
                <SheetDescription>
                  {selected.account || "Account aziendale"}
                </SheetDescription>
              </SheetHeader>
              {selected.status !== "connected"
                ? (
                  <p className="mt-5">
                    Il titolare deve autorizzare nuovamente il collegamento dal
                    proprio profilo.
                  </p>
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
        throw new Error("Preferenze modificate altrove. Chiudi e riapri per verificare i nuovi valori.");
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
      {list.isError
        ? (
          <p role="alert">
            Accesso non verificato.{" "}
            <Button variant="outline" onClick={() => list.refetch()}>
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
              Direzione<select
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
              </select>
            </label>
            {!team.flags.inbound && (
              <p>Importazione disabilitata a livello di piattaforma.</p>
            )}
            <label className="block font-medium">
              Calendario predefinito<select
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
              </select>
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
              Cosa vedono i colleghi nelle fasce occupate<select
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
              </select>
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
              {inbound && !cfg.importAll &&
                "Per i nuovi appuntamenti vengono importati solo gli eventi con prefisso [CRM]. "}L’oscuramento
              riguarda le fasce occupate. Gli appuntamenti CRM restano visibili.
              Le modifiche non spostano gli eventi già creati.
            </p>
            {action.isError && (
              <p role="alert">
                {action.error.message.startsWith("Preferenze modificate") ? action.error.message : "Operazione non confermata. Verifica i permessi e ricarica prima di riprovare."}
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
                onClick={() => action.mutate("sync")}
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
