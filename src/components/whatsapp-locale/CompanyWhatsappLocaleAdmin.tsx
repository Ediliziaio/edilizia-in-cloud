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
          autorizzati anche dopo la disattivazione.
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
export function CompanyWhatsappLocaleMonitor() {
  const q = useQuery({
    queryKey: ["admin-company-openwa-monitor"],
    queryFn: () =>
      companyWaInvoke<
        {
          capacity: { max_sessions: number };
          sessions: (CompanyWaSession & { company_id: string })[];
          access: (Access & { company_id: string })[];
        }
      >("admin_monitor", null),
    refetchInterval: 30000,
    retry: false,
  });
  const [cap, setCap] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [filter, setFilter] = useState("");
  if (q.isError) {
    return <p role="alert">Monitoraggio aziendale non disponibile.</p>;
  }
  if (!q.data) return null;
  const sessions = q.data.sessions.filter((s) =>
    !filter || s.company_id.includes(filter) || s.state.includes(filter)
  );
  return (
    <Card>
      <CardHeader>
        <CardTitle>WhatsApp Locale · aziende</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p>
          {q.data.access.filter((a) => a.enabled && !a.suspended).length}{" "}
          aziende abilitate ·{" "}
          {q.data.sessions.filter((s) => s.state === "connected").length}{" "}
          sessioni connesse · {q.data.sessions.length} sessioni riservate
        </p>
        <Label htmlFor="company-openwa-capacity">
          Capacità dedicata alle aziende (0 blocca nuovi collegamenti)
        </Label>
        <div className="flex gap-2">
          <Input
            id="company-openwa-capacity"
            type="number"
            min="0"
            max="500"
            value={cap ?? q.data.capacity.max_sessions}
            onChange={(e) => setCap(e.target.value)}
          />
          <Button
            disabled={busy || cap === null}
            onClick={async () => {
              setBusy(true);
              try {
                await companyWaInvoke("admin_capacity", null, {
                  max_sessions: Number(cap),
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
          Limite applicativo, non una misura della capacità del server.
          Aumentalo solo dopo il collaudo sull’infrastruttura.
        </p>
        <Input
          aria-label="Filtra azienda o stato"
          placeholder="Filtra per identificativo azienda o stato"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        {sessions.map((s) => (
          <p className="text-sm" key={s.id}>
            {s.company_id} · {s.phone ?? "Da collegare"} · {s.state}
            {s.last_error ? ` · ${s.last_error}` : ""}
          </p>
        ))}
      </CardContent>
    </Card>
  );
}
