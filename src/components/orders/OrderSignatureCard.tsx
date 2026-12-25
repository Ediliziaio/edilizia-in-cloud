import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { PenTool, Send, CheckCircle2, Clock, XCircle, Copy, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { format } from "date-fns";
import { ErroreCampo } from "@/components/fea/CosaRiceve";
import { isFirmaExpired } from "@/lib/fea/firmaElettronicaHub";
import { giorniAllaScadenza } from "@/lib/fea/paginaFirma";
import { erroreEmail } from "@/lib/fea/richiediFirmaValidation";
import { giorniDa } from "@/lib/fea/storiaFirma";
import { daQuanto, quantoMancaTradotto } from "@/lib/fea/testiFirma";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

const STATUS_MAP: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline"; icon: React.ReactNode }> = {
  pending: { label: "In attesa", variant: "outline", icon: <Clock className="h-3 w-3" /> },
  otp_verified: { label: "Codice confermato", variant: "outline", icon: <Clock className="h-3 w-3" /> },
  refused: { label: "Rifiutato", variant: "destructive", icon: <XCircle className="h-3 w-3" /> },
  signed: { label: "Firmato", variant: "default", icon: <CheckCircle2 className="h-3 w-3" /> },
  expired: { label: "Scaduto", variant: "secondary", icon: <XCircle className="h-3 w-3" /> },
  cancelled: { label: "Annullato", variant: "destructive", icon: <XCircle className="h-3 w-3" /> },
};

interface OrderSignatureCardProps {
  orderId: string;
  customerEmail?: string;
  customerName?: string;
}

interface SignatureRequestRow {
  id: string;
  token: string;
  signer_email: string;
  signer_name: string | null;
  status: string;
  signed_at: string | null;
  created_at: string;
  expires_at: string;
  signature_data?: string | null;
}

export function OrderSignatureCard({ orderId, customerEmail, customerName }: OrderSignatureCardProps) {
  const t = useT();
  const { user, profile, effectiveCompany } = useAuth();
  const qc = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [email, setEmail] = useState(customerEmail || "");
  const [name, setName] = useState(customerName || "");

  const { data: signatures = [], isLoading } = useQuery({
    queryKey: ["signature-requests", orderId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("signature_requests")
        .select("id, token, signer_email, signer_name, status, signed_at, created_at, expires_at, signature_data")
        .eq("order_id", orderId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as SignatureRequestRow[];
    },
    staleTime: 2 * 60 * 1000,
    // Mentre qualcuno sta firmando l'esito si vede da solo (11/11/2026).
    refetchInterval: (q) => ((q.state.data ?? []).some((r) => r.status === "pending" || r.status === "otp_verified") ? 8_000 : false),
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke("generate-signature-token", {
        body: { order_id: orderId, signer_email: email, signer_name: name },
      });
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      toast.success(t("Richiesta di firma creata"));
      qc.invalidateQueries({ queryKey: ["signature-requests", orderId] });
      setDialogOpen(false);
      if (effectiveCompany?.id) {
        const actorName = [profile?.first_name, profile?.last_name].filter(Boolean).join(" ") || profile?.email || user?.email || "Utente";
        void supabase.from("order_events" as never).insert({
          order_id: orderId,
          company_id: effectiveCompany.id,
          event_type: "contratto_firmato",
          actor_id: user?.id ?? null,
          actor_name: actorName,
          payload: {
            action: "richiesta_firma_creata",
            signer_email: email,
            signer_name: name,
            document_type: "Contratto commessa",
          },
        } as never);
      }
      qc.invalidateQueries({ queryKey: ["order-events", orderId] });
      qc.invalidateQueries({ queryKey: ["order-diary-audit", orderId] });
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : t("Errore nella creazione")),
  });

  const getSignUrl = (token: string) => {
    return `${window.location.origin}/firma/${token}`;
  };

  const copyLink = (token: string) => {
    navigator.clipboard.writeText(getSignUrl(token));
    toast.success(t("Link copiato negli appunti"));
  };

  const latestSigned = signatures.find(s => s.status === "signed");

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
        <CardTitle className="flex items-center gap-2 min-w-0">
          <PenTool className="h-4 w-4 sm:h-5 sm:w-5 shrink-0" />
          <span className="truncate">{t("Firma Digitale")}</span>
        </CardTitle>
        <Button size="sm" onClick={() => { setEmail(customerEmail || ""); setName(customerName || ""); setDialogOpen(true); }} className="shrink-0">
          <Send className="h-4 w-4" />
          <span className="hidden sm:inline ml-1">{t("Richiedi firma")}</span>
        </Button>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <p className="text-sm text-muted-foreground">{t("Caricamento...")}</p>
        ) : signatures.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("Nessuna richiesta di firma inviata")}</p>
        ) : (
          <div className="space-y-3">
            {signatures.map((sig) => {
              const aperta = sig.status === "pending" || sig.status === "otp_verified";
              const scaduta = aperta && isFirmaExpired(sig.expires_at, sig.status);
              const statusInfo = STATUS_MAP[scaduta ? "expired" : sig.status] || STATUS_MAP.pending;
              return (
                <div key={sig.id} className="flex items-center justify-between border rounded-lg p-3 gap-2">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium truncate">{sig.signer_name || sig.signer_email}</span>
                      <Badge variant={statusInfo.variant} className="gap-1 shrink-0">
                        {statusInfo.icon} {t(statusInfo.label)}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {sig.signer_email} · {format(new Date(sig.created_at), "dd/MM/yy HH:mm", { locale: dateFnsCampo() })}
                      {aperta && !scaduta && <> · {daQuanto(t, giorniDa(sig.created_at))} · {quantoMancaTradotto(t, giorniAllaScadenza(sig.expires_at))}</>}
                      {sig.signed_at && ` · ${t("Firmato: {data}", { data: format(new Date(sig.signed_at), "dd/MM/yy", { locale: dateFnsCampo() }) })}`}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    {aperta && !scaduta && (
                      <>
                        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => copyLink(sig.token)} title={t("Copia link")} aria-label={t("Copia link")}>
                          <Copy className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => window.open(getSignUrl(sig.token), "_blank")} title={t("Apri link")} aria-label={t("Apri link")}>
                          <ExternalLink className="h-4 w-4" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {latestSigned?.signature_data && (
          <div className="mt-4 border rounded-lg p-3">
            <p className="text-xs text-muted-foreground mb-2">{t("Ultima firma:")}</p>
            <img loading="lazy" src={latestSigned.signature_data} alt={t("Firma")} className="max-h-24 mx-auto" />
          </div>
        )}
      </CardContent>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("Richiedi firma digitale")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label htmlFor="firma-commessa-email">{t("Email destinatario")}</Label>
              <Input id="firma-commessa-email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="email@esempio.com" type="email" aria-describedby="firma-commessa-email-errore" />
              <ErroreCampo id="firma-commessa-email-errore">{email.trim() && erroreEmail(email) ? t(erroreEmail(email)!) : null}</ErroreCampo>
            </div>
            <div>
              <Label htmlFor="firma-commessa-nome">{t("Nome firmatario (opzionale)")}</Label>
              <Input id="firma-commessa-nome" value={name} onChange={(e) => setName(e.target.value)} placeholder={t("Nome e cognome")} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>{t("Annulla")}</Button>
            <Button
              onClick={() => createMutation.mutate()}
              disabled={!!erroreEmail(email) || createMutation.isPending}
            >
              {createMutation.isPending ? t("Creazione...") : t("Crea richiesta")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
