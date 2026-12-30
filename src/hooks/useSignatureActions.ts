import { linkWhatsAppConTesto } from "@/lib/orders/salInvioLink";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { queryKeys } from "@/lib/queryKeys";
import { messaggioDaErroreFirma } from "@/lib/preventivi/offertaPubblica";

export interface SendSignatureParams {
  recipientEmail: string;
  recipientName: string;
  /** Cellulare: il codice di firma arriva anche via SMS (se l'azienda ha credito SMS). */
  recipientPhone?: string;
  customMessage?: string;
  expiresDays: number;
}

/** Costruisce l'URL pubblico di firma (rotta /offerta/:token) dato il signature_token del preventivo. */
export function buildSignatureUrl(token: string): string {
  return `${window.location.origin}/offerta/${token}`;
}

async function resolveQuoteSignatureUrl(quoteId: string, legacyToken?: string | null): Promise<string | null> {
  const { data } = await supabase
    .from("signature_requests")
    .select("token")
    .eq("quote_id", quoteId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (data?.token) {
    return `${window.location.origin}/firma-fea/${data.token}`;
  }

  if (legacyToken) return buildSignatureUrl(legacyToken);
  // Solo al comando esplicito di copia/invio, anche per i preventivi precedenti alla FEA.
  const { data: legacy, error } = await supabase.from("quotes")
    .select("signature_token").eq("id", quoteId).eq("status", "inviata").maybeSingle();
  return !error && legacy?.signature_token ? buildSignatureUrl(legacy.signature_token) : null;
}

export function useSignatureActions(quoteId: string | undefined) {
  const queryClient = useQueryClient();

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["preventivo-invii"] });
    queryClient.invalidateQueries({ queryKey: ["hub-documento"] });
    queryClient.invalidateQueries({ queryKey: queryKeys.quotes.detail(quoteId) });
    queryClient.invalidateQueries({ queryKey: queryKeys.quotes.all });
  };

  const sendForSignature = useMutation({
    mutationFn: async (params: SendSignatureParams) => {
      const { data, error } = await supabase.functions.invoke("send-quote-signature", {
        body: {
          quote_id: quoteId,
          recipient_email: params.recipientEmail,
          recipient_name: params.recipientName,
          recipient_phone: params.recipientPhone || undefined,
          custom_message: params.customMessage || undefined,
          expires_days: params.expiresDays,
        },
      });
      // La frase vera (già accettato, serve il permesso, sconto oltre il limite…) sta nel
      // corpo della risposta: `error.message` è solo «non-2xx status code».
      if (error) throw new Error(await messaggioDaErroreFirma(error, "riprova tra qualche istante"));
      if (data?.error) throw new Error(data.error);
      return data;
    },
    onSuccess: (data) => {
      if (data?.versioni_precedenti_annullate === false) toast.warning(data.message);
      else toast.success("Offerta inviata al cliente per la firma OTP");
      invalidate();
    },
    onError: (err: unknown) => {
      const message = err instanceof Error ? err.message : "errore sconosciuto";
      toast.error("Errore invio: " + message);
    },
  });

  /**
   * Apre WhatsApp con un messaggio pre-compilato contenente il link di firma.
   * Richiede che il preventivo abbia già un signature_token (status "inviata").
   */
  async function openWhatsApp(quote: {
    id: string;
    quote_number: string;
    client_name?: string | null;
    client_phone?: string | null;
    signature_token?: string | null;
    firma_digitale_abilitata?: boolean | null;
  }) {
    const signUrl = await resolveQuoteSignatureUrl(quote.id, quote.signature_token);
    if (!signUrl) {
      toast.error("Invia prima il preventivo per generare il link di firma");
      return;
    }
    const nomeCliente = quote.client_name || "Cliente";
    const msg = `Buongiorno ${nomeCliente},\n\nLe inviamo l'offerta commerciale ${quote.quote_number} da visionare e firmare online con codice OTP al seguente link:\n\n${signUrl}\n\nRimanendo a disposizione per qualsiasi informazione.\n\nCordiali saluti`;
    const waUrl = linkWhatsAppConTesto(quote.client_phone, msg) ?? `https://wa.me/?text=${encodeURIComponent(msg)}`;
    window.open(waUrl, "_blank", "noopener,noreferrer");
  }

  /**
   * Copia il link di firma negli appunti.
   */
  async function copySignatureLink(quote: {
    id: string;
    signature_token?: string | null;
  }) {
    const url = await resolveQuoteSignatureUrl(quote.id, quote.signature_token);
    if (!url) {
      toast.error("Nessun link di firma disponibile. Invia prima il preventivo.");
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link di firma copiato negli appunti");
    } catch {
      toast.error("Impossibile copiare il link. Controlla i permessi del browser.");
    }
  }

  return { sendForSignature, openWhatsApp, copySignatureLink };
}
