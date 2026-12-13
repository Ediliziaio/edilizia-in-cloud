// Il SAL si firma col sistema di firma elettronica avanzata (codice di verifica), come i rendiconti.
// Due passi: generate-sal-pdf congela il verbale in PDF, poi fea-richiedi-firma crea la richiesta e dà il link.
// L'email NON parte da qui (senza_email): la scrive chi manda, dal compositore dell'app.
import { supabase } from "@/integrations/supabase/client";

async function messaggioDi(error: unknown, generico: string): Promise<string> {
  try {
    const corpo = await (error as { context?: Response }).context?.json?.();
    if (typeof corpo?.error === "string" && corpo.error.length < 240) return corpo.error;
  } catch { /* messaggio generico */ }
  return generico;
}

export interface RichiestaFirmaSal {
  salId: string;
  companyId: string;
  nome: string;
  email: string;
  telefono?: string | null;
  /** Giorni di validità del link. */
  giorni?: number;
}

/** Il link `/firma-fea/…` che il committente apre per leggere e firmare il verbale. */
export async function creaLinkFirmaSal(r: RichiestaFirmaSal): Promise<string> {
  const pdf = await supabase.functions.invoke("generate-sal-pdf", { body: { sal_id: r.salId, company_id: r.companyId, congela_fea: true } });
  if (pdf.error || pdf.data?.ok !== true) {
    throw new Error(await messaggioDi(pdf.error, "Il verbale del SAL non è stato preparato. Riprova tra poco."));
  }
  const rich = await supabase.functions.invoke("fea-richiedi-firma", {
    body: {
      tipo_documento: "sal", documento_id: r.salId, tipo_firmatario: "b2b",
      signer_name: r.nome.trim(), signer_email: r.email.trim(), signer_phone: r.telefono?.trim() || undefined,
      expires_giorni: r.giorni ?? 14, senza_email: true,
    },
  });
  const link = (rich.data as { firmatari?: { link?: string }[] } | null)?.firmatari?.[0]?.link;
  if (rich.error || typeof link !== "string" || !/^https:\/\//.test(link)) {
    throw new Error(await messaggioDi(rich.error, "Il link di firma non è stato creato. Riprova tra poco."));
  }
  return link;
}
