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
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Loader2, Check, ImagePlus } from "lucide-react";
import { AnteprimaFirma } from "@/components/email/AnteprimaFirma";
import { useAuth } from "@/contexts/AuthContext";
import { FORMATI_FIRMA, formatoFirma, htmlFirma, larghezzaLogo, logoNellaFirma, logoPerFirma, pulisciFirma, type FormatoFirma } from "@/lib/email/firma";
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
const NOMI_FORMATI: Record<FormatoFirma, string> = { moderna: "Moderna", classica: "Classica", essenziale: "Essenziale", compatta: "Compatta" };
/** Chi ha già una firma aziendale riconoscibile trova pronti il suo formato e la sua immagine. */
const FIRME_PRONTE: Record<string, { formato: FormatoFirma; immagine: string }> = {
  "7c87c209-7868-42d0-ad98-6c95ac6de196": { formato: "classica", immagine: "https://app.ediliziaincloud.com/loghi/impresa-vulcano-certificazioni.png" },
};
const misuraImmagine = (url: string) => new Promise<number>((fatto) => {
  const immagine = new Image();
  const finito = () => fatto(larghezzaLogo(immagine.naturalWidth, immagine.naturalHeight));
  immagine.onload = finito;
  immagine.onerror = finito;
  setTimeout(finito, 4000);
  immagine.src = url;
});
interface Scelta { formato: FormatoFirma; immagine: string | null }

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
  // Finché non sceglie, vale quello che è salvato; senza firma, il formato pronto o il logo dell'azienda.
  const [scelta, setScelta] = useState<Scelta | null>(null);
  const [caricando, setCaricando] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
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
  const pronta = companyId ? FIRME_PRONTE[companyId] : undefined;
  const logoAzienda = logoPerFirma(dati.data?.azienda?.logo_url);
  const salvata = logoNellaFirma(initialHtml);
  const attuale: Scelta = scelta ?? (initialText?.trim()
    ? { formato: formatoFirma(initialHtml), immagine: salvata }
    : { formato: pronta?.formato ?? "moderna", immagine: pronta?.immagine ?? logoAzienda });
  const immagini = [...new Set([logoAzienda, pronta?.immagine, salvata, attuale.immagine].filter((u): u is string => !!u))];
  const misura = useQuery({
    queryKey: ["misura-logo-firma", attuale.immagine],
    enabled: !!attuale.immagine,
    staleTime: Infinity,
    queryFn: () => misuraImmagine(attuale.immagine!),
  });
  const anteprima = text.trim() && htmlFirma(text, attuale.immagine, misura.data, attuale.formato);
  const precompila = () => {
    const { azienda, persona } = dati.data ?? {};
    const telefono = persona?.phone || azienda?.phone;
    setText([
      [persona?.first_name, persona?.last_name].filter(Boolean).join(" "),
      azienda?.business_name || azienda?.name,
      telefono && `Tel. ${telefono}`, emailAddress, azienda?.website,
    ].filter(Boolean).join("\n"));
    setDirty(true);
    setSaved(false);
  };

  useEffect(() => {
    setText(senzaSegni(initialText));
    setScelta(null);
    setDirty(false);
  }, [initialText, initialHtml, connectionId]);

  const saveMutation = useMutation({
    mutationFn: async ({ testo, formato, immagine }: Scelta & { testo: string }) => {
      if (!canEdit) throw new Error(t("Non hai il permesso di modificare questa connessione."));
      const trimmed = pulisciFirma(testo);
      const newHtml = trimmed ? htmlFirma(trimmed, immagine, immagine ? await misuraImmagine(immagine) : undefined, formato) : null;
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

  const scegli = (cambio: Partial<Scelta>) => {
    const prima = scelta;
    const nuova = { ...attuale, ...cambio };
    setScelta(nuova);
    if (text.trim()) saveMutation.mutate({ testo: text, ...nuova }, { onError: () => setScelta(prima) });
  };

  const caricaImmagine = async (file: File | undefined) => {
    if (!file || !companyId) return;
    if (!/^image\/(png|jpeg|gif)$/.test(file.type) || file.size > 2 * 1024 * 1024) {
      toast.error(t("Caricamento non riuscito"), { description: "PNG, JPG, GIF · max 2 MB" });
      return;
    }
    setCaricando(true);
    try {
      const percorso = `${companyId}/firme/${crypto.randomUUID()}.${file.type.split("/")[1].replace("jpeg", "jpg")}`;
      const { error } = await supabase.storage.from("company-logos").upload(percorso, file, { contentType: file.type, cacheControl: "31536000" });
      if (error) throw error;
      scegli({ immagine: supabase.storage.from("company-logos").getPublicUrl(percorso).data.publicUrl });
    } catch (e) {
      toast.error(t("Caricamento non riuscito"), { description: testoGrezzoErrore(e) });
    } finally {
      setCaricando(false);
    }
  };

  const handleBlur = () => {
    if (canEdit && dirty && text !== (initialText ?? "")) {
      saveMutation.mutate({ testo: text, ...attuale });
    }
  };

  const bloccato = !canEdit || saveMutation.isPending || caricando;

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
            onClick={() => saveMutation.mutate({ testo: text, ...attuale })}
            disabled={!canEdit || saveMutation.isPending}
          >
            {t("Salva ora")}
          </Button>
        )}
      </div>
      {text.trim() && (
        <>
          <div role="group" aria-label={t("Formato")} className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-medium text-muted-foreground">{t("Formato")}</span>
            {FORMATI_FIRMA.map((f) => (
              <Button key={f} type="button" size="sm" className="h-8" variant={attuale.formato === f ? "default" : "outline"}
                aria-pressed={attuale.formato === f} disabled={bloccato} onClick={() => scegli({ formato: f })}>{t(NOMI_FORMATI[f])}</Button>
            ))}
          </div>
          <div role="group" aria-label={t("Immagine")} className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-medium text-muted-foreground">{t("Immagine")}</span>
            {immagini.map((url, i) => (
              <button key={url} type="button" aria-pressed={attuale.immagine === url} disabled={bloccato} onClick={() => scegli({ immagine: url })}
                aria-label={url === logoAzienda ? t("Logo dell'azienda") : `${t("Immagine")} ${i + 1}`}
                className={`rounded-md border bg-white p-1 ${attuale.immagine === url ? "border-blue-600 ring-1 ring-blue-600" : ""}`}>
                <img src={url} alt="" className="h-8 w-auto max-w-[120px] object-contain" />
              </button>
            ))}
            <Button type="button" size="sm" variant="outline" className="h-8" disabled={bloccato} onClick={() => fileRef.current?.click()}>
              {caricando ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <ImagePlus className="mr-1 h-4 w-4" />}{t("Carica immagine")}
            </Button>
            {attuale.immagine && <Button type="button" size="sm" variant="ghost" className="h-8" disabled={bloccato} onClick={() => scegli({ immagine: null })}>{t("Rimuovi immagine")}</Button>}
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/gif" className="hidden" aria-label={t("Carica immagine")}
              onChange={(e) => { void caricaImmagine(e.target.files?.[0]); e.target.value = ""; }} />
          </div>
        </>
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
