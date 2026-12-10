import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { LettoreXmlMinimo } from "../_shared/xmlMinimo.ts";
import { corsHeaders } from "../_shared/headers.ts";
import { aggiornaStatoDaNotifica, COLONNE_NOTIFICA_SDI, statoDopoEsito, type NotificaDb } from "../_shared/sdiInvioGuard.ts";
import { esitoSdiAggiornabile } from "../_shared/sdiStatoOpenapi.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );

  try {
    // Require webhook secret
    const secret = Deno.env.get("BILLING_WEBHOOK_SECRET");
    if (!secret) {
      console.error("BILLING_WEBHOOK_SECRET not configured — rejecting webhook");
      return new Response("Server configuration error", { status: 500 });
    }

    // Verify signature
    const signature = req.headers.get("x-webhook-signature") || req.headers.get("x-signature");
    if (!signature) {
      // Log rejected attempt
      await supabase.from("sdi_log").insert({
        company_id: null as unknown as string,
        evento: "webhook_rejected",
        messaggio: "Missing signature header",
      }).then(() => {}, () => {});
      return new Response("Unauthorized: missing signature", { status: 401 });
    }

    const body = await req.text();

    // HMAC verification
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
    );
    const sigBuf = await crypto.subtle.sign("HMAC", key, encoder.encode(body));
    const expectedSig = Array.from(new Uint8Array(sigBuf)).map(b => b.toString(16).padStart(2, "0")).join("");

    if (signature !== expectedSig) {
      await supabase.from("sdi_log").insert({
        company_id: null as unknown as string,
        evento: "webhook_rejected",
        messaggio: "Invalid signature",
      }).then(() => {}, () => {});
      return new Response("Unauthorized: invalid signature", { status: 401 });
    }

    // Notifica XML dello SDI. Non si usa deno_dom: non sa leggere XML ("text/xml" unimplemented).
    const xmlDoc = new LettoreXmlMinimo().parseFromString(body, "text/xml");
    if (!xmlDoc) {
      await supabase.from("sdi_log").insert({
        company_id: null as unknown as string,
        evento: "webhook_parse_failed",
        messaggio: "XML body non parsabile",
        xml_content: body.slice(0, 5000),
      }).then(() => {}, () => {});
      return new Response("Bad request: invalid XML", { status: 400 });
    }
    // LettoreXmlMinimo rimuove i prefissi dei namespace dai nomi dei tag.
    const getTag = (tag: string): string | null =>
      xmlDoc.getElementsByTagName(tag)[0]?.textContent?.trim() || null;

    const tipoNotifica = getTag("TipoNotifica") || getTag("tipo_notifica") || "";
    const idTrasmissione = getTag("IdentificativoSdI") || getTag("sdi_id") || "";
    const erroriRaw = getTag("Errore") || getTag("ListaErrori");

    if (!idTrasmissione) {
      return new Response("Missing IdentificativoSdI", { status: 400 });
    }

    // Il documento si cerca su DUE colonne. `sdi_id_trasmissione` contiene
    // l'identificativo INTERNO del provider (quello che openapi restituisce
    // all'invio), mentre la notifica porta l'IdentificativoSdI, che è un altro
    // numero: cercando solo sulla prima colonna ogni notifica finiva in
    // «webhook_unknown» con HTTP 200 e lo stato non cambiava mai.
    // sdi_identificativo lo riempie sdi-stato-tick quando il provider lo dà.
    // L'identificativo finisce dentro un filtro `or`, dove virgole e parentesi
    // hanno un significato: si tiene solo quello che un identificativo può
    // contenere davvero.
    // L'identificativo deve coincidere interamente. Rimuovere caratteri
    // potrebbe trasformare una notifica invalida nell'ID di un'altra fattura.
    const { data: candidati, error: erroreDocumento } = /^[A-Za-z0-9._-]+$/.test(idTrasmissione)
      ? await supabase
        .from("documenti_fiscali")
        .select(COLONNE_NOTIFICA_SDI)
        .eq("trasmissione", "sdi")
        .not("sdi_id_trasmissione", "is", null)
        .is("deleted_at", null)
        .or(`sdi_id_trasmissione.eq.${idTrasmissione},sdi_identificativo.eq.${idTrasmissione}`)
        .limit(2)
      : { data: null, error: null };
    if (erroreDocumento) throw erroreDocumento;
    const doc = candidati?.length === 1 ? candidati[0] : null;

    if (!doc) {
      // Log unknown SDI ID
      await supabase.from("sdi_log").insert({
        company_id: null as unknown as string,
        evento: "webhook_unknown",
        sdi_id: idTrasmissione,
        messaggio: `Documento non trovato per SDI ID: ${idTrasmissione}`,
        xml_content: body.slice(0, 5000),
      }).then(() => {}, () => {});
      return new Response("OK", { status: 200 });
    }

    let statoDaEsito: string | null = null;
    const tipo = tipoNotifica.toUpperCase();
    let esitoSdi: string | null = tipo;

    switch (tipo) {
      case "RC":
        statoDaEsito = "consegnata";
        break;
      case "NS":
        statoDaEsito = "rifiutata";
        break;
      case "AT":
      case "MC":
        break;
      case "NE": // la sigla SDI dell'esito committente
      case "EC": {
        // Notifica Esito Committente: l'esito reale è nell'elemento <Esito>
        // (EC01 = accettazione, EC02 = rifiuto). Leggerlo via getTag/parser è
        // robusto; il vecchio body.includes("EC01"/"EC02") su tutto l'XML poteva
        // matchare la stringa ovunque (es. dentro un id o un riferimento).
        const esito = (getTag("Esito") || "").toUpperCase();
        esitoSdi = esito === "EC01" || esito === "EC02" ? esito : null;
        statoDaEsito = esitoSdi === "EC01" ? "accettata" : esitoSdi === "EC02" ? "rifiutata" : null;
        break;
      }
      case "EC01":
        statoDaEsito = "accettata";
        break;
      case "EC02":
        statoDaEsito = "rifiutata";
        break;
      case "DT":
        statoDaEsito = "accettata";
        break;
      default:
        esitoSdi = null;
        break;
    }

    let statoScritto: unknown;
    if (esitoSdi) {
      const esito = esitoSdi;
      const dataConsegna = new Date().toISOString();
      const erroreSdi = erroriRaw ? [{ tipo: tipoNotifica, messaggio: erroriRaw }] : null;
      const risultato = await aggiornaStatoDaNotifica(supabase as unknown as NotificaDb, doc, attuale => {
        if (attuale.sdi_id_trasmissione !== idTrasmissione && attuale.sdi_identificativo !== idTrasmissione) return null;
        if (attuale.sdi_stato === esito) {
          return erroreSdi ? { dati: { sdi_errori: erroreSdi }, esitoCambiato: false } : null;
        }
        if (!esitoSdiAggiornabile(attuale.sdi_stato, esito, attuale.tipo_cliente === "PA")) return null;
        const dati: Record<string, unknown> = { sdi_stato: esito, sdi_notifica_tipo: tipoNotifica };
        const stato = statoDopoEsito(attuale.stato, statoDaEsito);
        if (stato) dati.stato = stato;
        if (tipo === "RC") dati.sdi_data_consegna = dataConsegna;
        if (erroreSdi) dati.sdi_errori = erroreSdi;
        return { dati, esitoCambiato: true };
      });
      if (risultato.error) throw risultato.error;
      statoScritto = risultato.patch?.dati.stato;
    }

    // Log
    await supabase.from("sdi_log").insert({
      company_id: doc.company_id,
      documento_id: doc.id,
      evento: "notifica_sdi",
      sdi_id: idTrasmissione,
      tipo_notifica: tipoNotifica,
      messaggio: `Notifica ${tipoNotifica}${statoScritto ? ` → stato: ${statoScritto}` : ""}`,
      xml_content: body.slice(0, 5000),
    });

    return new Response("OK", { status: 200 });
  } catch (e) {
    console.error("sdi-webhook error:", e);
    return new Response("Internal error", { status: 500 });
  }
});

// extractTag rimossa — sostituita con DOMParser inline (supporta CDATA, namespace, whitespace)
