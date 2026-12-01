import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  companyWaInvoke,
  useCompanyWhatsappLocale,
} from "@/hooks/useCompanyWhatsappLocale";
const labels: Record<string, string> = {
  creating: "Preparazione del collegamento",
  connecting: "In attesa di scansione",
  connected: "Connesso",
  disconnected: "Disconnesso: ricollega il telefono",
  banned: "Account bloccato dal provider",
  error: "Collegamento da verificare",
  revoked: "Sessione revocata",
};
export default function CompanyWhatsappLocalePanel(
  { companyId, canManage }: { companyId: string; canManage: boolean },
) {
  const status = useCompanyWhatsappLocale(companyId);
  const session = status.data?.sessions[0];
  const [busy, setBusy] = useState(false),
    [pairing, setPairing] = useState(false),
    [qr, setQr] = useState(""),
    [phone, setPhone] = useState("");
  const requestId = useRef<string | null>(null);
  // Parent keys this component by company: pairing state never crosses tenants.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const refetch = status.refetch;
  useEffect(() => {
    if (!pairing || !session?.id || !canManage || !status.data?.enabled) return;
    let cancelled = false, running = false;
    const poll = async () => {
      if (running) return;
      running = true;
      try {
        const s = await companyWaInvoke<{ state: string }>(
          "refresh",
          companyId,
          { session_id: session.id },
        );
        if (cancelled) return;
        await refetch();
        if (cancelled) return;
        if (s.state === "connected") {
          setPairing(false);
          setQr("");
          return;
        }
        const r = await companyWaInvoke<{ qr?: string }>("qr", companyId, {
          session_id: session.id,
        });
        if (r.qr && !cancelled) {
          // Only local QR encoding or a raster data URL; never fetch provider URLs.
          const src = /^data:image\/(png|jpeg|webp);base64,/i.test(r.qr)
            ? r.qr
            : await QRCode.toDataURL(r.qr, { width: 256, margin: 2 });
          if (!cancelled) setQr(src);
        } else if (!cancelled) {
          // A QR that is no longer available must not remain scannable on screen.
          setQr("");
        }
      } catch {
        if (!cancelled) setQr("");
      } finally {
        running = false;
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [
    pairing,
    session?.id,
    canManage,
    companyId,
    status.data?.enabled,
    refetch,
  ]);
  const act = async (action: string, params: Record<string, unknown> = {}) => {
    setBusy(true);
    try {
      await companyWaInvoke(action, companyId, {
        session_id: session?.id,
        ...params,
      });
      if (!mounted.current) return;
      if (action === "connect") setPairing(true);
      if (action === "disconnect") {
        setPairing(false);
        setQr("");
      }
      if (action === "send_text") {
        requestId.current = null;
        toast.success("Messaggio di prova inviato");
      }
      await refetch();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  };
  if (status.isLoading || !status.data?.enabled) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>WhatsApp Locale</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Collega l’account WhatsApp della tua azienda tramite QR Code. Il
          collegamento è distinto da WhatsApp Business API di Meta.
        </p>
        <p role="status">
          {session
            ? labels[session.state] ?? "Stato da verificare"
            : "Abilitato, nessun account collegato"}
        </p>
        {session?.phone && <p>Numero: +{session.phone}</p>}
        {session?.profile_name && <p>Profilo: {session.profile_name}</p>}
        {session?.last_connected_at && (
          <p className="text-sm">
            Ultimo collegamento:{" "}
            {new Date(session.last_connected_at).toLocaleString("it-IT")}
          </p>
        )}
        {session?.last_error && (
          <p className="text-sm text-destructive">{session.last_error}</p>
        )}
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => void act("connect")}>
              {session ? "Ricollega / rigenera QR" : "Collega WhatsApp"}
            </Button>
            {session && (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => void act("refresh")}
              >
                Verifica stato
              </Button>
            )}
            {session && (
              <Button
                variant="destructive"
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm(
                      "Scollegare WhatsApp? Lo storico dei messaggi sarà conservato.",
                    )
                  ) void act("disconnect");
                }}
              >
                Scollega WhatsApp
              </Button>
            )}
          </div>
        )}
        {pairing && canManage && (
          <div className="space-y-2">
            <ol className="list-decimal pl-5 text-sm">
              <li>Apri WhatsApp sullo smartphone.</li>
              <li>
                Apri Dispositivi collegati e seleziona Collega un dispositivo.
              </li>
              <li>Scansiona il QR Code.</li>
            </ol>
            {qr
              ? (
                <img
                  src={qr}
                  width={256}
                  height={256}
                  alt="QR Code per collegare WhatsApp dell’azienda"
                />
              )
              : (
                <p role="status">
                  Attendo il QR dal servizio. Si aggiorna automaticamente.
                </p>
              )}
            <p className="text-xs text-muted-foreground">
              Il QR viene aggiornato automaticamente. Il collegamento viene
              confermato dal servizio.
            </p>
          </div>
        )}
        {canManage && session?.state === "connected" && (
          <div className="space-y-2">
            <Label htmlFor={`wa-test-${companyId}`}>
              Invia una prova al tuo numero, con prefisso internazionale
            </Label>
            <div className="flex gap-2">
              <Input
                id={`wa-test-${companyId}`}
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  requestId.current = null;
                }}
                placeholder="+39…"
              />
              <Button
                disabled={busy || !phone.trim()}
                onClick={() => {
                  requestId.current ??= crypto.randomUUID();
                  void act("send_text", {
                    to: phone,
                    text: "Messaggio di prova da Edilizia in Cloud",
                    request_id: requestId.current,
                  });
                }}
              >
                Invia prova
              </Button>
            </div>
          </div>
        )}
        {canManage && (
          <div className="space-y-2">
            <Label htmlFor={`wa-provider-${companyId}`}>
              Provider preferito nei nuovi messaggi del CRM
            </Label>
            <select
              id={`wa-provider-${companyId}`}
              className="w-full rounded border bg-background p-2"
              value={status.data.preferred_provider ?? "meta"}
              disabled={busy}
              onChange={(e) =>
                void act("set_provider", { provider: e.target.value })}
            >
              <option value="meta">WhatsApp Business API (Meta)</option>
              <option value="openwa">WhatsApp Locale</option>
            </select>
            <p className="text-xs text-muted-foreground">
              Puoi scegliere il canale nella scheda contatto. Se il provider
              scelto non funziona, il sistema blocca l’invio senza cambiare
              numero.
            </p>
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          Gli invii manuali usano il numero scelto. Gli invii automatici autorizzati
          rispettano consenso, finestre e limiti dell’azienda con sessione esplicita,
          senza passare a un altro provider.
        </p>
      </CardContent>
    </Card>
  );
}
