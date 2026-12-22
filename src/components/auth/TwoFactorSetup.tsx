import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EtichettaStato } from "@/components/settings/SchedaCollegamento";
import { Copy, KeyRound, Loader2, AlertTriangle, RefreshCw } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const TOTP_TIMEOUT_MS = 15_000;

/** Il server ha risposto e ha detto no (codice sbagliato), a differenza di rete assente o guasto. */
class CodiceRifiutato extends Error {}

async function callTotp(action: string, extra: Record<string, string> = {}) {
  const request = supabase.functions.invoke("manage-totp", {
    body: { action, ...extra },
  });
  const timeout = new Promise<never>((_, reject) => {
    window.setTimeout(() => {
      reject(new Error("timeout"));
    }, TOTP_TIMEOUT_MS);
  });
  const { data, error } = await Promise.race([request, timeout]);
  if (error) {
    if ((error as { context?: { status?: number } }).context?.status === 400) throw new CodiceRifiutato(error.message);
    throw new Error(error.message || "Errore TOTP");
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

type SetupStep = "idle" | "qr" | "verify" | "backup" | "done";

export function TwoFactorSetup() {
  const t = useT();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [step, setStep] = useState<SetupStep>("idle");
  // Il codice QR si disegna qui, nel browser: contiene la chiave dell'account e non deve uscire. Fino al
  // 22/12/2026 l'immagine la faceva un sito esterno (api.qrserver.com), che quindi riceveva la chiave.
  const [qr, setQr] = useState("");
  const [qrMancante, setQrMancante] = useState(false);
  const [secret, setSecret] = useState("");
  const [otpauthUri, setOtpauthUri] = useState("");
  const [verifyCode, setVerifyCode] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [disableCode, setDisableCode] = useState("");
  const [showDisableDialog, setShowDisableDialog] = useState(false);

  const {
    data: status,
    error: statusError,
    isFetching: statusFetching,
    isLoading: statusLoading,
    refetch: refetchStatus,
  } = useQuery({
    queryKey: ["totp-status"],
    queryFn: () => callTotp("status"),
    retry: 1,
  });

  useEffect(() => {
    if (!otpauthUri) return;
    let attivo = true;
    void import("qrcode")
      .then(({ default: QRCode }) => QRCode.toDataURL(otpauthUri, { width: 384, margin: 1 }))
      .then((immagine) => { if (attivo) { setQr(immagine); setQrMancante(false); } })
      // Senza immagine resta il codice da scrivere a mano, qui sotto.
      .catch(() => { if (attivo) setQrMancante(true); });
    return () => { attivo = false; };
  }, [otpauthUri]);

  const annullaAttivazione = () => {
    setStep("idle");
    setSecret("");
    setOtpauthUri("");
    setQr("");
    setVerifyCode("");
  };

  const codiceNonPassato = (err: Error) => {
    if (err instanceof CodiceRifiutato) {
      toast({ title: t("Codice non accettato"), description: t("Scrivi il codice che vedi adesso nell'app e riprova."), variant: "destructive" });
      return;
    }
    // La risposta non è arrivata: l'operazione può essere riuscita lo stesso, quindi si rilegge lo stato vero.
    void queryClient.invalidateQueries({ queryKey: ["totp-status"] });
    toast({ title: t("Non siamo riusciti a completare l'operazione"), description: t("Controlla la connessione e riprova."), variant: "destructive" });
  };

  const setupMutation = useMutation({
    mutationFn: () => callTotp("setup"),
    onSuccess: (data) => {
      setSecret(data.secret);
      setOtpauthUri(data.otpauth_uri);
      setStep("qr");
    },
    onError: () => toast({ title: t("Attivazione non riuscita"), description: t("Riprova tra qualche secondo."), variant: "destructive" }),
  });

  const verifyMutation = useMutation({
    mutationFn: (token: string) => callTotp("verify", { token }),
    onSuccess: (data) => {
      setBackupCodes(data.backup_codes || []);
      setStep("backup");
      // Subito attiva anche qui: altrimenti, finché lo stato non si rilegge, tornerebbe il pulsante «Attiva».
      const totale = (data.backup_codes || []).length;
      queryClient.setQueryData(["totp-status"], { enabled: true, backup_codes_total: totale, backup_codes_remaining: totale });
      queryClient.invalidateQueries({ queryKey: ["totp-status"] });
      toast({ title: t("Verifica in due passaggi attivata") });
    },
    onError: codiceNonPassato,
  });

  const disableMutation = useMutation({
    mutationFn: (token: string) => callTotp("disable", { token }),
    onSuccess: () => {
      setShowDisableDialog(false);
      setDisableCode("");
      queryClient.invalidateQueries({ queryKey: ["totp-status"] });
      toast({ title: t("Verifica in due passaggi disattivata") });
    },
    onError: codiceNonPassato,
  });

  const copyToClipboard = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: t("Copiato negli appunti") });
    } catch {
      toast({ title: t("Copia non riuscita: selezionala a mano."), variant: "destructive" });
    }
  };

  const isEnabled = status?.enabled;
  const testata = (
    <CardHeader className="pb-3 max-sm:p-4 max-sm:pb-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <CardTitle className="flex items-center gap-2 text-base">
          <KeyRound className="h-4 w-4" /> {t("Verifica in due passaggi")}
        </CardTitle>
        {!statusLoading && status && (
          <EtichettaStato tono={isEnabled ? "attivo" : "spento"}>{isEnabled ? t("Attiva") : t("Non attiva")}</EtichettaStato>
        )}
      </div>
      <CardDescription>
        {t("Quando entri, dopo la password ti chiediamo anche un codice che trovi sul telefono.")}
      </CardDescription>
    </CardHeader>
  );

  if (statusLoading) {
    return (
      <Card>
        {testata}
        <CardContent className="max-sm:p-4 max-sm:pt-0"><Skeleton className="h-10 w-full" /></CardContent>
      </Card>
    );
  }

  // Con lo stato già letto una rilettura fallita non copre la scheda: potrebbero esserci i codici di riserva.
  if (statusError && !status) {
    return (
      <Card>
        {testata}
        <CardContent className="flex flex-wrap items-center justify-between gap-3 max-sm:p-4 max-sm:pt-0">
          <p role="alert" className="text-sm">{t("Non riusciamo a leggere lo stato in questo momento.")}</p>
          <Button variant="outline" onClick={() => refetchStatus()} disabled={statusFetching}>
            <RefreshCw className={`mr-2 h-4 w-4 ${statusFetching ? "animate-spin" : ""}`} />
            {t("Riprova")}
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      {testata}
      <CardContent className="space-y-4 max-sm:p-4 max-sm:pt-0">
        {isEnabled && step !== "backup" ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              {t("Codici di riserva rimasti: {rimasti} su {totale}", { rimasti: String(status.backup_codes_remaining ?? 0), totale: String(status.backup_codes_total ?? 0) })}
            </p>
            <Button variant="outline" onClick={() => setShowDisableDialog(true)}>{t("Disattiva")}</Button>
          </div>
        ) : step === "idle" || step === "done" ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 flex-1 basis-52 text-sm text-muted-foreground">
              {t("Ti serve un'app gratuita come Google Authenticator o Microsoft Authenticator.")}
            </p>
            <Button onClick={() => setupMutation.mutate()} disabled={setupMutation.isPending}>
              {setupMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("Attiva")}
            </Button>
          </div>
        ) : null}

        {/* Step: QR Code */}
        {step === "qr" && !isEnabled && (
          <div className="border rounded-lg p-4 space-y-4">
            <div className="space-y-2">
              <p className="text-sm font-medium">{t("1. Inquadra questo codice con l'app sul telefono")}</p>
              {!qrMancante && <div className="flex justify-center rounded-lg bg-white p-4">
                {qr
                  ? <img src={qr} alt={t("Codice da inquadrare con l'app")} className="h-48 w-48" />
                  : <Skeleton className="h-48 w-48" />}
              </div>}
            </div>
            <div className="space-y-2">
              <p className="text-sm font-medium">{t("Non riesci a inquadrarlo? Scrivi questo codice nell'app:")}</p>
              <div className="flex items-center gap-2">
                <code className="flex-1 bg-muted px-3 py-2 rounded text-xs font-mono break-all">{secret}</code>
                <Button variant="ghost" size="icon" aria-label={t("Copia")} onClick={() => copyToClipboard(secret)}>
                  <Copy className="h-4 w-4" />
                </Button>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={annullaAttivazione}>{t("Annulla")}</Button>
              <Button onClick={() => setStep("verify")}>{t("Continua")}</Button>
            </div>
          </div>
        )}

        {/* Step: Verify */}
        {step === "verify" && !isEnabled && (
          <form
            className="space-y-4 rounded-lg border p-4"
            onSubmit={(e) => { e.preventDefault(); if (verifyCode.length === 6) verifyMutation.mutate(verifyCode); }}
          >
            <Label htmlFor="codice-verifica">{t("2. Scrivi il codice a 6 cifre che vedi nell'app")}</Label>
            <Input
              id="codice-verifica"
              placeholder="000000"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              value={verifyCode}
              onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              maxLength={6}
              className="text-center font-mono text-lg tracking-widest"
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setStep("qr")}>{t("Indietro")}</Button>
              <Button type="submit" disabled={verifyCode.length !== 6 || verifyMutation.isPending}>
                {verifyMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t("Verifica")}
              </Button>
            </div>
          </form>
        )}

        {/* Step: Backup Codes */}
        {step === "backup" && (
          <div className="border rounded-lg p-4 space-y-4">
            <div className="flex items-start gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-500 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-medium">{t("3. Salva i codici di riserva")}</p>
                <p className="text-xs text-muted-foreground">
                  {t("Servono per entrare se perdi il telefono. Ogni codice vale una volta sola e dopo non li mostriamo più.")}
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 bg-muted p-3 rounded-lg">
              {backupCodes.map((code, i) => (
                <code key={i} className="text-sm font-mono text-center py-1">{code}</code>
              ))}
            </div>
            <Button
              variant="outline"
              className="w-full"
              onClick={() => copyToClipboard(backupCodes.join("\n"))}
            >
              <Copy className="h-4 w-4 mr-2" /> {t("Copia tutti i codici")}
            </Button>
            <Button className="w-full" onClick={() => { annullaAttivazione(); setBackupCodes([]); setStep("done"); }}>
              {t("Ho salvato i codici")}
            </Button>
          </div>
        )}

        {/* Disable dialog */}
        <AlertDialog open={showDisableDialog} onOpenChange={setShowDisableDialog}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t("Disattivare la verifica in due passaggi?")}</AlertDialogTitle>
              <AlertDialogDescription>
                {t("Per entrare basterà la password. Per confermare, scrivi il codice che vedi adesso nell'app.")}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <Input
              aria-label={t("Codice a 6 cifre")}
              placeholder="000000"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={disableCode}
              onChange={(e) => setDisableCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              maxLength={6}
              className="font-mono text-center text-lg tracking-widest"
            />
            <AlertDialogFooter>
              <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
              <AlertDialogAction
                onClick={(e) => { e.preventDefault(); disableMutation.mutate(disableCode); }}
                disabled={disableCode.length !== 6 || disableMutation.isPending}
              >
                {disableMutation.isPending && <Loader2 className="h-3 w-3 mr-1 animate-spin" />}
                {t("Disattiva")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardContent>
    </Card>
  );
}
