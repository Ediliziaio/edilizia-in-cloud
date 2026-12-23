import { useMutation } from "@tanstack/react-query";
import { GoogleEmailPrivacyNotice } from "@/components/integrations/GoogleEmailPrivacyNotice";
import { Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Mail, RefreshCw, Settings2, AlertTriangle, Loader2 } from "lucide-react";
import { avviaOAuthCasella, providerOAuthCasella } from "@/lib/email/avviaOAuthCasella";
import { spiegaErroreCasella } from "@/lib/email/spiegaErroreCasella";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface BrokenConnection {
  id: string;
  provider: string;
  provider_label?: string | null;
  email_address: string;
  status: string;
  last_sync_error?: string | null;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  brokenConnections: BrokenConnection[];
  settingsPath: string;
}

/**
 * Popup mirato di riconnessione: mostra le caselle in errore e, per ognuna, un
 * bottone "Riconnetti" che riavvia l'OAuth di QUELLA casella (email-oauth-start →
 * redirect a Google/Microsoft). Per le caselle IMAP/SMTP rimanda alle impostazioni.
 */
export default function ReconnectMailboxDialog({ open, onOpenChange, brokenConnections, settingsPath }: Props) {
  const t = useT();
  const { effectiveCompany } = useAuth();

  const reconnect = useMutation({
    mutationFn: async (conn: BrokenConnection) => {
      const provider = providerOAuthCasella(conn.provider);
      if (!provider) throw new Error("Per questa casella va reinserita la password dalle impostazioni email.");
      await avviaOAuthCasella({ provider, companyId: effectiveCompany?.id, indirizzo: conn.email_address });
    },
    onError: (e) => toast.error(t("Riconnessione non riuscita"), { description: (e as Error).message }),
  });

  const pendingId = reconnect.isPending ? (reconnect.variables as BrokenConnection | undefined)?.id : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-rose-600" />
            {t("Caselle da riconnettere")}
          </DialogTitle>
          <DialogDescription className="max-sm:sr-only">
            {t("Una casella non riceve più le email perché il collegamento si è interrotto. Premi «Riconnetti» e conferma l'accesso: ci vuole un minuto.")}
          </DialogDescription>
        </DialogHeader>

        {brokenConnections.some((conn) => providerOAuthCasella(conn.provider) === "gmail") && <GoogleEmailPrivacyNotice />}
        <div className="space-y-2.5">
          {brokenConnections.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">{t("Nessuna casella da riconnettere.")}</p>
          ) : (
            brokenConnections.map((conn) => {
              const canOAuth = !!providerOAuthCasella(conn.provider);
              const isThisPending = pendingId === conn.id;
              return (
                <div key={conn.id} className="rounded-lg border p-3">
                  <div className="flex items-center gap-2 mb-1 max-sm:mb-2">
                    <Mail className="h-4 w-4 text-muted-foreground shrink-0" />
                    <span className="text-sm font-medium truncate flex-1">{conn.email_address}</span>
                    <Badge variant="outline" className="text-[10px] capitalize shrink-0">
                      {conn.provider_label ?? conn.provider}
                    </Badge>
                  </div>
                  {conn.last_sync_error && (
                    <p className="text-[12px] text-rose-700 mb-2 max-sm:hidden" title={conn.last_sync_error}>
                      {spiegaErroreCasella(conn.last_sync_error, conn.provider)}
                    </p>
                  )}
                  {canOAuth ? (
                    <Button
                      size="sm"
                      className="w-full gap-1.5"
                      onClick={() => reconnect.mutate(conn)}
                      disabled={reconnect.isPending}
                    >
                      {isThisPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                      {t("Riconnetti")} {conn.email_address.split("@")[0]}
                    </Button>
                  ) : (
                    <Button asChild size="sm" variant="outline" className="w-full gap-1.5">
                      <Link to={settingsPath} onClick={() => onOpenChange(false)}>
                        <Settings2 className="h-4 w-4" />{t("Reinserisci la password")}
                      </Link>
                    </Button>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Mobile: la riconnessione basta; le impostazioni sono lavoro da scrivania. */}
        <div className="pt-1 max-sm:hidden">
          <Button asChild variant="ghost" size="sm" className="w-full text-muted-foreground gap-1.5">
            <Link to={settingsPath} onClick={() => onOpenChange(false)}>
              <Settings2 className="h-4 w-4" />{t("Apri tutte le impostazioni email")}
            </Link>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
