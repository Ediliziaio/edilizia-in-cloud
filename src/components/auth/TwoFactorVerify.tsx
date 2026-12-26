import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, Shield, KeyRound } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { STILE_BOTTONE, STILE_LINK } from "./accesso/pezzi";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface TwoFactorVerifyProps {
  onVerified: () => void;
  onCancel: () => void;
}

export function TwoFactorVerify({ onVerified, onCancel }: TwoFactorVerifyProps) {
  const t = useT();
  const [code, setCode] = useState("");
  const [mode, setMode] = useState<"totp" | "backup">("totp");
  const [isLoading, setIsLoading] = useState(false);
  const { toast } = useToast();

  const handleVerify = async () => {
    setIsLoading(true);
    try {
      const action = mode === "totp" ? "validate" : "validate_backup";
      const body = mode === "totp" ? { action, token: code } : { action, code };

      const { data, error } = await supabase.functions.invoke("manage-totp", { body });

      if (error || data?.error) {
        toast({
          variant: "destructive",
          title: t("Codice non valido"),
          description: data?.error || error?.message || t("Riprova"),
        });
        return;
      }

      if (data?.valid) {
        onVerified();
      }
    } catch {
      toast({ variant: "destructive", title: t("Errore"), description: t("Si è verificato un errore.") });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="text-center space-y-2">
        <Shield aria-hidden="true" className="h-10 w-10 text-eic-orange mx-auto" />
        <h1 className="text-2xl font-bold text-foreground">{t("Verifica 2FA")}</h1>
        <p className="text-muted-foreground text-sm">
          {mode === "totp"
            ? t("Inserisci il codice a 6 cifre dalla tua app di autenticazione")
            : t("Inserisci un codice di backup")}
        </p>
      </div>

      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="codice-2fa">{mode === "totp" ? t("Codice TOTP") : t("Codice di backup")}</Label>
          <Input
            id="codice-2fa"
            inputMode={mode === "totp" ? "numeric" : "text"}
            autoComplete="one-time-code"
            placeholder={mode === "totp" ? "000000" : "abcd-1234"}
            value={code}
            onChange={(e) => {
              if (mode === "totp") {
                setCode(e.target.value.replace(/\D/g, "").slice(0, 6));
              } else {
                setCode(e.target.value.trim());
              }
            }}
            maxLength={mode === "totp" ? 6 : 9}
            className="font-mono text-center text-lg tracking-widest h-12 focus-visible:ring-1 focus-visible:ring-eic-orange focus-visible:ring-offset-0"
            onKeyDown={(e) => {
              if (e.key === "Enter") handleVerify();
            }}
            autoFocus
          />
        </div>

        <Button
          className={STILE_BOTTONE}
          onClick={handleVerify}
          disabled={isLoading || (mode === "totp" ? code.length !== 6 : code.length < 4)}
        >
          {isLoading ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              {t("Verifica in corso...")}
            </>
          ) : (
            t("Verifica")
          )}
        </Button>

        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              setMode(mode === "totp" ? "backup" : "totp");
              setCode("");
            }}
            className={`${STILE_LINK} flex items-center gap-1 py-2 text-sm`}
          >
            <KeyRound className="h-3 w-3" />
            {mode === "totp" ? t("Usa codice di backup") : t("Usa codice TOTP")}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="py-2 text-sm text-muted-foreground hover:underline"
          >
            {t("Annulla")}
          </button>
        </div>
      </div>
    </div>
  );
}
