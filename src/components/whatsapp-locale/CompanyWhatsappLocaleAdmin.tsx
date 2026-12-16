import { UniformSelect } from "@/components/ui/uniform-select";
import { CompanyWhatsappSuppressionAdmin } from "./CompanyWhatsappSuppressionAdmin";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  companyWaInvoke,
  type CompanyWaSession,
} from "@/hooks/useCompanyWhatsappLocale";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
type Access = {
  enabled: boolean;
  suspended: boolean;
  max_sessions: number;
  daily_limit?: number;
  min_gap_seconds?: number;
  retention_days?: number | null;
};
type Audit = { id: string; action: string; created_at: string };
export default function CompanyWhatsappLocaleAdmin(
  { companyId }: { companyId: string },
) {
  const q = useQuery({
    queryKey: ["admin-company-openwa", companyId],
    queryFn: () =>
      companyWaInvoke<
        { access: Access | null; sessions: CompanyWaSession[]; audits: Audit[] }
      >("admin_get", companyId),
    retry: false,
  });
  const [busy, setBusy] = useState(false);
  const update = async (
    params: Record<string, unknown>,
    action = "admin_access",
  ) => {
    setBusy(true);
    try {
      const r = await companyWaInvoke(action, companyId, params);
      if (r.stop_pending) {
        toast.warning("Accesso bloccato. Arresto remoto da verificare.");
      }
      await q.refetch();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (q.isError) {
    return <p role="alert">Stato WhatsApp Locale non disponibile.</p>;
  }
  if (!q.data) return null;
  const access = q.data.access ??
    { enabled: false, suspended: false, max_sessions: 1 };
  return (
    <Card className="mt-4">
      <CardHeader>
        <CardTitle>WhatsApp Locale aziendale</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <Label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={access.enabled}
            disabled={busy}
            onChange={(e) =>
              void update({ ...access, enabled: e.target.checked })}
          />Abilita WhatsApp Locale
        </Label>
        <Label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={access.suspended}
            disabled={busy || !access.enabled}
            onChange={(e) =>
              void update({ ...access, suspended: e.target.checked })}
          />Sospensione temporanea
        </Label>
        <div className="grid gap-3 sm:grid-cols-2">
          <Label>
            Massimo sessioni disponibili<Input
              key={`sessions-${access.max_sessions}`}
              aria-label="Massimo sessioni disponibili"
              type="number"
              min="1"
              max="10"
              defaultValue={access.max_sessions}
              disabled={busy}
              onBlur={(e) => {
                const n = Number(e.target.value);
                if (!Number.isInteger(n) || n < 1 || n > 10) {
                  toast.error("Il limite deve essere compreso fra 1 e 10.");
                  e.currentTarget.value = String(access.max_sessions);
                  return;
                }
                if (n !== access.max_sessions) {
                  void update({
                    ...access,
                    max_sessions: n,
                  });
                }
              }}
            />
          </Label>
          <Label>
            Conservazione messaggi e allegati (giorni)<Input
              key={`retention-${access.retention_days}`}
              aria-label="Conservazione messaggi e allegati"
              type="number"
              min="0"
              max="3650"
              defaultValue={access.retention_days ?? 0}
              disabled={busy}
              onBlur={(e) => {
                const n = Number(e.target.value);
                if (!Number.isInteger(n) || (n !== 0 && (n < 30 || n > 3650))) {
                  toast.error(
                    "Usa 0 per conservare lo storico oppure un valore da 30 a 3650 giorni.",
                  );
                  e.currentTarget.value = String(access.retention_days ?? 0);
                  return;
                }
                const retention = n || null;
                if (retention === (access.retention_days ?? null)) return;
                if (
                  window.confirm(
                    retention
                      ? `Eliminare automaticamente messaggi e allegati oltre ${retention} giorni? L’operazione sarà definitiva.`
                      : "Disattivare la cancellazione automatica dello storico?",
                  )
                ) void update({ ...access, retention_days: retention });
                else e.currentTarget.value = String(access.retention_days ?? 0);
              }}
            />
          </Label>

          <Label>
            Limite giornaliero di messaggi<Input
              key={`cap-${access.daily_limit}`}
              aria-label="Limite giornaliero di messaggi"
              type="number"
              min="0"
              max="500"
              defaultValue={access.daily_limit ?? 50}
              disabled={busy}
              onBlur={(e) => {
                const n = Number(e.target.value);
                if (n !== (access.daily_limit ?? 50)) {
                  void update({
                    ...access,
                    daily_limit: n,
                  });
                }
              }}
            />
          </Label>
          <Label>
            Pausa minima fra invii (secondi)<Input
              key={`gap-${access.min_gap_seconds}`}
              aria-label="Pausa minima fra invii"
              type="number"
              min="5"
              max="3600"
              defaultValue={access.min_gap_seconds ?? 5}
              disabled={busy}
              onBlur={(e) => {
                const n = Number(e.target.value);
                if (n !== (access.min_gap_seconds ?? 5)) {
                  void update({
                    ...access,
                    min_gap_seconds: n,
                  });
                }
              }}
            />
          </Label>
        </div>
        <p className="text-sm text-muted-foreground">
          Disabilitato di default. Lo storico resta disponibile agli utenti
          autorizzati anche dopo la disattivazione. Conservazione 0 significa
          nessuna cancellazione automatica; con un periodo impostato il servizio
          elimina definitivamente contenuti e allegati scaduti, secondo la
          policy aziendale.
        </p>
        {q.data.sessions.map((s) => (
          <div
            key={s.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded border p-3"
          >
            <div>
              <p>
                {s.phone ? `+${s.phone}` : "Numero da collegare"} · {s.state}
              </p>
              {s.last_connected_at && (
                <p className="text-xs">
                  Ultima connessione:{" "}
                  {new Date(s.last_connected_at).toLocaleString("it-IT")}
                </p>
              )}
              {s.last_error && (
                <p className="text-sm text-destructive">{s.last_error}</p>
              )}
            </div>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm("Revocare definitivamente questa sessione?")
                ) void update({ session_id: s.id }, "admin_revoke");
              }}
            >
              Revoca sessione
            </Button>
          </div>
        ))}
        <CompanyWhatsappSuppressionAdmin key={companyId} companyId={companyId} />
        <details>
          <summary>Storico attivazioni e operazioni</summary>
          {q.data.audits.map((a) => (
            <p key={a.id} className="text-xs">
              {new Date(a.created_at).toLocaleString("it-IT")} · {a.action}
            </p>
          ))}
        </details>
      </CardContent>
    </Card>
  );
}
type MonitorData = {
  capacity: { max_sessions: number };
  sessions:
    (CompanyWaSession & { company_id: string; company_name?: string })[];
  access: (Access & { company_id: string })[];
  companies?: { id: string; name: string }[];
  alerts?: {
    alert_key: string;
    company_id: string | null;
    kind: string;
    message: string;
    observed_at: string;
  }[];
  counters?: {
    processed?: number;
    failed?: number;
    queued?: number;
    unknown?: number;
  };
  service?: {
    available: boolean | null;
    checked_at?: string;
    vpn?: { state: "unknown" | "up" | "down"; checked_at?: string };
    resources?:
      | { ram_mb?: number; cpu_percent?: number; disk_free_mb?: number }
      | null;
  };
};
const stateLabels: Record<string, string> = {
  creating: "In preparazione",
  connecting: "In collegamento",
  connected: "Connessa",
  disconnected: "Disconnessa",
  error: "Errore",
  banned: "Account bloccato",
  revoked: "Revocata",
};
function metric(value: number | undefined, suffix = "") {
  return typeof value === "number" ? `${value}${suffix}` : "Non rilevato";
}
export function CompanyWhatsappLocaleMonitor() {
  const [cap, setCap] = useState<string | null>(null),
    [busy, setBusy] = useState(false);
  const [company, setCompany] = useState(""),
    [state, setState] = useState(""),
    [from, setFrom] = useState(""),
    [to, setTo] = useState("");
  const [search, setSearch] = useState("");
  const q = useQuery({
    queryKey: ["admin-company-openwa-monitor", company, state, from, to],
    queryFn: () =>
      companyWaInvoke<MonitorData>("admin_monitor", null, {
        ...(company ? { filter_company_id: company } : {}),
        ...(state ? { status: state } : {}),
        ...(from ? { from: new Date(`${from}T00:00:00`).toISOString() } : {}),
        ...(to ? { to: new Date(`${to}T23:59:59.999`).toISOString() } : {}),
      }),
    refetchInterval: 30000,
    refetchIntervalInBackground: false,
    retry: false,
  });
  if (q.isError) {
    return (
      <p role="alert">
        Monitoraggio aziendale non disponibile. Riprova senza modificare le
        sessioni.
      </p>
    );
  }
  const data = q.data;
  const names = new Map((data?.companies ?? []).map((c) => [c.id, c.name]));
  const sessions = (data?.sessions ?? []).filter((s) =>
    !search ||
    `${s.company_name ?? names.get(s.company_id) ?? s.company_id} ${
      s.phone ?? ""
    }`.toLocaleLowerCase().includes(search.toLocaleLowerCase())
  );
  const service = data?.service;
  const gateway = service?.available === true
    ? "Disponibile"
    : service?.available === false
    ? "Non disponibile"
    : "Non rilevato";
  const vpn = service?.vpn?.state === "up"
    ? "Operativa"
    : service?.vpn?.state === "down"
    ? "Interrotta"
    : "Non rilevata";
  return (
    <Card>
      <CardHeader>
        <CardTitle>WhatsApp Locale · aziende</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {!!data?.alerts?.length && (
          <div
            role="alert"
            className="space-y-2 rounded border border-destructive/40 bg-destructive/5 p-3"
          >
            <p className="text-sm font-semibold">Avvisi operativi</p>
            {data.alerts.map((alert) => (
              <p key={alert.alert_key} className="text-sm">
                {alert.company_id
                  ? `${names.get(alert.company_id) ?? alert.company_id}: `
                  : ""}
                {alert.message}
                <span className="ml-2 text-xs text-muted-foreground">
                  {new Date(alert.observed_at).toLocaleString("it-IT")}
                </span>
              </p>
            ))}
          </div>
        )}

        <div
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
          aria-label="Stato del servizio"
        >
          <div className="rounded border p-3">
            <p className="text-xs text-muted-foreground">Gateway</p>
            <p role="status">{gateway}</p>
            {service?.checked_at && (
              <p className="text-xs">
                Verifica: {new Date(service.checked_at).toLocaleString("it-IT")}
              </p>
            )}
          </div>
          <div className="rounded border p-3">
            <p className="text-xs text-muted-foreground">VPN</p>
            <p>{vpn}</p>
            <p className="text-xs text-muted-foreground">
              {service?.vpn?.checked_at
                ? `Verifica: ${
                  new Date(service.vpn.checked_at).toLocaleString("it-IT")
                }`
                : "La disponibilità del gateway non certifica lo stato della VPN."}
            </p>
          </div>
          <div className="rounded border p-3">
            <p className="text-xs text-muted-foreground">Risorse server</p>
            <p className="text-sm">
              RAM: {metric(service?.resources?.ram_mb, " MB")}
            </p>
            <p className="text-sm">
              CPU: {metric(service?.resources?.cpu_percent, "%")}
            </p>
            <p className="text-sm">
              Disco libero: {metric(service?.resources?.disk_free_mb, " MB")}
            </p>
          </div>
          <div className="rounded border p-3">
            <p className="text-xs text-muted-foreground">
              Messaggi nel periodo
            </p>
            <p className="text-sm">
              Elaborati: {metric(data?.counters?.processed)}
            </p>
            <p className="text-sm">In coda: {metric(data?.counters?.queued)}</p>
            <p className="text-sm">Falliti: {metric(data?.counters?.failed)}</p>
            <p className="text-sm">
              Esito incerto: {metric(data?.counters?.unknown)}
            </p>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Label>
            Azienda<UniformSelect
              aria-label="Filtra azienda"
              className="mt-1 w-full rounded border bg-background p-2"
              value={company}
              onChange={(e) => setCompany(e.target.value)}
            >
              <option value="">Tutte le aziende</option>
              {(data?.companies ?? []).map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </UniformSelect>
          </Label>
          <Label>
            Stato<UniformSelect
              aria-label="Filtra stato"
              className="mt-1 w-full rounded border bg-background p-2"
              value={state}
              onChange={(e) => setState(e.target.value)}
            >
              <option value="">Tutti gli stati</option>
              {Object.entries(stateLabels).map(([v, label]) => (
                <option key={v} value={v}>{label}</option>
              ))}
            </UniformSelect>
          </Label>
          <Label>
            Dal<Input
              aria-label="Periodo dal"
              type="date"
              value={from}
              max={to || undefined}
              onChange={(e) => setFrom(e.target.value)}
            />
          </Label>
          <Label>
            Al<Input
              aria-label="Periodo al"
              type="date"
              value={to}
              min={from || undefined}
              onChange={(e) => setTo(e.target.value)}
            />
          </Label>
        </div>
        <Input
          aria-label="Cerca azienda o numero"
          placeholder="Cerca azienda o numero"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {q.isFetching && (
          <p className="text-sm text-muted-foreground" role="status">
            Aggiornamento del monitoraggio…
          </p>
        )}
        {data && (
          <p className="text-sm">
            {data.access.filter((a) => a.enabled && !a.suspended).length}{" "}
            aziende abilitate ·{" "}
            {data.sessions.filter((s) => s.state === "connected").length}{" "}
            sessioni connesse · {data.sessions.length} sessioni riservate
          </p>
        )}
        <Label htmlFor="company-openwa-capacity">
          Capacità dedicata alle aziende (0 blocca nuovi collegamenti)
        </Label>
        <div className="flex gap-2">
          <Input
            id="company-openwa-capacity"
            type="number"
            min="0"
            max="500"
            value={cap ?? data?.capacity.max_sessions ?? ""}
            onChange={(e) => setCap(e.target.value)}
          />
          <Button
            disabled={busy || cap === null || !data}
            onClick={async () => {
              const n = Number(cap);
              if (!Number.isInteger(n) || n < 0 || n > 500) {
                toast.error("Usa un valore da 0 a 500.");
                return;
              }
              setBusy(true);
              try {
                await companyWaInvoke("admin_capacity", null, {
                  max_sessions: n,
                });
                await q.refetch();
                setCap(null);
              } catch (e) {
                toast.error((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            Salva limite
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Il limite applicativo non misura la capacità del server. Le metriche
          assenti sono indicate come non rilevate; aumentare i collegamenti
          richiede un collaudo dell’infrastruttura.
        </p>
        <div className="space-y-2">
          {sessions.map((s) => (
            <div className="rounded border p-3 text-sm" key={s.id}>
              <p className="font-medium">
                {s.company_name ?? names.get(s.company_id) ?? s.company_id}
              </p>
              <p>
                {s.phone ? `+${s.phone}` : "Numero da collegare"} ·{" "}
                {stateLabels[s.state] ?? "Stato da verificare"}
              </p>
              {s.last_seen_at && (
                <p className="text-xs text-muted-foreground">
                  Ultima attività:{" "}
                  {new Date(s.last_seen_at).toLocaleString("it-IT")}
                </p>
              )}
              {s.last_error && (
                <p className="text-destructive">{s.last_error}</p>
              )}
            </div>
          ))}
        </div>
        {data && !sessions.length && (
          <p className="text-sm text-muted-foreground">
            Nessuna sessione per i filtri selezionati.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
