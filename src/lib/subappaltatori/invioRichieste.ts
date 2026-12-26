/**
 * L'email di una richiesta d'offerta (26/12/2026): la stessa per «Invia a tutte» e per chi vuole riscriverla.
 *
 * Il testo è una lettera a una ditta italiana e resta in italiano, qualunque lingua usi l'ufficio.
 * Ogni ditta riceve un messaggio suo: nessuna vede le altre.
 */
import { supabase } from "@/integrations/supabase/client";
import { inviaDaCasella } from "@/lib/email/inviaDaCasella";
import { htmlToPlainText } from "@/lib/emailTemplates";
import type { AziendaDocumento } from "@/lib/documentiOperativi/modello";
import type { RichiestaDaLavorazioni } from "./richiesteDaLavorazioni";

const FRASE_FOGLIO = "In allegato trovate anche il foglio Excel da compilare: scrivete i prezzi unitari nella colonna «Prezzo unitario €» e rimandatecelo, così li riportiamo senza ricopiarli. La colonna «Rif.» va lasciata com’è: serve a ritrovare le voci.";

const FRASE_LINK = "Il modo più rapido per rispondere: aprite questo link e scrivete i prezzi, anche dal telefono e senza registrarvi.";
/** Nell'anteprima il link vero non c'è ancora: si crea al momento dell'invio, diverso per ogni ditta. */
export const LINK_IN_ANTEPRIMA = "(link personale della ditta)";

export const emailValida = (email: string) => /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(email.trim());

/** Oggetto e testo, senza generare gli allegati: basta per l'anteprima. */
export async function testoEmailRichiesta(richiesta: RichiestaDaLavorazioni, azienda: AziendaDocumento, link?: string | null) {
  const [{ documentoRichiestaSubappalto }, { corpoDocumento }] = await Promise.all([
    import("./richiestaOffertaPdf"), import("@/lib/documentiOperativi/modello"),
  ]);
  const documento = documentoRichiestaSubappalto(richiesta);
  const scadenza = richiesta.scadenza ? `Vi chiediamo di rispondere entro il ${richiesta.scadenza.slice(0, 10).split("-").reverse().join("/")}. ` : "";
  return {
    oggetto: ["Richiesta d’offerta " + documento.numero, richiesta.commessa].filter(Boolean).join(" · "),
    // La frase sul foglio va prima della chiusura, non dopo «Cordiali saluti».
    corpoHtml: corpoDocumento(documento, azienda, true, scadenza + FRASE_FOGLIO, link ? { frase: FRASE_LINK, url: link } : null),
  };
}

/** Due allegati: il PDF da leggere e il foglio da compilare, che ci torna coi prezzi esatti. */
export async function preparaEmailRichiesta(richiesta: RichiestaDaLavorazioni, azienda: AziendaDocumento, link?: string | null) {
  const [{ fileComputoRichiesta }, { fileFoglioRichiesta }] = await Promise.all([
    import("./richiestaOffertaPdf"), import("./richiestaOffertaExcel"),
  ]);
  const [testo, pdf, foglio] = await Promise.all([
    testoEmailRichiesta(richiesta, azienda, link), fileComputoRichiesta(richiesta, azienda), fileFoglioRichiesta(richiesta, azienda),
  ]);
  return { ...testo, allegati: [pdf, foglio] };
}

type AllegatoCaricato = { filename: string; size: number; mime: string; storage_path: string };
/** Quello che è già successo per una richiesta: riprovare non ricarica i file e non rispedisce. */
export interface TracciaInvio { outboxId?: string; allegati?: AllegatoCaricato[]; link?: string | null; spedita?: boolean }

export async function inviaRichiestaEmail({ richiesta, destinatario, azienda, utenteId, casellaId, traccia, creaLink }: {
  richiesta: RichiestaDaLavorazioni; destinatario: string; azienda: AziendaDocumento;
  utenteId: string; casellaId: string; traccia: TracciaInvio;
  /** Il link per rispondere senza account; `null` dove il database non lo sa ancora creare. */
  creaLink?: () => Promise<string | null>;
}) {
  if (traccia.spedita) return;
  if (traccia.link === undefined) traccia.link = await creaLink?.() ?? null;
  const email = traccia.allegati ? { ...await testoEmailRichiesta(richiesta, azienda, traccia.link), allegati: [] } : await preparaEmailRichiesta(richiesta, azienda, traccia.link);
  if (!traccia.allegati) {
    const caricati: AllegatoCaricato[] = [];
    for (const file of email.allegati) {
      const storage_path = `${utenteId}/subappalto/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
      const { error } = await supabase.storage.from("email-attachments").upload(storage_path, file, { contentType: file.type, upsert: false });
      if (error) throw new Error("Caricamento del documento fallito. Riprova.", { cause: error });
      caricati.push({ filename: file.name, size: file.size, mime: file.type, storage_path });
    }
    traccia.allegati = caricati;
  }
  const messaggio = {
    user_id: utenteId, company_id: azienda.id, oauth_connection_id: casellaId,
    to_emails: [destinatario.trim()], cc_emails: [] as string[], bcc_emails: [] as string[],
    subject: email.oggetto, body_html: email.corpoHtml, body_text: htmlToPlainText(email.corpoHtml),
    attachments: traccia.allegati.map((a) => ({ ...a })), status: "queued" as const,
  };
  if (traccia.outboxId) {
    // Stessa regola della composizione email: un messaggio forse già partito non si rimette in coda.
    const { data, error } = await supabase.from("email_outbox").update(messaggio)
      .eq("id", traccia.outboxId).lt("attempts", 3).in("status", ["draft", "failed"]).select("id").maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("Invio da verificare: controlla la posta inviata prima di scrivere di nuovo a questa ditta.");
  } else {
    const { data, error } = await supabase.from("email_outbox").insert(messaggio).select("id").single();
    if (error) throw error;
    traccia.outboxId = data.id;
  }
  await inviaDaCasella(traccia.outboxId);
  traccia.spedita = true;
}
