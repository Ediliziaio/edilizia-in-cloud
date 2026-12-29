/**
 * importa-fattura-attiva-xml
 *
 * Registra una fattura EMESSA a partire dal suo XML FatturaPA, per le aziende
 * che fatturano su un provider esterno (Aruba, ...) senza collegare le API.
 * Le ricevute hanno gia' la loro strada (ricevi-sdi): qui si trattano solo le
 * emesse, che finiscono su invoices + invoice_lines — la stessa tabella in cui
 * scrive billing-import, cosi' ricavi e registro IVA restano una cosa sola.
 *
 * Due paletti, perche' qui si tocca il fatturato:
 *
 *   1. La direzione viene RICONTROLLATA dal server. Il browser propone, ma se
 *      la partita IVA del cedente non e' quella dell'azienda la richiesta viene
 *      respinta: una fattura di un fornitore non deve poter diventare un ricavo.
 *
 *   2. Non si sovrascrive MAI una fattura di altra provenienza. Se esiste gia'
 *      lo stesso numero emesso nativamente dalla piattaforma, si segnala il
 *      conflitto e non si tocca nulla: la numerazione e' materia fiscale.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { LettoreXmlMinimo } from "../_shared/xmlMinimo.ts";
import { getCorsHeaders } from "../_shared/headers.ts";
import { canAccessCompany } from "../_shared/effectiveCompany.ts";
import { ruoliNellAzienda } from "../_shared/amministraAzienda.ts";
import { isSuperAdminEmailAllowed } from "../_shared/auth.ts";
// Il lettore e' condiviso e testato: quello che gira qui e' esattamente il
// codice verificato dai test, non una copia parallela.
import { avvisoRate, leggiFatturaPA, normalizzaPiva, progressivoSerieNumero, type FatturaLetta } from "../_shared/fatturapaReader.ts";
import { base64ToBytes } from "../_shared/base64.ts";
import { fileOriginale, xmlDaFile } from "../_shared/ricevuteOpenapi.ts";
import { archiviaOriginaleEmessa, originaleCorrispondeAllaFattura, scartaOriginaleNonCollegato } from "../_shared/originaleFatturaEmessa.ts";

const PROVIDER = "xml_import";

function datiFiscaliCorrispondono(archiviata: Record<string, unknown>, letta: FatturaLetta): boolean {
  const atteso = letta.riepilogoIva ?? [];
  const salvato = archiviata.external_tax_summary;
  const tipoSalvato = archiviata.external_document_type;
  if (tipoSalvato != null && tipoSalvato !== letta.tipoDocumentoSdi) return false;
  if (archiviata.external_xml_body_index == null && (salvato == null || (Array.isArray(salvato) && salvato.length === 0))) {
    // Le storiche a corpo unico possono essere prive del riepilogo. Un regime
    // diverso dall'IVA immediata deve risultare anche nella testata archiviata.
    return atteso.every((r) => r.esigibilita === "I");
  }
  return tipoSalvato === letta.tipoDocumentoSdi && Array.isArray(salvato) && salvato.length === atteso.length
    && salvato.every((r, i) => r && typeof r === "object"
      && r.aliquota === atteso[i].aliquota && r.natura === atteso[i].natura
      && r.imponibile === atteso[i].imponibile && r.imposta === atteso[i].imposta && r.esigibilita === atteso[i].esigibilita);
}

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

// ─── Handler ────────────────────────────────────────────────────────────────

Deno.serve(async (req) => {
  const cors = { ...getCorsHeaders(req), "Access-Control-Allow-Methods": "POST, OPTIONS" };
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });

  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });

  try {
    const token = req.headers.get("Authorization")?.replace("Bearer ", "") ?? "";
    if (!token) return json({ error: "Autenticazione richiesta" }, 401);

    const lettore = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user } } = await lettore.auth.getUser(token);
    if (!user) return json({ error: "Non autorizzato" }, 401);

    const corpo = await req.json();
    const company_id = typeof corpo.company_id === "string" ? corpo.company_id : "";
    let xml_content = typeof corpo.xml_content === "string" ? corpo.xml_content : "";
    const base64 = typeof corpo.originale_base64 === "string" ? corpo.originale_base64 : "";
    if ((!xml_content && !base64) || !company_id) return json({ error: "XML o file originale e company_id richiesti" }, 400);
    if (xml_content.length > 20 * 1024 * 1024 || base64.length > 28 * 1024 * 1024) return json({ error: "File originale troppo grande (massimo 20 MB)." }, 413);

    // L'utente deve avere accesso all'azienda: qui si scrive sul fatturato.
    // Si usa l'helper condiviso perche' i modi legittimi sono piu' d'uno
    // (super_admin, azienda primaria, impersonation attiva).
    if (!(await canAccessCompany(supabase, user.id, company_id))) {
      return json({ error: "Accesso negato a questa azienda" }, 403);
    }
    const ruoliQui = await ruoliNellAzienda(supabase,user.id,company_id);
    const amministratore = ruoliQui.includes("company_admin") || (ruoliQui.includes("super_admin") && isSuperAdminEmailAllowed(user.email));
    if (!amministratore) {
      const { data: permessi } = await supabase.from("staff_permissions").select("can_view_billing, can_manage_payments")
        .eq("company_id",company_id).eq("user_id",user.id).maybeSingle();
      if (!ruoliQui.some(r => ["company_staff","salesperson"].includes(r)) || !permessi?.can_view_billing || !permessi.can_manage_payments) {
        return json({ error:"Non hai il permesso di importare fatture per questa azienda." },403);
      }
    }

    // Il contenuto si ricava dal file, non si crede al testo dichiarato dal browser.
    let originale: Uint8Array;
    if (base64) {
      let dati: Uint8Array;
      try { dati = base64ToBytes(base64); } catch { return json({ error: "File originale non leggibile." }, 422); }
      if (dati.length > 20 * 1024 * 1024) return json({ error: "File originale troppo grande (massimo 20 MB)." }, 413);
      const xml = xmlDaFile(dati);
      if (!xml) return json({ error: "Il file originale non contiene una fattura elettronica leggibile." }, 422);
      xml_content = xml;
      originale = fileOriginale(dati);
    } else {
      const encoding = xml_content.match(/<\?xml[^?]*encoding\s*=\s*["']([^"']+)["']/i)?.[1];
      if (encoding && !/^(UTF-?8|US-ASCII)$/i.test(encoding)) {
        return json({ error: "Per conservare correttamente questa codifica, carica il file XML originale dalla pagina Importa XML, non il solo testo." }, 422);
      }
      originale = new TextEncoder().encode(xml_content);
      if (originale.length > 20 * 1024 * 1024) return json({ error: "File originale troppo grande (massimo 20 MB)." }, 413);
    }

    // deno_dom soddisfa l'interfaccia strutturalmente; il cast serve solo a
    // togliere di mezzo la differenza fra i tipi delle due implementazioni.
    const parser = new LettoreXmlMinimo();
    let documentoXml;
    try { documentoXml = parser.parseFromString(String(xml_content), "text/xml"); }
    catch { return json({ error: "XML non leggibile come fattura elettronica." }, 422); }
    const numeroCorpi = documentoXml?.getElementsByTagName("FatturaElettronicaBody").length ?? 0;
    if (numeroCorpi < 1 || numeroCorpi > 100) return json({ error: "Il file deve contenere da 1 a 100 fatture leggibili." }, 422);
    const parserDocumento = { parseFromString: () => documentoXml };
    const corpi = Array.from({ length: numeroCorpi }, (_, i) =>
      leggiFatturaPA(xml_content, parserDocumento, i, { convalidaDatiFiscali: true }));
    if (corpi.some((f) => !f)) return json({ error: "Uno dei documenti XML contiene dati fiscali mancanti o non validi: nessuna fattura è stata importata." }, 422);
    const fatture = corpi.filter((f): f is NonNullable<typeof f> => f !== null);
    const fattura = fatture[0];

    // PALETTO 1 — la direzione la stabilisce il server.
    const { data: azienda } = await supabase
      .from("companies").select("vat_number, name").eq("id", company_id).maybeSingle();
    const pivaAzienda = normalizzaPiva(azienda?.vat_number);
    if (!pivaAzienda) {
      return json({ error: "Partita IVA dell'azienda non configurata: impossibile stabilire se la fattura e' emessa o ricevuta." }, 422);
    }
    if (fattura.cedentePiva !== pivaAzienda) {
      return json({
        error: `Non e' una fattura emessa da ${azienda?.name ?? "questa azienda"}: il cedente e' ${fattura.cedentePiva}. Se l'hai ricevuta importala tra le fatture ricevute.`,
      }, 422);
    }

    // Ogni corpo è un documento distinto. L'originale viene conservato una
    // sola volta; tutte le testate e righe sono salvate nella stessa transazione.
    if (fatture.some((f) => f.cedentePiva !== pivaAzienda)) {
      return json({ error: "Tutti i documenti devono appartenere all'azienda." }, 422);
    }
    // Un retry può essere dichiarato completo solo dopo confronto di file e righe.
    const esistenti: Array<{ id: string; riferimento: string; righe: string[] }> = [];
    for (const [indice, f] of fatture.entries()) {
      const { data: gia, error } = await lettore.from("invoices").select("*")
        .eq("company_id", company_id).eq("external_provider", PROVIDER).eq("document_type", f.documentType)
        .in("external_id", [`${f.documentType}|${f.numero}|${f.data}`, `${f.numero}|${f.data}`]).maybeSingle();
      if (error) return json({ error: "Impossibile verificare le fatture già importate." }, 500);
      if (!gia) continue;
      if (gia.deleted_at) return json({ error: "Una fattura è nel cestino: verifica prima di importare." }, 409);
      const righe: Array<Record<string, unknown> & { id: string }> = [];
      let ultimaRiga: string | undefined;
      // PostgREST può restituire meno del limite richiesto. Solo la pagina
      // vuota esaurisce le righe, anche con db-max-rows inferiore a 500.
      while (righe.length <= f.righe.length) {
        let query = lettore.from("invoice_lines").select("*").eq("invoice_id", gia.id).order("id").limit(500);
        if (ultimaRiga) query = query.gt("id", ultimaRiga);
        const { data: pagina, error: erroreRighe } = await query;
        if (erroreRighe || !pagina) return json({ error: "Impossibile verificare le righe già importate." }, 500);
        if (pagina.length === 0) break;
        righe.push(...pagina);
        ultimaRiga = pagina[pagina.length - 1].id;
      }
      if (!originaleCorrispondeAllaFattura(gia, f, righe, Boolean(gia.external_xml_url)) || !datiFiscaliCorrispondono(gia, f)) return json({ error: "La fattura già presente richiede verifica: i dati fiscali o le righe non coincidono." }, 409);
      if (!gia.external_xml_url) {
        // I soli dati fiscali e le righe non provano che questo file fosse
        // l'originale: causali, allegati o altri elementi potrebbero differire.
        return json({ error: "La fattura esiste senza il file originale. Non è possibile verificare che questo sia il suo originale: controlla i documenti prima di procedere." }, 409);
      }
      if (gia.external_xml_body_index == null ? fatture.length > 1 : gia.external_xml_body_index !== indice) {
        return json({ error: "Posizione del documento nel file non verificabile: controlla l'originale." }, 409);
      }
      const riferimento = String(gia.external_xml_url), prefisso = `fatture-xml/${company_id}/`;
      if (!riferimento.startsWith(prefisso) || riferimento.split("/").some((parte) => !parte || parte === "." || parte === "..") || /[\\?#%]/.test(riferimento)) return json({ error: "Originale archiviato non verificabile." }, 409);
      esistenti.push({ id: gia.id, riferimento, righe: righe.map((r) => r.id) });
    }
    if (esistenti.length > 0) {
      if (esistenti.length !== fatture.length || new Set(esistenti.map((f) => f.riferimento)).size !== 1) {
        return json({ error: "Il lotto non corrisponde a un unico originale verificabile." }, 409);
      }
      const riferimento = esistenti[0].riferimento;
      const { data: completo, error: erroreVerifica } = await supabase.rpc("importa_xml_emessa_originale_completo", {
        p_actor: user.id, p_company: company_id, p_riferimento: riferimento,
        p_fatture: esistenti.map((f) => f.id), p_righe: esistenti.flatMap((f) => f.righe),
      });
      if (erroreVerifica) return json({ error: "Verifica dell'originale non disponibile." }, 503);
      if (completo !== true) return json({ error: "Il lotto non corrisponde a un unico originale verificabile." }, 409);
      const { data: file, error: erroreFile } = await lettore.storage.from("fatture-xml").download(riferimento.slice("fatture-xml/".length));
      if (erroreFile || !file) return json({ error: "Impossibile leggere l'originale archiviato." }, 503);
      const precedente = new Uint8Array(await file.arrayBuffer());
      if (precedente.length !== originale.length || !precedente.every((byte, i) => byte === originale[i])) return json({ error: "Stesso numero e data, ma il file è diverso: verifica i documenti." }, 409);
      return json({ success: true, duplicate: true, id: esistenti[0].id, ids: esistenti.map((f) => f.id) });
    }
    const riferimentoOriginale = await archiviaOriginaleEmessa(supabase, company_id, originale, base64 ? corpo.nome_originale : undefined);
    const documenti = fatture.map((f, indice) => ({
      documento: {
        company_id, document_type: f.documentType, status: "issued", invoice_number: f.numero,
        progressive_number: progressivoSerieNumero(f.numero, f.data), client_id: null,
        client_company_name: f.cliente.nome, client_vat_number: f.cliente.piva,
        client_fiscal_code: f.cliente.cf, client_address: f.cliente.indirizzo,
        client_city: f.cliente.citta, client_zip: f.cliente.cap, client_country: f.cliente.paese,
        client_pec: f.cliente.pec, client_sdi_code: f.cliente.sdi, issue_date: f.data,
        due_date: f.scadenza, subtotal: f.imponibile, tax_amount: f.imposta, total: f.totale,
        paid_amount: 0, payment_method: f.modalitaPagamento, bank_iban: f.iban,
        piano_pagamento: f.rate.length ? f.rate : null, condizioni_pagamento: f.condizioniPagamento,
        notes: "Importata da XML del provider esterno.", external_provider: PROVIDER,
        external_id: `${f.documentType}|${f.numero}|${f.data}`, external_xml_url: riferimentoOriginale, external_xml_body_index: indice,
        external_document_type: f.tipoDocumentoSdi, external_tax_summary: f.riepilogoIva,
        last_synced_at: new Date().toISOString(),
      },
      righe: f.righe,
    }));
    // user.id deriva esclusivamente da auth.getUser(token), verificato sopra.
    const { data: ids, error: erroreImport } = await supabase.rpc("importa_xml_emessa_atomica", {
      p_actor: user.id, p_company: company_id, p_corpi: documenti,
    });
    if (erroreImport || !Array.isArray(ids) || ids.length !== fatture.length) {
      // Su una risposta persa non sappiamo se il database abbia già concluso:
      // conserviamo il file per non cancellare l'originale di una fattura creata.
      if (erroreImport?.code && /^[0-9][0-9A-Z]{4}$/.test(erroreImport.code)) {
        await scartaOriginaleNonCollegato(supabase, riferimentoOriginale);
        if (erroreImport.code === "42501") return json({ error: "Non hai il permesso di importare fatture per questa azienda." }, 403);
        return json({ error: erroreImport.code === "23505"
          ? "Un numero di fattura è già presente: verifica i documenti prima di importare. Nessuna fattura è stata creata."
          : "Importazione non riuscita: nessuna fattura è stata creata." }, erroreImport.code === "23505" ? 409 : 500);
      }
      return json({ error: "Esito dell'importazione non confermato. Verifica le fatture prima di riprovare." }, 503);
    }
    let clientiDaVerificare = false;
    let primoCliente: { anagrafica_id?: string | null; cliente_operativo_mancante?: boolean } | null = null;
    for (const id of ids) {
      const { data: cliente, error } = await supabase.rpc("riconcilia_cliente_emessa_importata", {
        p_company_id: company_id, p_invoice_id: id, p_apply: true,
      });
      if (error || cliente?.status !== "ok") clientiDaVerificare = true;
      if (id === ids[0] && cliente?.status === "ok") primoCliente = cliente;
    }
    // Note di credito: il database collega solo la corrispondenza certa (cliente, numero, data, una sola fattura).
    // Il documento è già salvato: qui un errore lascia la nota da collegare a mano, non annulla l'importazione.
    // Col token dell'utente, così valgono i suoi permessi e resta scritto chi ha collegato.
    const noteDaCollegare: string[] = [];
    for (const [indice, f] of fatture.entries()) {
      if (f.documentType !== "credit_note") continue;
      let esito: string | undefined;
      try {
        const { data, error } = await lettore.rpc("nota_emessa_da_xml", { p_nota: ids[indice], p_riferimenti: f.fattureCollegate ?? [] });
        if (error) console.warn("[importa-fattura-attiva-xml] collegamento nota:", error.code ?? "", error.message);
        else esito = data?.esito;
      } catch (e) {
        console.warn("[importa-fattura-attiva-xml] collegamento nota:", e instanceof Error ? e.message : "errore");
      }
      if (esito !== "collegata" && esito !== "gia_collegata") noteDaCollegare.push(f.numero);
    }
    const avvisi = fatture.map(avvisoRate).filter(Boolean);
    if (noteDaCollegare.length) avvisi.push(`Nota di credito ${noteDaCollegare.join(", ")}: scegli dal dettaglio quale fattura storna.`);
    if (clientiDaVerificare) avvisi.push("Anagrafica cliente da verificare dal dettaglio.");
    return json({ success: true, id: ids[0], ids, numero: fattura.numero, totale: fattura.totale,
      anagrafica_id: primoCliente?.anagrafica_id ?? null,
      cliente_operativo_mancante: primoCliente?.cliente_operativo_mancante ?? true,
      ...(avvisi.length ? { warning: avvisi.join(" ") } : {}),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Errore interno";
    console.error("[importa-fattura-attiva-xml]", message);
    return json({ error: message }, 500);
  }
});
