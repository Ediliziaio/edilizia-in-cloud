import { CompanyWhatsappSuppressionAdmin } from "./CompanyWhatsappSuppressionAdmin";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { companyWaInvoke, type CompanyWaSession } from "@/hooks/useCompanyWhatsappLocale";
import { AvvisoScheda } from "@/components/admin/company/AvvisoScheda";
import { Riquadro } from "@/components/admin/company/Riquadro";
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
    return <AvvisoScheda tono="errore">Stato WhatsApp QR Code non disponibile.</AvvisoScheda>;
  }
  if (!q.data) return null;
  const access = q.data.access ??
    { enabled: false, suspended: false, max_sessions: 1 };
  return (
    <Riquadro titolo="WhatsApp QR Code aziendale">
      <div className="space-y-3 p-3 text-sm">
        <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={access.enabled}
            disabled={busy}
            onChange={(e) =>
              void update({ ...access, enabled: e.target.checked })}
          />Abilita WhatsApp QR Code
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
        </div>
        <div className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-4 [&_input]:mt-1">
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
        <p className="text-xs text-muted-foreground">
          Disabilitato di default. Lo storico resta disponibile agli utenti
          autorizzati anche dopo la disattivazione. Conservazione 0 significa
          nessuna cancellazione automatica; con un periodo impostato il servizio
          elimina definitivamente contenuti e allegati scaduti, secondo la
          policy aziendale.
        </p>
        {q.data.sessions.map((s) => (
          <div
            key={s.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2"
          >
            <div>
              <p className="font-medium">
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
              variant="outline"
              size="sm"
              className="h-8 text-xs text-destructive hover:text-destructive"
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
      </div>
    </Riquadro>
  );
}
