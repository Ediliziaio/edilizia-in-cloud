import { useNativeEmailAction } from "@/hooks/useNativeEmailAction";
/**
 * EmailSignatureEditor — editor firma personale per account email.
 *
 * La firma si aggiunge a ogni email scritta dalla casella (anche automazioni e sequenze):
 * la regola è una sola, `lib/email/firma.ts`. Qui si vede già come arriverà.
 *
 * Embeddato in EmailOAuthConnectionsCard come collapsible per ogni account.
 * Si salva uscendo dal campo o con «Salva ora».
 */
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Loader2, Check } from "lucide-react";
import { AnteprimaFirma } from "@/components/email/AnteprimaFirma";
import { useAuth } from "@/contexts/AuthContext";
import { htmlFirma, larghezzaLogo, logoNellaFirma, logoPerFirma, pulisciFirma } from "@/lib/email/firma";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { testoGrezzoErrore } from "@/lib/messaggioErrore";

interface EmailSignatureEditorProps {
  connectionId: string;
  initialHtml?: string | null;
  initialText?: string | null;
  /** Email mittente — usato per generare placeholder firma default. */
  emailAddress?: string | null;
  /** Invalida la query genitore al salvataggio. */
  onSaved?: () => void;
}

const DEFAULT_PLACEHOLDER = `Mario Rossi
Geometra
Edilizia Rossi S.r.l.
Tel: +39 333 1234567
Web: www.ediliziarossi.it`;

const senzaSegni = (testo: string | null | undefined) => (testo ?? "").replace(/¬/g, "");
/** Chi non ha ancora una firma parte col logo; chi ce l'ha tiene la sua scelta. */
const logoDiPartenza = (testo: string | null | undefined, html: string | null | undefined) => !testo?.trim() || !!logoNellaFirma(html);

export function EmailSignatureEditor({
  connectionId,
  initialHtml,
  initialText,
  emailAddress,
  onSaved,
}: EmailSignatureEditorProps) {
  const t = useT();
  const qc = useQueryClient();
  const canEdit = useNativeEmailAction("email_caselle.3");
  const [text, setText] = useState(senzaSegni(initialText));
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState(false);
  const { user, effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const [conLogo, setConLogo] = useState(logoDiPartenza(initialText, initialHtml));
  const dati = useQuery({
    queryKey: ["dati-per-firma", user?.id, companyId],
    enabled: !!companyId && !!user?.id,
    queryFn: async () => {
      const [azienda, persona] = await Promise.all([
        supabase.from("companies").select("name, business_name, phone, website, logo_url").eq("id", companyId!).maybeSingle(),
        supabase.from("profiles").select("first_name, last_name, phone").eq("id", user!.id).maybeSingle(),
      ]);
      if (azienda.error) throw azienda.error;
      if (persona.error) throw persona.error;
      return { azienda: azienda.data, persona: persona.data };
    },
  });
  // Il logo già scelto resta, anche se la lettura dell'azienda non riesce.
  const logo = logoPerFirma(dati.data?.azienda?.logo_url) ?? logoNellaFirma(initialHtml);
  const misura = useQuery({
    queryKey: ["misura-logo-firma", logo],
    enabled: !!logo,
    staleTime: Infinity,
    queryFn: () => new Promise<number>((fatto) => {
      const immagine = new Image();
      immagine.onload = () => fatto(larghezzaLogo(immagine.naturalWidth, immagine.naturalHeight));
      immagine.onerror = () => fatto(larghezzaLogo(0, 0));
      immagine.src = logo!;
    }),
  });
  const anteprima = text.trim() && htmlFirma(text, conLogo ? logo : null, misura.data);
  const precompila = () => {
    const { azienda, persona } = dati.data ?? {};
    const telefono = persona?.phone || azienda?.phone;
    setText([
      [persona?.first_name, persona?.last_name].filter(Boolean).join(" "),
      azienda?.business_name || azienda?.name,
      telefono && `Tel. ${telefono}`, emailAddress, azienda?.website,
    ].filter(Boolean).join("\n"));
    setConLogo(!!logo);
    setDirty(true);
    setSaved(false);
  };

  useEffect(() => {
    setText(senzaSegni(initialText));
    setConLogo(logoDiPartenza(initialText, initialHtml));
    setDirty(false);
  }, [initialText, initialHtml, connectionId]);

  const saveMutation = useMutation({
    mutationFn: async ({ testo, logoAttivo }: { testo: string; logoAttivo: boolean }) => {
      if (!canEdit) throw new Error(t("Non hai il permesso di modificare questa connessione."));
      const trimmed = pulisciFirma(testo);
      const newHtml = trimmed ? htmlFirma(trimmed, logoAttivo ? logo : null, misura.data) : null;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any)
        .from("email_oauth_connections")
        .update({
          signature_text: trimmed || null,
          signature_html: newHtml,
          updated_at: new Date().toISOString(),
        })
        .eq("id", connectionId);
      if (error) throw error;
    },
    onSuccess: () => {
      for (const elenco of ["customer-compose-accounts", "email-compose-accounts", "conv-compose-accounts", "quick-send-email-accounts"])
        void qc.invalidateQueries({ queryKey: [elenco] });
      qc.invalidateQueries({ queryKey: ["email-oauth-connections"] });
      setDirty(false);
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
      toast.success(t("Firma salvata"));
      onSaved?.();
    },
    onError: (e) => {
      toast.error(t("Errore salvataggio firma"), { description: testoGrezzoErrore(e) });
    },
  });

  const handleBlur = () => {
    if (canEdit && dirty && text !== (initialText ?? "")) {
      saveMutation.mutate({ testo: text, logoAttivo: conLogo });
    }
  };

  return (
    <div className="space-y-2 rounded-md border bg-muted/20 p-3">
      <div className="flex items-center justify-between gap-2">
        <Label className="text-xs font-semibold flex items-center gap-1.5">
          {t("Firma email")}
          {saved && <Check className="h-3 w-3 text-emerald-600" />}
          {saveMutation.isPending && <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />}
        </Label>
        {text.trim() ? (
          <span className="text-xs text-emerald-700 flex items-center gap-0.5">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-500" />
            {t("Attiva")}
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">{t("Nessuna firma")}</span>
        )}
      </div>
      <Textarea
        disabled={!canEdit}
        value={text}
        placeholder={DEFAULT_PLACEHOLDER}
        rows={7}
        aria-label={t("Firma email")}
        maxLength={2000}
        className="resize-y text-sm"
        onChange={(e) => {
          setText(senzaSegni(e.target.value));
          setDirty(true);
        }}
        onBlur={handleBlur}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            handleBlur();
          }
        }}
      />
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>
          {t("Appesa automaticamente a tutte le email inviate da")} {emailAddress || t("questo account")}.
        </span>
        {dirty && (
          <Button
            type="button"
            size="sm"
            className="h-8"
            onClick={() => saveMutation.mutate({ testo: text, logoAttivo: conLogo })}
            disabled={!canEdit || saveMutation.isPending}
          >
            {t("Salva ora")}
          </Button>
        )}
      </div>
      {logo && text.trim() && (
        <label className="flex min-h-9 items-center gap-2 text-sm">
          <Switch checked={conLogo} disabled={!canEdit || saveMutation.isPending} aria-label={t("Logo dell'azienda")}
            onCheckedChange={(attivo) => {
              setConLogo(attivo);
              if (text.trim()) saveMutation.mutate({ testo: text, logoAttivo: attivo }, { onError: () => setConLogo(!attivo) });
            }} />
          {t("Logo dell'azienda")}
        </label>
      )}
      {anteprima && (
        <div role="group" aria-label={t("Anteprima")}>
          <p className="mb-1 text-xs font-medium text-muted-foreground">{t("Anteprima")}</p>
          <AnteprimaFirma html={anteprima} className="border p-3" />
        </div>
      )}
      {!text.trim() && canEdit && dati.data && (
        <Button type="button" size="sm" variant="outline" onClick={precompila}>{t("Usa i dati dell'azienda")}</Button>
      )}
    </div>
  );
}
