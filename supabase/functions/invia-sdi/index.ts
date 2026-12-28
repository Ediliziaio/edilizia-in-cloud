import { planBlock } from "../_shared/freePlan.ts";
import { riscontroInvioXml } from "../_shared/riscontroInvioXml.ts";
import { erroriFatturaRiferimento } from "../_shared/fatturaRiferimento.ts";
import { validateCodiceFiscale } from "../_shared/italianFiscalValidation.ts";
import { puoGestireDocumento } from "../_shared/permessoDocumentoFiscale.ts";
import { authorizeFiscalDocumentAction } from "../_shared/authorizationBilling.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { verifyCompanyAccess } from "../_shared/companyAuth.ts";
import { getCorsHeaders } from "../_shared/headers.ts";
import { leggiImpostazionePiattaforma } from "../_shared/getPlatformSetting.ts";
import { controlliFatturaSdi, type ContestoControlliPa } from "../_shared/controlliFatturaSdi.ts";
import { leggiSchedeFiscali, schedaPerConfronto } from "../_shared/schedaFiscale.ts";
import { TIPI_SENZA_SDI, generateXML } from "../_shared/generateXML.ts";
import { allegatiPerInvioSdi } from "../_shared/allegatiSdi.ts";
import { datiReaMancanti } from "../_shared/datiSocietari.ts";
import { utf8ToBase64 } from "../_shared/base64.ts";
import { checkPaymentMethod, PAYMENT_METHOD_REQUIRED_MESSAGE } from "../_shared/requirePaymentMethod.ts";
import { valutaPreInvio, claimDocumentoPerInvio, contenutoInvariatoDopoClaim, rilasciaClaimInvio, invioManuale, firmaPaACaricoNostro, statoDopoInvio } from "../_shared/sdiInvioGuard.ts";
import { registraTentativo, aggiornaTentativo, sha256, type RecuperoDb } from "../_shared/recuperoInvioSdi.ts";

/** Validate Italian P.IVA (11 digits, with Luhn-like check) */
function isValidPartitaIva(piva: string | null | undefined): boolean {
  if (!piva) return false;
  const p = piva.replace(/\s/g, "");
  if (!/^\d{11}$/.test(p)) return false;
  let s = 0;
  for (let i = 0; i < 10; i++) {
    const d = parseInt(p[i]);
    if (i % 2 === 0) {
      s += d;
    } else {
      const x = d * 2;
      s += x > 9 ? x - 9 : x;
    }
  }
  return (10 - (s % 10)) % 10 === parseInt(p[10]);
}

// generateXML, helpers e costanti importate da _shared/generateXML.ts.
// Le note pubbliche del documento sono incluse nelle Causale XML (parità PDF/SDI).

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: getCorsHeaders(req) });

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );

  // Claim atomico anti doppio invio (bug #1): se l'invio fallisce DOPO il claim,
  // questi servono a ripristinare lo stato precedente del documento.
  let claimPrevStato: string | null = null;
  let claimedDocId: string | null = null;
  let invioAccettato: string | null = null;
  let claimedCompanyId: string | null = null;
  let tentativoId: string | null = null;
  let invioPossibile = false;
  const dbRecupero = supabase as unknown as RecuperoDb;

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Non autorizzato" }), { status: 401, headers: getCorsHeaders(req) });
    }

    const token = authHeader.replace("Bearer ", "");
    const { data: { user }, error: authErr } = await supabase.auth.getUser(token);
    if (authErr || !user) {
      return new Response(JSON.stringify({ error: "Non autorizzato" }), { status: 401, headers: getCorsHeaders(req) });
    }
    const userId = user.id;

    const { documento_id, sandbox: sandboxReq } = await req.json();
    if (!documento_id) {
      return new Response(JSON.stringify({ error: "documento_id obbligatorio" }), { status: 400, headers: getCorsHeaders(req) });
    }

    // Modalità sandbox (collaudo SDI di prova): SOLO super_admin. Usa il canale
    // openapi di test (test.invoice.openapi.com) + token dedicato e salta il gate
    // pagamento — l'invio di prova è gratuito e NON deve poter bypassare il gate
    // reale delle aziende. Se un non-super_admin passa sandbox:true viene ignorato
    // e si procede in modalità normale (prod + gate attivo).
    let isSandbox = false;
    if (sandboxReq === true) {
      const { data: saRole } = await supabase
        .from("user_roles").select("role")
        .eq("user_id", userId).eq("role", "super_admin").maybeSingle();
      isSandbox = !!saRole;
    }

    // Load document
    const { data: doc, error: docErr } = await supabase
      .from("documenti_fiscali").select("*").eq("id", documento_id).single();
    if (docErr || !doc) {
      return new Response(JSON.stringify({ error: "Documento non trovato" }), { status: 404, headers: getCorsHeaders(req) });
    }

    // Verify user belongs to this company
    try {
      await verifyCompanyAccess(supabase, userId, doc.company_id);
    } catch {
      return new Response(JSON.stringify({ error: "Non autorizzato: accesso negato a questo documento" }), { status: 403, headers: getCorsHeaders(req) });
    }

    const nativeSend = await puoGestireDocumento(token, doc.company_id, doc.tipo, req.headers.get("x-azienda-scheda"));
    if (!(await authorizeFiscalDocumentAction(token,doc.company_id,doc.id,"send",nativeSend,req.headers.get("x-azienda-scheda")))) {
      return new Response(JSON.stringify({ error: "Per inviare allo SDI serve il permesso «Fatturazione»." }), { status: 403, headers: getCorsHeaders(req) });
    }

    const blocked = await planBlock(supabase, doc.company_id, "sdi_live");
    if (blocked) return Response.json(blocked, {status:403, headers:getCorsHeaders(req)});
    // Gate "carta obbligatoria": l'invio della fattura elettronica a SDI ha un costo per documento.
    // In sandbox (collaudo super_admin) l'invio è gratuito → gate saltato.
    if (!isSandbox) {
      const pmCheck = await checkPaymentMethod(supabase, doc.company_id);
      if (!pmCheck.allowed) {
        return new Response(
          JSON.stringify({ error: pmCheck.message ?? PAYMENT_METHOD_REQUIRED_MESSAGE, code: "payment_method_required" }),
          { status: 402, headers: getCorsHeaders(req) },
        );
      }
    }

    // Verify stato — pre-check con messaggi chiari. La VERA guardia anti doppio
    // invio è il claim atomico più sotto. Accetta 'emessa' (primo invio) e
    // 'rifiutata'/'scartata' (reinvio dopo scarto SDI — bug #2), bloccando le
    // fatture già prese in carico/accettate dallo SDI.
    if (TIPI_SENZA_SDI.includes(doc.tipo)) {
      return new Response(JSON.stringify({ error: "Questo documento non si invia allo SDI." }), { status: 400, headers: getCorsHeaders(req) });
    }

    const preInvio = valutaPreInvio(doc);
    if (preInvio.ok === false) {
      return new Response(
        JSON.stringify({ error: preInvio.error, code: preInvio.code }),
        { status: preInvio.status, headers: getCorsHeaders(req) },
      );
    }

    // Load azienda
    const { data: azienda } = await supabase
      .from("anagrafica_azienda").select("*").eq("company_id", doc.company_id).single();
    if (!azienda) {
      return new Response(JSON.stringify({ error: "Anagrafica azienda non configurata" }), { status: 400, headers: getCorsHeaders(req) });
    }

    // Validate mandatory fiscal data before generating XML.
    // Contesto dei controlli PA (lotto 5): commesse collegate, cliente della commessa, ufficio
    // scelto. È un aiuto: se una lettura non riesce, restano i controlli sul solo documento.
    const contestoPa: ContestoControlliPa = {};
    try {
      const collegate = new Set<string>(doc.ordine_id ? [String(doc.ordine_id)] : []);
      const { data: link } = await supabase.from("fattura_ordine").select("ordine_id").eq("fattura_id", doc.id);
      for (const l of (link ?? []) as Array<{ ordine_id: string }>) collegate.add(String(l.ordine_id));
      contestoPa.commesseCollegate = [...collegate];
      if (doc.ordine_id) {
        const { data: ordine } = await supabase.from("orders").select("id, order_code, customer_id, company_id").eq("id", doc.ordine_id).maybeSingle();
        if (ordine && ordine.company_id === doc.company_id && ordine.customer_id) {
          const schede = await leggiSchedeFiscali(supabase, doc.company_id, ordine.customer_id).catch((e) => {
            console.warn("[invia-sdi] schede fiscali del cliente non lette:", e);
            return [];
          });
          const ana = schedaPerConfronto(schede, doc.anagrafica_id);
          contestoPa.commessa = { id: ordine.id, codice: ordine.order_code, anagrafica_id: ana?.id ?? null, cliente: ana?.ragione_sociale ?? null };
        }
      }
      if (doc.ufficio_pa_id) {
        const { data: uff } = await supabase.from("anagrafica_uffici_pa").select("id, anagrafica_id, codice_univoco_ufficio, descrizione, attivo, company_id")
          .eq("id", doc.ufficio_pa_id).maybeSingle();
        if (uff && uff.company_id === doc.company_id) contestoPa.ufficio = uff;
      }
    } catch (e) {
      console.warn("[invia-sdi] contesto dei controlli PA non letto:", e);
    }
    const validationErrors: string[] = controlliFatturaSdi(doc, azienda, contestoPa).filter(p => p.severity === "error").map(p => p.message);
    if (!azienda.partita_iva) {
      validationErrors.push("Partita IVA azienda mancante");
    } else if (!isValidPartitaIva(azienda.partita_iva)) {
      validationErrors.push(`Partita IVA azienda non valida: ${azienda.partita_iva}`);
    }
    if (!azienda.ragione_sociale) {
      validationErrors.push("Ragione sociale azienda mancante");
    }
    if (!azienda.regime_fiscale) {
      validationErrors.push("Regime fiscale azienda mancante (es. RF01)");
    }
    if (!azienda.indirizzo_via || !azienda.indirizzo_cap || !azienda.indirizzo_comune) {
      validationErrors.push("Indirizzo azienda incompleto (via, CAP, comune richiesti)");
    }
    // Società: numero REA (e per S.r.l./S.p.A. il capitale versato) vanno in
    // fattura, art. 2250 c.c. Lo SDI non lo controlla, la legge sì: fino al
    // 24/09/2026 la pagina Impostazioni non aveva nemmeno i campi per scriverli.
    validationErrors.push(...datiReaMancanti(azienda));

    const snap = doc.cliente_snapshot || {};
    const isPaCliente = snap.tipo_cliente === "PA";

    // Codice Univoco Ufficio della PA (6 caratteri): in controlliRiferimentiPa, come nell'editor.

    // Controlli fiscali condivisi: RF19, contributi e integrazioni estere. Anche l’archivio XML deve riuscire prima di trasmettere.

    // Un documento senza righe non e' trasmissibile: la FatturaPA vuole almeno
    // un DettaglioLinee, e lo SDI lo scarterebbe. Senza questo controllo la
    // fattura vuota partiva lo stesso, tornava "rifiutata" e bruciava il numero
    // (in produzione ci sono documenti inviati e rifiutati con zero righe).
    if (!Array.isArray(doc.righe) || doc.righe.length === 0) {
      validationErrors.push(
        "Il documento non ha righe: aggiungi almeno una voce prima di inviarlo allo SDI"
      );
    }

    // Aliquota IVA a zero SENZA Natura: lo SDI scarta la fattura (errore 00400 /
    // 00401). L'editor lo impedisce gia' — il pulsante "Emetti" resta disabilitato
    // — ma un documento puo' arrivare qui da altre strade (creazione da commessa
    // con un articolo esente, accettazione preventivo, chiamate dirette): meglio
    // fermarlo prima di bruciare il numero e prendersi lo scarto.
    (Array.isArray(doc.righe) ? doc.righe : []).forEach((r: any, i: number) => {
      const al = r?.aliquota_iva;
      const alZero = al !== undefined && al !== null && al !== "" && Number(al) === 0;
      if (alZero && !r?.natura_iva) {
        validationErrors.push(
          `Riga ${i + 1} con IVA 0% senza Natura: indica la natura (es. N2.2 non soggette, N4 esenti) o applica un'aliquota`
        );
      }
    });
    (Array.isArray(doc.riepilogo_iva) ? doc.riepilogo_iva : []).forEach((r: any) => {
      const al = r?.aliquota;
      const alZero = al !== undefined && al !== null && al !== "" && Number(al) === 0;
      if (alZero && !r?.natura) {
        validationErrors.push(
          "Riepilogo IVA con aliquota 0% senza Natura: lo SDI scarterebbe la fattura"
        );
      }
    });

    // Nelle integrazioni di acquisti dall'estero (TD17-19) il «cliente» del
    // documento è il fornitore estero: può non avere partita IVA (l'XML usa il
    // codice di riserva) e non ha un codice fiscale italiano.
    const fornitoreEstero = ["integrazione_servizi_estero", "integrazione_beni_ue", "integrazione_beni_extra_ue"].includes(doc.tipo);
    if (!snap.partita_iva && !snap.codice_fiscale && !fornitoreEstero) {
      validationErrors.push("Il cliente deve avere Partita IVA o Codice Fiscale");
    }
    // Indirizzo obbligatorio nello schema: senza, lo SDI scarta tutta la fattura.
    if (!String(snap.indirizzo_via || "").trim() || !String(snap.indirizzo_comune || "").trim()) {
      validationErrors.push("Indirizzo del cliente incompleto: servono via e comune");
    }
    if (String(snap.indirizzo_nazione || "IT").toUpperCase() === "IT" && !/^\d{5}$/.test(String(snap.indirizzo_cap || "").trim())) {
      validationErrors.push("CAP del cliente mancante o non valido: servono 5 cifre");
    }
    if (snap.partita_iva && !isValidPartitaIva(snap.partita_iva) && (snap.indirizzo_nazione || "IT") === "IT") {
      validationErrors.push(`Partita IVA cliente non valida: ${snap.partita_iva}`);
    }
    if (snap.codice_fiscale && !validateCodiceFiscale(snap.codice_fiscale).ok) {
      validationErrors.push(`Codice Fiscale cliente non valido: ${snap.codice_fiscale}`);
    }
    // Un privato non ha ragione sociale: si identifica con nome e cognome.
    if (!snap.ragione_sociale && !(String(snap.nome ?? "").trim() && String(snap.cognome ?? "").trim())) {
      validationErrors.push(
        snap.tipo_cliente === "B2C" && !snap.partita_iva
          ? "Cliente privato: servono nome e cognome"
          : "Ragione sociale cliente mancante",
      );
    }

    if (validationErrors.length > 0) {
      return new Response(
        JSON.stringify({ error: "Dati fiscali non validi", details: validationErrors }),
        { status: 422, headers: getCorsHeaders(req) }
      );
    }

    // ── Claim atomico anti doppio invio (bug #1) ──
    // Porta il documento da uno stato inviabile a 'in_invio' in modo ATOMICO
    // (RPC con SELECT ... FOR UPDATE). Solo il claim vincente prosegue alla POST:
    // due chiamate concorrenti (doppio click / retry / due tab) → l'altra riceve
    // claimed=false e abortisce qui SENZA inviare. Va PRIMA del ProgressivoInvio
    // così il "perdente" non consuma un progressivo né genera/trasmette XML.
    // Gli allegati scelti per l'invio (fattura_allegati): letti PRIMA del claim, così
    // un file mancante non lascia il documento «in invio» né consuma un progressivo.
    const allegatiInvio = await allegatiPerInvioSdi(supabase, doc.company_id, doc.id);
    if (allegatiInvio.errore) {
      return new Response(
        JSON.stringify({ error: allegatiInvio.errore, code: "allegati" }),
        { status: 422, headers: getCorsHeaders(req) },
      );
    }

    const claim = await claimDocumentoPerInvio(supabase, doc.id);
    if (!claim.claimed) {
      const esito = valutaPreInvio({
        stato: claim.currentStato,
        sdi_stato: doc.sdi_stato,
        sdi_id_trasmissione: doc.sdi_id_trasmissione,
      });
      const error = esito.ok === true ? "Invio già in corso o documento non più inviabile." : esito.error;
      const status = esito.ok === true ? 409 : esito.status;
      return new Response(
        JSON.stringify({ error, code: "claim_negato" }),
        { status, headers: getCorsHeaders(req) },
      );
    }
    claimPrevStato = claim.previousStato;
    claimedDocId = doc.id;
    claimedCompanyId = doc.company_id;

    // Il contenuto può cambiare durante i controlli precedenti al claim.
    // Ora è bloccato: non generare XML dalla fotografia precedente se differisce.
    const { data: bloccato, error: erroreRilettura } = await supabase.from("documenti_fiscali")
      .select("*").eq("id", doc.id).eq("company_id", doc.company_id).is("deleted_at", null).single();
    if (erroreRilettura || !bloccato) throw new Error("Verifica della fattura riservata non riuscita: nessun invio eseguito.");
    if (!contenutoInvariatoDopoClaim(doc, bloccato)) {
      await rilasciaClaimInvio(supabase, doc.id, claimPrevStato!);
      return new Response(JSON.stringify({ error: "La fattura è cambiata durante i controlli. Riaprila e verifica i dati prima di inviarla.", code: "documento_modificato" }),
        { status: 409, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } });
    }

    // Generate atomic ProgressivoInvio (unique per company)
    const { data: progressivoData, error: progErr } = await supabase
      .rpc("incrementa_progressivo_sdi", { p_company_id: doc.company_id });
    if (progErr || !progressivoData) {
      // Rilascia il claim: nessun invio è avvenuto, il documento deve restare inviabile.
      await rilasciaClaimInvio(supabase, doc.id, claimPrevStato!);
      return new Response(
        JSON.stringify({ error: "Impossibile generare ProgressivoInvio", details: progErr?.message }),
        { status: 500, headers: getCorsHeaders(req) }
      );
    }
    const progressivoInvio = progressivoData as string;

    // Nota di credito o di debito: la fattura che rettifica va nell'XML
    // (DatiFattureCollegate, art. 26 DPR 633/72). Prima non c'era mai.
    let docXml = doc;
    if ((doc.tipo === "nota_credito" || doc.tipo === "nota_debito") && doc.documento_correlato_id && !doc.fattura_riferimento?.numero) {
      const { data: originale, error: erroreOriginale } = await supabase.from("documenti_fiscali")
        .select("numero, data_emissione").eq("id", doc.documento_correlato_id).eq("company_id", doc.company_id).single();
      if (erroreOriginale) throw new Error("Impossibile verificare la fattura originaria della nota di credito");
      if (originale?.numero) docXml = { ...doc, fattura_collegata: { numero: originale.numero, data: originale.data_emissione } };
    }

    // Integrazione o autofattura: la fattura ricevuta che regolarizza.
    if (doc.fattura_ricevuta_id) {
      const { data: ricevuta, error: erroreRicevuta } = await supabase.from("fatture_ricevute")
        .select("numero_fattura, data_fattura").eq("id", doc.fattura_ricevuta_id).eq("company_id", doc.company_id).maybeSingle();
      if (erroreRicevuta || !ricevuta?.numero_fattura?.trim() || !ricevuta.data_fattura) throw new Error("Verifica la fattura ricevuta collegata prima dell’invio");
      if (ricevuta?.numero_fattura) docXml = { ...docXml, fattura_collegata: { numero: ricevuta.numero_fattura, data: ricevuta.data_fattura } };
    }

    if (allegatiInvio.allegati.length) docXml = { ...docXml, allegati: allegatiInvio.allegati };

    if (doc.tipo === "nota_credito") {
      const errori = erroriFatturaRiferimento(docXml.fattura_riferimento?.numero ? docXml.fattura_riferimento : docXml.fattura_collegata, doc.data_emissione);
      if (errori.length) throw new Error(errori.join(". "));
    }
    // Generate XML
    const xml = generateXML(docXml, azienda, progressivoInvio);
    riscontroInvioXml(xml, docXml);

    // Save XML to storage
    // Con l'id: due numeri come «1/A» e «1-A», o una nota con lo stesso numero, non si sovrascrivono l'XML.
    const xmlPath = `${doc.company_id}/IT${azienda.partita_iva}_${(doc.numero || "").replace(/[^a-zA-Z0-9-]/g, "_")}_${String(doc.id).slice(0, 8)}.xml`;
    const { error: uploadErr } = await supabase.storage
      .from("fatture-xml")
      .upload(xmlPath, new Blob([xml], { type: "application/xml" }), { upsert: true });

    if (uploadErr) {
      throw new Error("Archiviazione XML non riuscita: nessuna fattura è stata trasmessa. Riprova quando lo storage è disponibile.");
    }

    const provider = azienda.sdi_provider || "manuale";
    // Solo Aruba e openapi.it trasmettono davvero: ogni altro valore finisce nel
    // ramo manuale (XML salvato, nessun invio).
    const manuale = invioManuale(provider);

    // ── Firma digitale per PA ──
    // Le fatture verso PA (FPA12) devono arrivare allo SDI firmate (CAdES-BES / p7m).
    // Chi firma dipende dal canale:
    //  • openapi.it le firma da solo prima di trasmetterle (documentazione openapi,
    //    FAQ Invoice: «le fatture elettroniche destinate alla PA vengono firmate
    //    automaticamente dal sistema prima dell'invio»);
    //  • in modalità manuale non trasmettiamo niente: l'XML si scarica e si firma
    //    prima di caricarlo, lo diciamo nella risposta;
    //  • solo con Aruba la firma tocca a noi (Aruba Sign) prima dell'invio.
    // Prima si pretendeva la firma per TUTTI i canali e si chiedeva di «ricaricare
    // il .p7m» con una funzione che non esiste: nessuna fattura PA poteva partire.
    const requiresFirma = firmaPaACaricoNostro(isPaCliente, provider);
    const xmlToSend = xml;
    let firmatoP7m = false;
    let p7mUrl: string | null = null;
    let p7mBase64: string | null = null;

    if (requiresFirma) {
      const firmaProvider = azienda.sdi_firma_provider || "manuale";

      if (firmaProvider === "aruba_sign" && azienda.sdi_firma_api_key) {
        // Firma automatica via Aruba Sign API
        try {
          const firmaResp = await fetch("https://arss.aruba.it/ArubaSignService/ArubaSignService", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Authorization": `Bearer ${azienda.sdi_firma_api_key}`,
            },
            body: JSON.stringify({
              inputType: "BYNARYNET",
              binaryInput: utf8ToBase64(xml),
              signatureType: "CADES_BES",
              user: azienda.sdi_firma_username,
            }),
          });

          if (firmaResp.ok) {
            const firmaResult = await firmaResp.json();
            if (firmaResult.signedDocument) {
              // Decode and upload p7m
              const p7mBytes = Uint8Array.from(atob(firmaResult.signedDocument), c => c.charCodeAt(0));
              const p7mPath = xmlPath + ".p7m";
              const { error: firmaArchivioError } = await supabase.storage
                .from("fatture-xml")
                .upload(p7mPath, p7mBytes, { upsert: true, contentType: "application/pkcs7-mime" });
              if (firmaArchivioError) throw new Error("Archiviazione della fattura firmata non riuscita");
              p7mBase64 = firmaResult.signedDocument;
              p7mUrl = p7mPath;
              firmatoP7m = true;
            }
          } else {
            console.error("Aruba Sign error:", await firmaResp.text());
          }
        } catch (e) {
          console.error("Firma digitale error:", e);
        }
      }

      // Con Aruba la fattura PA parte solo firmata. Rilascia il claim: il
      // documento non è stato trasmesso, deve restare reinviabile.
      if (!firmatoP7m) {
        await rilasciaClaimInvio(supabase, doc.id, claimPrevStato!);
        return new Response(
          JSON.stringify({
            error: firmaProvider === "aruba_sign"
              ? "La firma digitale con Aruba Sign non è riuscita: controlla le credenziali di firma in Impostazioni › Fatturazione e riprova."
              : "Con Aruba le fatture verso la Pubblica Amministrazione devono partire firmate digitalmente. Scegli openapi.it come canale di invio in Impostazioni › Fatturazione: firma lui la fattura prima di trasmetterla.",
            action: "firma_pa_non_disponibile",
          }),
          { status: 422, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } }
        );
      }
    }

    let sdiId: string | null = null;
    let sdiErrors: any[] | null = null;
    const primaDellaPost = async (endpoint: string, filename: string, payload: string | Uint8Array) => {
      tentativoId ??= await registraTentativo(dbRecupero, doc.company_id, doc.id, {
        schema: 1, provider: provider as "openapi" | "aruba", endpoint,
        xml_sha256: await sha256(xml), payload_sha256: await sha256(payload),
        xml_path: xmlPath, p7m_path: p7mUrl, firmato: firmatoP7m, filename,
        precedente: claimPrevStato!, version: bloccato.version,
        fiscal_id: String(azienda.partita_iva).replace(/\s/g, ""), numero: doc.numero, data: doc.data_emissione,
      });
      invioPossibile = true;
    };
    const rifiutoEsplicito = (status: number) => [400, 401, 403, 404, 413, 415, 422, 424].includes(status);

    // Route to provider (scelto sopra, prima della firma PA)

    // Guardia: provider Aruba selezionato ma API key mancante. Senza questo blocco
    // il flusso cadeva nel ramo 'manuale' e marcava comunque stato='inviata_sdi' +
    // sdi_stato='AT' → la fattura risultava "trasmessa" senza alcun invio reale, e
    // lo stato 'AT' la rendeva non più reinviabile. Rilascia il claim 'in_invio' e
    // ritorna un errore chiaro SENZA toccare lo stato del documento.
    if (provider === "aruba" && !azienda.sdi_api_key) {
      await rilasciaClaimInvio(supabase, doc.id, claimPrevStato!);
      return new Response(
        JSON.stringify({
          error: "Configura la API key Aruba prima di inviare la fattura allo SDI.",
          action: "check_aruba_api_key",
        }),
        { status: 422, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } }
      );
    }

    if (provider === "aruba" && azienda.sdi_api_key) {
      // Aruba Fatturazione Elettronica API
      // Docs: https://fatturazioneelettronica.aruba.it/apidoc/docs.html
      // Endpoint corretto: /services/invoice/upload (XML in Base64 dentro JSON)
      // Per file già firmati (.p7m): /services/invoice/uploadSigned
      // PRODUZIONE: https://ws.fatturazioneelettronica.aruba.it
      // SANDBOX:    https://fatturazionetest.aruba.it
      const isSandbox = Deno.env.get("ARUBA_SANDBOX") === "true" || azienda.sdi_sandbox === true;
      const arubaBaseUrl = isSandbox
        ? "https://fatturazionetest.aruba.it"
        : "https://ws.fatturazioneelettronica.aruba.it";
      const uploadEndpoint = firmatoP7m
        ? `${arubaBaseUrl}/services/invoice/uploadSigned`
        : `${arubaBaseUrl}/services/invoice/upload`;

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 30000);

      try {
        // P2-8: Aruba richiede XML codificato in Base64 dentro JSON.
        // Prima usavamo `btoa(unescape(encodeURIComponent(xml)))`: trucco
        // legacy con `unescape` deprecato (TC39/MDN) e risultati inconsistenti
        // su alcuni code point Unicode (emoji, surrogate). utf8ToBase64 usa
        // TextEncoder, è portabile e corretto su tutto il range Unicode.
        const xmlBase64 = firmatoP7m ? p7mBase64! : utf8ToBase64(xml);
        const fileName = `IT${azienda.partita_iva}_${progressivoInvio}.xml${firmatoP7m ? ".p7m" : ""}`;

        await primaDellaPost(uploadEndpoint, fileName, firmatoP7m ? Uint8Array.from(atob(p7mBase64!), c => c.charCodeAt(0)) : xml);
        const resp = await fetch(uploadEndpoint, {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${azienda.sdi_api_key}`,
            "Content-Type": "application/json;charset=UTF-8",
          },
          body: JSON.stringify({
            dataFile: xmlBase64,
            credential: null,
            domain: null,
            fileName,
          }),
          signal: controller.signal,
        });
        clearTimeout(timeout);
        if (rifiutoEsplicito(resp.status)) invioPossibile = false;

        if (resp.ok) {
          const result = await resp.json();

          // P1-3: audit raw response per scoprire cambi formato Aruba.
          // Best-effort (il log non deve mai bloccare il flusso dell'invio).
          try {
            await supabase.from("sdi_provider_responses").insert({
              company_id: doc.company_id,
              documento_id: doc.id,
              provider: "aruba",
              endpoint: uploadEndpoint,
              status_code: resp.status,
              response_json: result,
              detected_keys: result && typeof result === "object" ? Object.keys(result) : [],
            });
          } catch (logErr) {
            console.error("[invia-sdi] audit log failed:", logErr);
          }

          // P1-3: fail-hard se nessuna chiave nota. Prima generavamo un
          // crypto.randomUUID() fake dicendo all'utente "fattura inviata":
          // in realtà non c'era modo di tracciarla presso SDI.
          sdiId =
            result?.uploadFileName ||
            result?.idSdi ||
            result?.id ||
            result?.fileIdentifier ||
            null;
          invioAccettato = sdiId;

          if (!sdiId) {
            console.error(
              "[invia-sdi] Aruba 200 OK ma risposta senza ID SDI tracciabile:",
              JSON.stringify(result),
            );
            sdiErrors = [{
              provider: "aruba",
              status: resp.status,
              message: "Risposta Aruba senza ID tracciabile: segnalare a supporto",
              raw_response: result,
            }];
          }
        } else {
          const errText = await resp.text();
          sdiErrors = [{ provider: "aruba", status: resp.status, message: errText }];
        }
      } catch (fetchErr) {
        clearTimeout(timeout);
        sdiErrors = [{ provider: "aruba", message: String(fetchErr) }];
      }
    } else if (provider === "openapi") {
      // openapi.it Fatturazione Elettronica / SDI.
      // Contratto (verificato in sandbox): POST {base}/IT-invoices con il body =
      // XML FatturaPA GREZZO (Content-Type application/xml). openapi valida lo
      // schema, firma e trasmette allo SDI. Token + ambiente da platform_settings
      // (riusa l'integrazione openapi_it_token / openapi_env già presente).
      const tokKey = isSandbox ? "openapi_it_token_sandbox" : "openapi_it_token";
      // Il token dal 19/09/2026 sta nel Vault.
      const tokenSalvato = await leggiImpostazionePiattaforma(tokKey);
      const { data: envRow } = await supabase.from("platform_settings").select("value").eq("key", "openapi_env").maybeSingle();
      const token = (tokenSalvato || Deno.env.get(isSandbox ? "OPENAPI_IT_TOKEN_SANDBOX" : "OPENAPI_IT_TOKEN") || "").trim();
      const env = (envRow?.value || "prod").toLowerCase();
      const invBase = (isSandbox || env === "sandbox" || env === "test") ? "test.invoice.openapi.com" : "invoice.openapi.com";
      const invEndpoint = `https://${invBase}/IT-invoices`;
      if (!token) {
        sdiErrors = [{ provider: "openapi", message: isSandbox
          ? "openapi_it_token_sandbox non configurato. Imposta il token openapi.it SANDBOX (scope Fatturazione/Invoice) in platform_settings."
          : "openapi_it_token non configurato. Imposta il token openapi.it (scope SDI Electronic Invoicing)." }];
      } else {
        // Invia l'XML grezzo: openapi valida, firma (CAdES p7m) e trasmette allo SDI.
        const sendOnce = async () => {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 30000);
          try {
            await primaDellaPost(invEndpoint, `IT${azienda.partita_iva}_${progressivoInvio}.xml`, xml);
            const r = await fetch(invEndpoint, {
              method: "POST",
              headers: { "Authorization": `Bearer ${token}`, "Content-Type": "application/xml" },
              body: xml,
              signal: controller.signal,
            });
            if (rifiutoEsplicito(r.status)) invioPossibile = false;
            const j = await r.json().catch((): null => null);
            return { status: r.status, ok: r.ok, json: j as any };
          } finally {
            clearTimeout(timeout);
          }
        };
        try {
          let res = await sendOnce();
          // Cedente non registrato → auto-registra la P.IVA e ritenta una volta.
          // Rileva sia via HTTP status 424 (vero status della risposta), sia via body.
          const notRegistered = !invioPossibile && (res.status === 424 || res.json?.error === 424
            || /not\s*registered|fiscal id not found/i.test(String(res.json?.message || "")));
          if (notRegistered) {
            const regEmail = azienda.pec || azienda.email || "";
            const regPiva = String(azienda.partita_iva || "").replace(/\D/g, "");
            if (regPiva.length === 11 && azienda.ragione_sociale && regEmail) {
              // Registrazione idempotente (openapi: error 111 / "already exists" = ok).
              // Ritenta SOLO se la registrazione è andata a buon fine.
              try {
                const regRes = await fetch(`https://${invBase}/IT-configurations`, {
                  method: "POST",
                  headers: { "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
                  body: JSON.stringify({ fiscal_id: regPiva, name: azienda.ragione_sociale, email: regEmail }),
                });
                const regJson = await regRes.json().catch((): null => null) as any;
                const regOk = regRes.ok || regJson?.error === 111 || /already exists/i.test(String(regJson?.message || ""));
                if (regOk) {
                  res = await sendOnce();
                } else {
                  sdiErrors = [{ provider: "openapi", status: regRes.status, message: `Registrazione cedente fallita: ${regJson?.message || `HTTP ${regRes.status}`}`, raw_response: regJson }];
                }
              } catch (regErr) {
                sdiErrors = [{ provider: "openapi", message: `Registrazione cedente non riuscita: ${String(regErr)}` }];
              }
            } else {
              sdiErrors = [{ provider: "openapi", message: "Cedente non registrato sullo SDI e dati incompleti per la registrazione automatica (servono P.IVA 11 cifre, ragione sociale e PEC/email)." }];
            }
          }
          try {
            await supabase.from("sdi_provider_responses").insert({
              company_id: doc.company_id,
              documento_id: doc.id,
              provider: "openapi",
              endpoint: invEndpoint,
              status_code: res.status,
              response_json: res.json,
              detected_keys: res.json && typeof res.json === "object" ? Object.keys(res.json) : [],
            });
          } catch (logErr) {
            console.error("[invia-sdi] audit log openapi failed:", logErr);
          }
          // Non sovrascrivere un errore di registrazione già rilevato sopra.
          if (!sdiErrors) {
            // Richiede un segnale positivo: 2xx + body presente non-success:false.
            if (res.ok && res.json && res.json.success !== false) {
              const d = res.json?.data;
              sdiId =
                (d && (d.id || d.uuid || d.invoice_hash || d.filename || d.idSdi)) ||
                (Array.isArray(d) ? (d[0]?.id || d[0]?.uuid) : null) ||
                (typeof d === "string" ? d : null) ||
                null;
              invioAccettato = sdiId;
              if (!sdiId) {
                sdiErrors = [{ provider: "openapi", status: res.status, message: "Risposta openapi senza ID tracciabile", raw_response: res.json }];
              }
            } else {
              sdiErrors = [{ provider: "openapi", status: res.status, message: res.json?.message || `Errore openapi (HTTP ${res.status})`, raw_response: res.json }];
            }
          }
        } catch (fetchErr) {
          sdiErrors = [{ provider: "openapi", message: String(fetchErr) }];
        }
      }
    } else {
      // Manuale: just save XML, generate a local ID
      sdiId = `MAN-${Date.now()}`;
    }

    if (sdiErrors) {
      if (invioPossibile) throw new Error("Il provider non ha confermato un esito affidabile: verifica necessaria, nessun reinvio automatico.");
      if (tentativoId) await aggiornaTentativo(dbRecupero, tentativoId, doc.company_id, "invio_rifiutato");
      // Invio fallito: registra l'errore e RIPRISTINA lo stato precedente
      // (rilascia il claim 'in_invio' → torna a 'emessa'/'rifiutata') così il
      // documento resta reinviabile (bug #1/#2). Aggiorniamo prima sdi_errori
      // senza toccare `stato`, poi lo ripristiniamo in modo guardato.
      await supabase.from("documenti_fiscali")
        .update({ sdi_errori: sdiErrors, sdi_file_xml_url: xmlPath })
        .eq("id", doc.id);
      await rilasciaClaimInvio(supabase, doc.id, claimPrevStato!);

      await supabase.from("sdi_log").insert({
        company_id: doc.company_id,
        documento_id: doc.id,
        evento: "errore_invio",
        messaggio: JSON.stringify(sdiErrors),
        xml_content: xml.slice(0, 5000),
      });

      return new Response(JSON.stringify({ success: false, errors: sdiErrors }), {
        status: 422,
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    // Success: update document.
    // Una fattura già incassata resta incassata (l'invio non è un incasso), e
    // quella rimandata dopo uno scarto non si porta dietro errori, consegna e
    // identificativo della trasmissione scartata.
    invioAccettato = manuale ? null : sdiId;
    if (tentativoId && invioAccettato) await aggiornaTentativo(dbRecupero, tentativoId, doc.company_id, "invio_accettato", invioAccettato);
    const { data: registrato, error: erroreRegistrazione } = await supabase.from("documenti_fiscali")
      .update({
        stato: statoDopoInvio(claimPrevStato),
        sdi_errori: null,
        sdi_identificativo: null,
        sdi_data_consegna: null,
        sdi_notifica_tipo: null,
        sdi_id_trasmissione: sdiId,
        sdi_file_xml_url: xmlPath,
        sdi_firmato: firmatoP7m,
        sdi_file_p7m_url: p7mUrl,
        // AT (attesa) only applies to real SDI submissions; manual mode has no SDI lifecycle
        sdi_stato: manuale ? null : "AT",
        trasmissione: manuale ? "manuale" : "sdi",
      })
      .eq("id", doc.id).eq("company_id", doc.company_id).eq("stato", "in_invio").select("id").maybeSingle();
    if (erroreRegistrazione || !registrato) throw new Error("La registrazione finale dell'invio non è stata confermata.");
    if (tentativoId) {
      try { await aggiornaTentativo(dbRecupero, tentativoId, doc.company_id, "invio_completato", sdiId); }
      catch { console.error("Registro SDI da riallineare: documento già confermato"); }
    }

    // Log
    await supabase.from("sdi_log").insert({
      company_id: doc.company_id,
      documento_id: doc.id,
      evento: "invio",
      sdi_id: sdiId,
      messaggio: `Inviato via ${provider}`,
      xml_content: xml.slice(0, 5000),
    });

    // In modalità manuale non parte niente verso lo SDI: le schermate devono dirlo,
    // non mostrare «inviata». Per la PA l'XML va anche firmato prima di caricarlo.
    const avviso = manuale
      ? isPaCliente
        ? "XML pronto. È una fattura verso la Pubblica Amministrazione: firmala digitalmente (file .p7m) prima di caricarla su Fatture e Corrispettivi."
        : "XML pronto. Scaricalo e caricalo su Fatture e Corrispettivi dell'Agenzia delle Entrate."
      : null;
    return new Response(JSON.stringify({ success: true, sdi_id: sdiId, xml_url: xmlPath, manuale, avviso }), {
      headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("invia-sdi error:", e);
    if ((invioAccettato || invioPossibile) && claimedDocId) {
      // Il provider ha già accettato: sbloccare il claim renderebbe possibile
      // un secondo invio. Conserva l'ID per la riconciliazione e non dire successo.
      try {
        if (tentativoId && claimedCompanyId) await aggiornaTentativo(dbRecupero, tentativoId, claimedCompanyId, "invio_incerto", invioAccettato);
        const { error } = await supabase.from("sdi_log").insert({ company_id: claimedCompanyId, documento_id: claimedDocId,
          evento: "invio_da_verificare", sdi_id: invioAccettato, messaggio: invioAccettato
            ? "Provider ha accettato, registrazione locale non confermata. Non reinviare."
            : "Esito del provider non confermato. Verifica automatica programmata, non reinviare." });
        if (error) console.error("Registrazione recupero invio SDI non disponibile");
      } catch { console.error("Registrazione recupero invio SDI non disponibile"); }
      return new Response(JSON.stringify({ error: invioAccettato
        ? "Il provider ha accettato la fattura, ma il gestionale non ha confermato la registrazione. Non reinviarla: il controllo automatico verificherà l'invio."
        : "Il provider non ha confermato l'esito. Non reinviare la fattura: il controllo automatico verificherà se è stata ricevuta.",
        code: "invio_da_verificare", sdi_id: invioAccettato }),
        { status: 503, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } });
    }
    // Se avevamo già ottenuto il claim, ripristina lo stato per non lasciare il
    // documento bloccato in 'in_invio' (best-effort).
    if (claimPrevStato !== null && claimedDocId) {
      try {
        await rilasciaClaimInvio(supabase, claimedDocId, claimPrevStato);
      } catch { /* non mascherare l'errore originale */ }
    }
    return new Response(JSON.stringify({ error: String(e) }), { status: 500, headers: getCorsHeaders(req) });
  }
});
