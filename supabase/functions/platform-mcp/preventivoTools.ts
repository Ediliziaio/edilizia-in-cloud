// Il preventivo classico portato fino in fondo dal connettore AI (18/12/2026).
// Prima l'assistente creava la bozza e si fermava: niente ritocchi alla testata,
// niente bozza di email, e soprattutto nessun modo di registrare la firma, quindi
// nessuna commessa.
//
// La regola del gestionale non cambia: il preventivo firmato È il contratto, e
// diventa «accettato» solo con il documento firmato dal cliente. Qui si passa
// dalla stessa funzione della pagina «Firmato su carta» (preventivo_firmato_su_carta),
// con l'accesso di chi ha collegato l'assistente: stessi permessi, stessi controlli.
import { type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { type KeyCtx, type ToolDef, ToolError, resolveCompany, UUID_RE, str, num } from "./lib.ts";
import { clienteUtente, funzioneInterna, preventivoDa, URL_APP } from "./aziendaTools.ts";
import { intestatarioPreventivo, pulisci } from "./clientiTools.ts";

const APERTI = ["bozza", "inviata", "scaduta"];
const MIME: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png" };

async function testata(admin: SupabaseClient, companyId: string, id: string) {
  const { data, error } = await admin.from("quotes")
    .select("id, status, source, deleted_at, title, client_name, client_email, subtotal, vat_amount, total, discount_percent")
    .eq("id", id).eq("company_id", companyId).maybeSingle();
  if (error || !data) throw new ToolError("Preventivo non leggibile: riprova.");
  const q = data as { id: string; status: string; source: string | null; deleted_at: string | null; title: string | null;
    client_name: string | null; client_email: string | null; subtotal: number | null; vat_amount: number | null; total: number | null; discount_percent: number | null };
  if (q.deleted_at) throw new ToolError("Il preventivo è nel cestino.");
  return q;
}

function soloClassico(q: { source: string | null }) {
  if ((q.source ?? "").startsWith("modulo:")) {
    throw new ToolError("Questo preventivo viene da un preventivatore specializzato: si modifica e si firma da lì (dettaglio_preventivo_intervento, oppure dall'app).");
  }
}

export const PREVENTIVO_TOOLS: ToolDef[] = [
  {
    name: "modifica_preventivo",
    description: "Cambia la testata di un preventivo classico ancora aperto: titolo, descrizione, note per il cliente, note interne, sconto globale in percentuale, giorni di validità, modalità di pagamento, indirizzo dei lavori, intestatario (cliente o contatto). I totali si ricalcolano da soli. Per le voci usa modifica_voci_preventivo. Mostra le modifiche e chiedi conferma.",
    scope: "quotes:write",
    conferma: true,
    inputSchema: {
      type: "object",
      properties: {
        company: { type: "string" }, preventivo: { type: "string", description: "Numero o UUID" },
        titolo: { type: "string" }, descrizione: { type: "string" },
        note: { type: "string", description: "Note che il cliente legge sul documento" },
        note_interne: { type: "string" },
        sconto_percentuale: { type: "number", minimum: 0, maximum: 100, description: "Sconto sull'intero preventivo; 0 lo toglie" },
        validita_giorni: { type: "integer", minimum: 1, maximum: 365 },
        pagamento: { type: "string", description: "Modalità di pagamento, a parole" },
        indirizzo_lavori: { type: "string" },
        cliente_nome: { type: "string", description: "Nuovo intestatario: se è in anagrafica o nel CRM lo collega, altrimenti crea il contatto" },
        cliente_email: { type: "string" }, cliente_telefono: { type: "string" },
        cliente_id: { type: "string" }, contatto_id: { type: "string" },
      },
      required: ["preventivo"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const az = await resolveCompany(admin, ctx, args);
      const p = await preventivoDa(admin, az.id, args.preventivo);
      const q = await testata(admin, az.id, p.id);
      soloClassico(q);
      if (!APERTI.includes(q.status)) {
        throw new ToolError(`Il preventivo è «${q.status}»: è già un contratto e non si ritocca. Per un lavoro in più aggiungi un lavoro extra dalla commessa.`);
      }
      const cambi: Record<string, unknown> = {};
      const testo = (chiave: string, colonna: string, massimo: number) => {
        if (args[chiave] === undefined) return;
        cambi[colonna] = pulisci(args[chiave], massimo);
      };
      testo("titolo", "title", 300); testo("descrizione", "description", 4000); testo("note", "notes", 4000);
      testo("note_interne", "internal_notes", 4000); testo("pagamento", "payment_method", 300); testo("indirizzo_lavori", "indirizzo_lavori", 300);
      if (args.titolo !== undefined && !cambi.title) throw new ToolError("Il titolo non può restare vuoto.");
      const sconto = num(args.sconto_percentuale);
      if (sconto != null) {
        if (sconto < 0 || sconto > 100) throw new ToolError("Lo sconto è una percentuale tra 0 e 100.");
        cambi.discount_percent = sconto;
      }
      const giorni = num(args.validita_giorni);
      if (giorni != null) {
        if (!Number.isInteger(giorni) || giorni < 1 || giorni > 365) throw new ToolError("La validità va da 1 a 365 giorni.");
        cambi.validity_days = giorni;
      }
      let intestatario: string | null = null;
      if (str(args.cliente_nome) || str(args.cliente_id) || str(args.contatto_id)) {
        const a = await intestatarioPreventivo(admin, az.id, {
          cliente_id: str(args.cliente_id), contatto_id: str(args.contatto_id),
          nome: str(args.cliente_nome) ?? q.client_name ?? "", email: str(args.cliente_email), telefono: str(args.cliente_telefono),
        });
        cambi.customer_id = a.customer_id; cambi.contact_id = a.contact_id;
        if (str(args.cliente_nome)) cambi.client_name = pulisci(args.cliente_nome, 200);
        if (str(args.cliente_email)) cambi.client_email = pulisci(args.cliente_email, 255)?.toLowerCase();
        if (str(args.cliente_telefono)) cambi.client_phone = pulisci(args.cliente_telefono, 40);
        intestatario = a.nota;
      }
      if (!Object.keys(cambi).length) throw new ToolError("Non hai indicato niente da cambiare.");
      // Con l'accesso dell'utente: valgono i suoi permessi e i controlli del gestionale ricalcolano i totali.
      const { data, error } = await clienteUtente(ctx).from("quotes").update(cambi as never)
        .eq("id", p.id).eq("company_id", az.id).in("status", APERTI).select("id");
      if (error) throw new ToolError(error.message);
      if (!data?.length) throw new ToolError("Preventivo non modificato: non hai il permesso, oppure nel frattempo è stato firmato.");
      const dopo = await testata(admin, az.id, p.id);
      return {
        modificato: true, preventivo: p.quote_number, campi: Object.keys(cambi).length,
        totali: { imponibile: dopo.subtotal, iva: dopo.vat_amount, totale: dopo.total, sconto_percentuale: dopo.discount_percent },
        ...(intestatario ? { intestatario } : {}),
        apri: `${URL_APP}/azienda/marketing/preventivi/${p.id}`,
      };
    },
  },
  {
    name: "accetta_preventivo_firmato",
    description: "Registra che il cliente ha FIRMATO il preventivo su carta: il preventivo diventa accettato, cioè il contratto, e da lì si può trasformare in commessa. Serve la scansione o la foto del documento firmato: caricala prima con link_caricamento o carica_file_dalla_chat (tipo contratto_firmato, con il preventivo). Senza documento firmato non si accetta niente: non usare questo strumento sulla parola. Mostra preventivo, data e firmatario e chiedi conferma.",
    scope: "quotes:write",
    conferma: true,
    inputSchema: {
      type: "object",
      properties: {
        company: { type: "string" }, preventivo: { type: "string", description: "Numero o UUID" },
        scansione: { type: "string", description: "Percorso restituito dal caricamento con tipo contratto_firmato" },
        firmato_il: { type: "string", description: "Giorno della firma, YYYY-MM-DD (non nel futuro)" },
        firmatario: { type: "string", description: "Nome di chi ha firmato" },
      },
      required: ["preventivo", "scansione", "firmato_il", "firmatario"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const az = await resolveCompany(admin, ctx, args);
      const p = await preventivoDa(admin, az.id, args.preventivo);
      const giorno = str(args.firmato_il) ?? "";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(giorno)) throw new ToolError("Il giorno della firma va scritto come YYYY-MM-DD.");
      const scansione = str(args.scansione) ?? "";
      if (!scansione.startsWith(`${az.id}/contratti-carta/${p.id}/`) || scansione.includes("..")) {
        throw new ToolError("Scansione non valida: caricala con tipo contratto_firmato indicando questo preventivo, e usa il percorso restituito.");
      }
      const nomeFile = scansione.slice(scansione.lastIndexOf("/") + 1).replace(/^\d+-/, "");
      const mime = MIME[nomeFile.split(".").pop()?.toLowerCase() ?? ""] ?? "application/pdf";
      const { data, error } = await clienteUtente(ctx).rpc("preventivo_firmato_su_carta", {
        p_quote: p.id, p_path: scansione, p_nome: nomeFile, p_mime: mime,
        p_firmato_il: giorno, p_firmatario: pulisci(args.firmatario, 200) ?? "", p_solo_verifica: false,
      });
      // I messaggi di questa funzione sono già scritti per l'utente.
      if (error) throw new ToolError(error.message);
      return {
        accettato: true, preventivo: p.quote_number, stato: (data as { status?: string } | null)?.status ?? "accettata",
        firmato_il: giorno, nota: "Il preventivo firmato è il contratto. Ora puoi usare trasforma_preventivo_in_commessa.",
        apri: `${URL_APP}/azienda/marketing/preventivi/${p.id}`,
      };
    },
  },
  {
    name: "bozza_email_preventivo_classico",
    description: "Prepara in Posta → Bozze un'email per il cliente con il PDF del preventivo classico allegato. NON invia niente: l'utente la rilegge e la manda dall'app. Usa caselle_email_personali per scegliere il mittente. Per i preventivi dei moduli specializzati usa bozza_email_preventivo.",
    scope: "quotes:write",
    conferma: true,
    inputSchema: {
      type: "object",
      properties: {
        company: { type: "string" }, preventivo: { type: "string", description: "Numero o UUID" },
        casella_id: { type: "string", description: "Da caselle_email_personali" },
        destinatario: { type: "string", description: "Se manca, l'email del cliente sul preventivo" },
        oggetto: { type: "string", maxLength: 200 }, testo: { type: "string", maxLength: 20000 },
      },
      required: ["preventivo", "casella_id", "oggetto", "testo"],
      additionalProperties: false,
    },
    handler: async (admin, ctx: KeyCtx, args) => {
      const az = await resolveCompany(admin, ctx, args);
      const p = await preventivoDa(admin, az.id, args.preventivo);
      soloClassico(await testata(admin, az.id, p.id));
      const db = clienteUtente(ctx);
      const a = (str(args.destinatario) ?? p.client_email ?? "").trim();
      const oggetto = (str(args.oggetto) ?? "").trim(), corpo = (str(args.testo) ?? "").trim();
      if (!/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(a)) throw new ToolError("Manca un indirizzo email valido: il preventivo non ne ha uno, indicalo in «destinatario».");
      if (!oggetto || !corpo || /[\r\n\0]/.test(a + oggetto) || corpo.includes("\0")) throw new ToolError("Controlla oggetto e testo dell'email.");
      const casella = str(args.casella_id) ?? "";
      if (!UUID_RE.test(casella)) throw new ToolError("casella_id non valido: prendilo da caselle_email_personali.");
      const { data: account, error: errCasella } = await db.from("v_email_oauth_connections_meta")
        .select("id,email_address").eq("company_id", az.id).eq("user_id", ctx.created_by).eq("status", "active").eq("id", casella).maybeSingle();
      if (errCasella || !account) throw new ToolError("Casella non attiva o non tua: scegline una da caselle_email_personali.");
      const mittente = account as { id: string; email_address: string };

      const pdf = await funzioneInterna("generate-quote-pdf", { quote_id: p.id, per_utente: ctx.created_by });
      const indirizzo = str(pdf.signed_url);
      if (!indirizzo) throw new ToolError("PDF del preventivo non disponibile: nessuna bozza creata.");
      const risposta = await fetch(new URL(indirizzo), { signal: AbortSignal.timeout(30_000) }).catch(() => null);
      if (!risposta?.ok) throw new ToolError("PDF del preventivo non scaricabile: nessuna bozza creata.");
      const bytes = new Uint8Array(await risposta.arrayBuffer());
      if (bytes.length < 100 || bytes.length > 20 * 1024 * 1024) throw new ToolError("PDF del preventivo non valido: nessuna bozza creata.");

      const filename = `preventivo-${p.quote_number.replace(/[^A-Za-z0-9._-]+/g, "-")}.pdf`;
      const path = `${ctx.created_by}/tmp/${crypto.randomUUID()}-${filename}`;
      const cartella = db.storage.from("email-attachments");
      const file = await cartella.upload(path, bytes, { contentType: "application/pdf", upsert: false });
      if (file.error) throw new ToolError("Allegato non salvato: nessuna bozza creata.");
      const html = corpo.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
        .split(/\r?\n/).map((riga) => "<p>" + (riga || "<br/>") + "</p>").join("");
      const id = crypto.randomUUID();
      const { data: bozza, error } = await db.from("email_outbox").insert({
        id, user_id: ctx.created_by, company_id: az.id, oauth_connection_id: mittente.id,
        to_emails: [a], cc_emails: [], bcc_emails: [], subject: oggetto, body_text: corpo, body_html: html,
        attachments: [{ filename, size: bytes.length, mime: "application/pdf", storage_path: path }],
        status: "draft",
      } as never).select("id").single();
      if (error || (bozza as { id?: string } | null)?.id !== id) {
        // Un timeout non prova che l'inserimento sia fallito: non si toglie il PDF a una bozza già salvata.
        const controllo = await db.from("email_outbox").select("id").eq("id", id).eq("company_id", az.id).eq("user_id", ctx.created_by).maybeSingle();
        if (controllo.error || !controllo.data) {
          if (!controllo.error) await cartella.remove([path]);
          throw new ToolError("Bozza non salvata: controlla Posta → Bozze prima di riprovare.");
        }
      }
      return {
        bozza_id: id, stato: "bozza", inviata: false, preventivo: p.quote_number,
        mittente: mittente.email_address, destinatario: a, allegato: filename,
        nota: "La bozza è in Posta → Bozze: l'utente la rilegge e la invia dall'app.",
      };
    },
  },
];
