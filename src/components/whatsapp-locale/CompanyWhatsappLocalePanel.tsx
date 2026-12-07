import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { toast } from "sonner";
import { HardHat, Headset, Megaphone, Plus } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  companyWaInvoke,
  type CompanyWaSession,
  type ScopoNumeroLocale,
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
// Scopo del numero (07/12/2026): come i gruppi della pagina WhatsApp Meta.
const SCOPI_NUMERO: Record<
  ScopoNumeroLocale,
  { titolo: string; spiegazione: string; icona: typeof Megaphone }
> = {
  marketing: {
    titolo: "Commerciale / Marketing",
    spiegazione: "Contatti, campagne, richiami e risposte dell'ufficio commerciale.",
    icona: Megaphone,
  },
  operativo: {
    titolo: "Operativo / Cantieri",
    spiegazione:
      "Operai, magazzino e ufficio mandano foto, bolle, vocali e domande a Silvio, che risponde e registra nel gestionale.",
    icona: HardHat,
  },
  assistenza: {
    titolo: "Assistenza",
    spiegazione: "Richieste di assistenza dei clienti dopo i lavori.",
    icona: Headset,
  },
};
const ORDINE_SCOPI: ScopoNumeroLocale[] = ["marketing", "operativo", "assistenza"];

function NumeroLocale({
  companyId,
  session,
  canManage,
  pairing,
  setPairingId,
  onChanged,
}: {
  companyId: string;
  session: CompanyWaSession;
  canManage: boolean;
  pairing: boolean;
  /** setter stabile del genitore: non fa ripartire il giro del QR a ogni render. */
  setPairingId: (id: string | null) => void;
  onChanged: () => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false),
    [qr, setQr] = useState(""),
    [phone, setPhone] = useState("");
  const requestId = useRef<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!pairing || !canManage) return;
    let cancelled = false, running = false;
    const poll = async () => {
      if (running) return;
      running = true;
      try {
        const s = await companyWaInvoke<{ state: string }>("refresh", companyId, {
          session_id: session.id,
        });
        if (cancelled) return;
        await onChanged();
        if (cancelled) return;
        if (s.state === "connected") {
          setPairingId(null);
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
  }, [pairing, session.id, canManage, companyId, onChanged, setPairingId]);
  const act = async (action: string, params: Record<string, unknown> = {}) => {
    setBusy(true);
    try {
      await companyWaInvoke(action, companyId, { session_id: session.id, ...params });
      if (!mounted.current) return;
      if (action === "connect") setPairingId(session.id);
      if (action === "disconnect") {
        setPairingId(null);
        setQr("");
      }
      if (action === "send_text") {
        requestId.current = null;
        toast.success("Messaggio di prova inviato");
      }
      await onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  };
  const scopo = SCOPI_NUMERO[session.purpose ?? "marketing"];
  const Icona = scopo.icona;
  return (
    <div className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Icona className="h-4 w-4 text-muted-foreground" aria-hidden />
        <span className="font-semibold">
          {session.phone ? `+${session.phone}` : "Numero da collegare"}
        </span>
        <Badge variant={session.state === "connected" ? "default" : "secondary"}>
          {labels[session.state] ?? "Stato da verificare"}
        </Badge>
        <Badge variant="outline">{scopo.titolo}</Badge>
      </div>
      <p className="text-sm text-muted-foreground">{scopo.spiegazione}</p>
      {session.profile_name && <p className="text-sm">Profilo: {session.profile_name}</p>}
      {session.last_connected_at && (
        <p className="text-sm">
          Ultimo collegamento: {new Date(session.last_connected_at).toLocaleString("it-IT")}
        </p>
      )}
      {session.last_error && <p className="text-sm text-destructive">{session.last_error}</p>}
      {canManage && (
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => void act("connect")}>
            Ricollega / rigenera QR
          </Button>
          <Button variant="outline" disabled={busy} onClick={() => void act("refresh")}>
            Verifica stato
          </Button>
          <Button
            variant="destructive"
            disabled={busy}
            onClick={() => {
              if (window.confirm("Scollegare questo numero? Lo storico dei messaggi sarà conservato.")) {
                void act("disconnect");
              }
            }}
          >
            Scollega
          </Button>
        </div>
      )}
      {pairing && canManage && (
        <div className="space-y-2">
          <ol className="list-decimal pl-5 text-sm">
            <li>Apri WhatsApp sul telefono del numero da collegare.</li>
            <li>Apri Dispositivi collegati e seleziona Collega un dispositivo.</li>
            <li>Scansiona il QR Code.</li>
          </ol>
          {qr
            ? <img src={qr} width={256} height={256} alt="QR Code per collegare il numero WhatsApp" />
            : <p role="status">Attendo il QR dal servizio. Si aggiorna automaticamente.</p>}
        </div>
      )}
      {canManage && session.state === "connected" && (
        <div className="space-y-2">
          <Label htmlFor={`wa-test-${session.id}`}>
            Invia una prova a un numero, con prefisso internazionale
          </Label>
          <div className="flex gap-2">
            <Input
              id={`wa-test-${session.id}`}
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
    </div>
  );
}

export default function CompanyWhatsappLocalePanel(
  { companyId, canManage }: { companyId: string; canManage: boolean },
) {
  const status = useCompanyWhatsappLocale(companyId);
  const sessions = status.data?.sessions ?? [];
  const massimo = status.data?.max_sessions ?? 1;
  const [pairingId, setPairingId] = useState<string | null>(null);
  const [nuovoScopo, setNuovoScopo] = useState<ScopoNumeroLocale>("operativo");
  const [busy, setBusy] = useState(false);
  const refetch = status.refetch;
  const haOperativo = sessions.some((s) => s.purpose === "operativo");

  const collegaNuovo = async () => {
    setBusy(true);
    try {
      const r = await companyWaInvoke<{ session_id?: string }>("connect", companyId, {
        purpose: nuovoScopo,
      });
      if (r.session_id) setPairingId(r.session_id);
      await refetch();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const setProvider = async (provider: string) => {
    setBusy(true);
    try {
      await companyWaInvoke("set_provider", companyId, { provider });
      await refetch();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (status.isLoading || !status.data?.enabled) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>I tuoi numeri WhatsApp Locale</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        <p className="text-sm text-muted-foreground">
          Ogni numero si collega col QR dal telefono, senza Meta, e ha uno scopo. Puoi collegare
          fino a {massimo} {massimo === 1 ? "numero" : "numeri"}.
        </p>
        {ORDINE_SCOPI.map((scopo) => {
          const delGruppo = sessions.filter((s) => (s.purpose ?? "marketing") === scopo);
          if (!delGruppo.length) return null;
          return (
            <section key={scopo} className="space-y-2">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                {SCOPI_NUMERO[scopo].titolo}
              </h3>
              {delGruppo.map((s) => (
                <NumeroLocale
                  key={s.id}
                  companyId={companyId}
                  session={s}
                  canManage={canManage}
                  pairing={pairingId === s.id}
                  setPairingId={setPairingId}
                  onChanged={refetch}
                />
              ))}
            </section>
          );
        })}
        {!sessions.length && <p role="status">Nessun numero collegato.</p>}
        {canManage && sessions.length < massimo && (
          <div className="space-y-2 rounded-lg border border-dashed p-4">
            <Label htmlFor={`wa-nuovo-scopo-${companyId}`}>Collega un nuovo numero: a cosa serve?</Label>
            <div className="flex flex-wrap gap-2">
              <select
                id={`wa-nuovo-scopo-${companyId}`}
                className="rounded border bg-background p-2 text-sm"
                value={nuovoScopo}
                disabled={busy}
                onChange={(e) => setNuovoScopo(e.target.value as ScopoNumeroLocale)}
              >
                {ORDINE_SCOPI.map((scopo) => (
                  <option key={scopo} value={scopo} disabled={scopo === "operativo" && haOperativo}>
                    {SCOPI_NUMERO[scopo].titolo}
                    {scopo === "operativo" && haOperativo ? " (già collegato)" : ""}
                  </option>
                ))}
              </select>
              <Button
                disabled={busy || (nuovoScopo === "operativo" && haOperativo)}
                onClick={() => void collegaNuovo()}
              >
                <Plus className="mr-1 h-4 w-4" aria-hidden />
                Collega nuovo numero
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">{SCOPI_NUMERO[nuovoScopo].spiegazione}</p>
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
              onChange={(e) => void setProvider(e.target.value)}
            >
              <option value="meta">WhatsApp Business API (Meta)</option>
              <option value="openwa">WhatsApp Locale</option>
            </select>
            <p className="text-xs text-muted-foreground">
              Puoi scegliere il canale nella scheda contatto. Se il provider scelto non funziona,
              il sistema blocca l’invio senza cambiare numero.
            </p>
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          Gli invii manuali usano il numero scelto. Gli invii automatici autorizzati rispettano
          consenso, finestre e limiti dell’azienda con sessione esplicita, senza passare a un
          altro provider.
        </p>
      </CardContent>
    </Card>
  );
}
