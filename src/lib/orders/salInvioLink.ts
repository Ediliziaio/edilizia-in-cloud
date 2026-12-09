// Invio del link di firma del SAL al committente (08/12/2026).
//
// Prima «Prepara link cliente» creava il link e basta: andava copiato e incollato a mano in una
// mail o in una chat. Ora il dialogo propone destinatario e testo, che l'utente rilegge e cambia
// prima di mandare. L'email parte da `send-order-message`, la stessa del diario della commessa,
// e lì resta scritta. WhatsApp si apre col testo già scritto (wa.me): Meta non consegna un
// messaggio libero a chi non ci ha scritto nelle ultime 24 ore, e un invito alla firma arriva
// quasi sempre fuori da quella finestra.
import { supabase } from "@/integrations/supabase/client";
import { emailVera } from "@/lib/preventivatore/selezionaCliente";
import { linkWhatsApp } from "@/components/clients/AzioniContattoScheda";

export interface ContattoSal {
  nome: string;
  email: string | null;
  telefono: string | null;
  commessa: string;
  azienda: string;
}

interface OrdineContatto {
  order_code?: string | null;
  description?: string | null;
  client_name?: string | null;
  client_company?: string | null;
  client_email?: string | null;
  client_phone?: string | null;
  cliente?: {
    business_name?: string | null;
    first_name?: string | null;
    last_name?: string | null;
    email?: string | null;
    phone?: string | null;
  } | null;
}

/** Il cliente collegato è la fonte; le copie nella commessa valgono quando manca o è vuoto. */
export function contattoDaOrdine(o: OrdineContatto, azienda: string): ContattoSal {
  const p = o.cliente;
  const nomeCliente = p ? p.business_name?.trim() || [p.first_name, p.last_name].filter(Boolean).join(" ").trim() : "";
  const telefono = (p?.phone ?? "").trim() || (o.client_phone ?? "").trim();
  return {
    nome: nomeCliente || o.client_company?.trim() || o.client_name?.trim() || "",
    email: emailVera(p?.email) ?? emailVera(o.client_email),
    telefono: telefono || null,
    commessa: [o.order_code?.trim(), o.description?.trim()].filter(Boolean).join(" — "),
    azienda: azienda.trim(),
  };
}

export async function leggiContattoSal(companyId: string, orderId: string): Promise<ContattoSal> {
  const [ordine, azienda] = await Promise.all([
    supabase
      .from("orders")
      .select(
        "order_code, description, client_name, client_company, client_email, client_phone, cliente:profiles!orders_customer_id_fkey(business_name, first_name, last_name, email, phone)",
      )
      .eq("id", orderId)
      .eq("company_id", companyId)
      .maybeSingle(),
    supabase.from("companies").select("business_name, name").eq("id", companyId).maybeSingle(),
  ]);
  if (ordine.error) throw new Error(ordine.error.message);
  if (!ordine.data) throw new Error("La commessa non è più disponibile.");
  const nomeAzienda = azienda.data?.business_name?.trim() || azienda.data?.name?.trim() || "";
  return contattoDaOrdine(ordine.data as OrdineContatto, nomeAzienda);
}

/** Oggetto e testo proposti: l'utente li rilegge e li cambia prima di mandare. */
export function testoInvitoFirma(c: Pick<ContattoSal, "nome" | "commessa" | "azienda">, numeroSal: number, link: string) {
  const lavori = c.commessa ? ` relativo a ${c.commessa}` : "";
  return {
    oggetto: `SAL n. ${numeroSal} da firmare${c.commessa ? ` — ${c.commessa}` : ""}`,
    testo: [
      c.nome ? `Gentile ${c.nome},` : "Buongiorno,",
      "",
      `le inviamo lo stato di avanzamento lavori n. ${numeroSal}${lavori}.`,
      "Può leggerlo e firmarlo da questo link (riceverà un codice di verifica via email):",
      link,
      "",
      "Per qualsiasi chiarimento siamo a disposizione.",
      "",
      "Cordiali saluti",
      c.azienda,
    ]
      .join("\n")
      .trimEnd(),
  };
}

/** Il link wa.me col testo già scritto; null senza un numero. */
export function linkWhatsAppConTesto(telefono: string | null | undefined, testo: string): string | null {
  const base = linkWhatsApp(telefono);
  return base ? `${base}?text=${encodeURIComponent(testo)}` : null;
}

/** Un indirizzo email plausibile, per non mandare a «mario@». */
export const emailValida = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
