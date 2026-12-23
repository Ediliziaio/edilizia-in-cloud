/**
 * Registra una fattura ricevuta in fatture_ricevute, con il file originale
 * nello storage. Una sola strada per il caricamento a mano, il webhook e
 * l'importazione da openapi (24/09/2026): prima ricevi-sdi ne aveva due copie,
 * e l'importazione da openapi sarebbe stata la terza.
 *
 * Cosa fa, nell'ordine:
 *   1. cerca un doppione (id openapi, identificativo SDI, fornitore + numero +
 *      data). Se lo trova non scrive niente; al più gli aggancia l'id openapi,
 *      così il giro dopo non lo riscarica;
 *   2. salva il file COSÌ COM'È ARRIVATO (anche il .p7m firmato): è quello
 *      che ha valore legale e che il commercialista vuole;
 *   3. scrive la riga con l'XML in chiaro, per l'anteprima e per i conti.
 *
 * Il file va in un percorso che non si ripete: prima era IT<piva>_<numero>.xml,
 * e la fattura «1» del 2026 di un fornitore sovrascriveva nello storage la sua
 * fattura «1» del 2025.
 */
import type { FatturaRicevutaLetta } from "./fatturaRicevutaXml.ts";
import { percorsoOriginale } from "./ricevuteOpenapi.ts";
import { verificaRiferimentiRicevuta } from "./commessaFatturaRegole.ts";

export interface FatturaDaSalvare {
  companyId: string;
  /** Same SdI ID can contain several invoice bodies. */
  indiceCorpo?: number;
  /** L'XML in chiaro: se il file era firmato, il suo contenuto. */
  xml: string; // vuoto se del file non si è letto niente
  letta: FatturaRicevutaLetta;
  /** Il file ricevuto, byte per byte. Se manca si salva l'XML in chiaro. */
  originale?: Uint8Array | null;
  originaleObbligatorio?: boolean;
  /** Il nome che lo SDI ha dato al file, se si conosce. */
  nomeFileSdi?: string | null;
  openapiId?: string | null;
  /** IdentificativoSdI della consegna (non è dentro l'XML). */
  identificativoSdi?: string | null;
  /**
   * Quando lo SDI l'ha consegnata al nostro canale. È la data che conta per
   * detrarre l'IVA (art. 19 DPR 633/72 e art. 1 DPR 100/1998), non quella
   * scritta dal fornitore. La sa solo chi riceve dallo SDI: openapi sì, il
   * caricamento a mano di un XML no.
   */
  ricevutaIl?: string | null;
}

export interface EsitoSalvataggio {
  id: string | null;
  doppione: boolean;
  /** Era già registrata solo coi dati (senza il file): ora ha l'XML originale. */
  completata?: boolean;
  errore?: string;
  percorso?: string;
}

// deno-lint-ignore no-explicit-any
type Client = any;

async function verificaNuovaFattura(supabase: Client, companyId: string, id: string) {
  const rivalutaBanca = async () => {
    try {
      const { error } = await supabase.rpc("tesoreria_rivaluta_fattura_ricevuta", { p_fattura: id });
      if (error) throw error;
    } catch (error) {
      console.warn("[riferimenti banca] rivalutazione da riprovare", id, error);
    }
  };
  await Promise.all([verificaRiferimentiRicevuta(supabase, companyId, id), rivalutaBanca()]);
  // Una fattura ricevuta è un costo (22/12/2026): prima restava «non letta» finché qualcuno non la
  // contabilizzava, e segnarla pagata non aveva effetto sul saldo. Dopo i riferimenti, così ordine e
  // commessa trovati nell'XML ci sono già. Se non riesce, la fattura resta salvata da contabilizzare.
  try {
    const { data, error } = await supabase.rpc("fattura_xml_diventa_costo", { p_fattura: id });
    if (error) throw error;
    if (data?.esito === "a_mano") console.log("[costo da XML] da registrare a mano", id, data.motivo);
  } catch (error) {
    console.warn("[costo da XML] non registrato", id, error);
  }
}

async function cercaDoppione(supabase: Client, f: FatturaDaSalvare, idSdi: string | null) {
  if (f.openapiId) {
    const { data } = await supabase.from("fatture_ricevute").select("id, openapi_id, xml_raw, note, data_ricezione_sdi")
      .eq("company_id", f.companyId).eq("openapi_id", f.openapiId).limit(1).maybeSingle();
    if (data?.id) return data as { id: string; openapi_id: string | null; xml_raw: string | null; note: string | null; data_ricezione_sdi: string | null };
  }
  if (idSdi) {
    let query = supabase.from("fatture_ricevute").select("id, openapi_id, xml_raw, note, data_ricezione_sdi")
      .eq("company_id", f.companyId).eq("sdi_id_trasmissione", idSdi);
    if (f.indiceCorpo !== undefined) query = query.eq("numero_fattura", f.letta.numero_fattura).eq("data_fattura", f.letta.data_fattura);
    const { data } = await query.limit(1).maybeSingle();
    if (data?.id) return data as { id: string; openapi_id: string | null; xml_raw: string | null; note: string | null; data_ricezione_sdi: string | null };
  }
  const l = f.letta;
  if (l.cedente_piva && l.numero_fattura && l.data_fattura) {
    const { data } = await supabase.from("fatture_ricevute").select("id, openapi_id, xml_raw, note, data_ricezione_sdi")
      .eq("company_id", f.companyId)
      .eq("cedente_piva", l.cedente_piva)
      .eq("numero_fattura", l.numero_fattura)
      .eq("data_fattura", l.data_fattura)
      .limit(1).maybeSingle();
    if (data?.id) return data as { id: string; openapi_id: string | null; xml_raw: string | null; note: string | null; data_ricezione_sdi: string | null };
  }
  return null;
}

export async function salvaFatturaRicevuta(supabase: Client, f: FatturaDaSalvare): Promise<EsitoSalvataggio> {
  const l = f.letta;
  // Replica isolata: intercetta prima della ricerca doppioni e delle scritture su storage.
  const runtime = (globalThis as {Deno?:{env:{get:(key:string)=>string|undefined}}}).Deno;
  if (/^TD1[7-9]$/.test(l.tipo_documento ?? "") && runtime?.env.get("ESTERE_PILOTA_LOCALE") === f.companyId &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(runtime.env.get("SUPABASE_URL") ?? "")) {
    // L'identificativo assegnato dallo SdI è distinto dal progressivo del file.
    const sdi = f.identificativoSdi?.trim();
    const tipi: Record<string, string> = {
      TD17: "integrazione_servizi_estero",
      TD18: "integrazione_beni_ue",
      TD19: "integrazione_beni_extra_ue",
    };
    if (sdi && l.numero_fattura && l.data_fattura && l.cedente_piva?.trim() &&
        Number(l.fatture_nel_file ?? 1) === 1) {
      const { data: doc, error } = await supabase.from("documenti_fiscali")
        .select("fattura_ricevuta_id,imponibile_totale,iva_totale,totale_documento")
        .eq("company_id", f.companyId).eq("sdi_identificativo", sdi)
        .eq("tipo", tipi[l.tipo_documento]).eq("numero", l.numero_fattura)
        .eq("data_emissione", l.data_fattura).is("deleted_at", null).maybeSingle();
      const coincide = (a: number, b: number) => a != null && Number.isFinite(b) &&
        Math.round(Number(a) * 100) === Math.round(b * 100);
      if (!error && doc?.fattura_ricevuta_id &&
          coincide(doc.imponibile_totale, l.imponibile_totale) &&
          coincide(doc.iva_totale, l.iva_totale) && coincide(doc.totale_documento, l.totale_documento)) {
        const { data: origine, error: errore } = await supabase.from("fatture_ricevute")
          .select("id,cedente_piva").eq("company_id", f.companyId)
          .eq("id", doc.fattura_ricevuta_id).maybeSingle();
        if (!errore && origine?.cedente_piva?.trim().toUpperCase() === l.cedente_piva.trim().toUpperCase())
          return { id: origine.id, doppione: true };
      }
    }
    return {id:null,doppione:false,errore:"Integrazione di ritorno da verificare nei documenti emessi. Nessun costo registrato."};
  }
  const idSdi = (f.identificativoSdi || l.sdi_id_trasmissione || "").trim() || null;

  const firmata = (!!f.originale && f.originale[0] === 0x30) || /\.p7m$/i.test(f.nomeFileSdi ?? "");
  const percorso = percorsoOriginale(
    f.companyId,
    f.nomeFileSdi ?? null,
    l.cedente_piva || l.cedente_cf || "SCONOSCIUTO",
    l.numero_fattura,
    l.data_fattura,
    firmata,
  );
  const contenuto = f.originale ?? new TextEncoder().encode(f.xml);

  const doppione = await cercaDoppione(supabase, f, idSdi);
  // Registrata prima coi dati trovati a testo («Dati incompleti…», perché il file
  // non si leggeva) e ora il file si legge per intero: si corregge la riga al suo
  // posto, senza cancellare niente (quando il lettore XML delle funzioni non
  // funzionava, 02/10/2026, sono entrate così).
  if (doppione && /^Dati incompleti/.test(doppione.note ?? "") && !l.note_import) {
    const { error: erroreCompleta } = await supabase.from("fatture_ricevute").update({
      cedente_piva: l.cedente_piva, cedente_cf: l.cedente_cf, cedente_ragione_sociale: l.cedente_ragione_sociale,
      cedente_paese: l.cedente_paese, cedente_indirizzo: l.cedente_indirizzo, cedente_cap: l.cedente_cap,
      cedente_comune: l.cedente_comune, cedente_provincia: l.cedente_provincia, tipo_documento: l.tipo_documento,
      numero_fattura: l.numero_fattura, data_fattura: l.data_fattura, imponibile_totale: l.imponibile_totale,
      iva_totale: l.iva_totale, totale_documento: l.totale_documento, righe: l.righe, riepilogo_iva: l.riepilogo_iva,
      sdi_progressivo: l.sdi_progressivo || null, xml_raw: f.xml || null, note: null,
    }).eq("id", doppione.id);
    if (!erroreCompleta) {
      if (f.xml.includes("FatturaElettronicaBody")) await verificaNuovaFattura(supabase, f.companyId, doppione.id);
      return { id: doppione.id, doppione: true, completata: true, percorso };
    }
    console.warn(`[salvaFatturaRicevuta] correzione ${doppione.id}: ${erroreCompleta.message}`);
  }
  if (doppione) {
    // Già registrata a mano o da un altro canale: la si riconosce, non la si
    // riscrive (il contenuto di una fattura ricevuta non si modifica).
    if (f.openapiId && !doppione.openapi_id) {
      await supabase.from("fatture_ricevute").update({ openapi_id: f.openapiId }).eq("id", doppione.id);
    }
    // Entrata prima da un gestionale o da un caricamento, senza data di consegna,
    // e ora arrivata dallo SDI: la data dello SDI decide il periodo IVA, si prende.
    // Se sposta l'IVA da un mese già chiuso il database la rifiuta: resta quella
    // di prima, con un avviso nei log.
    if (f.ricevutaIl && !doppione.data_ricezione_sdi) {
      const { error: erroreData } = await supabase.from("fatture_ricevute")
        .update({ data_ricezione_sdi: f.ricevutaIl }).eq("id", doppione.id).is("data_ricezione_sdi", null);
      if (erroreData) console.warn(`[salvaFatturaRicevuta] data SDI ${doppione.id}: ${erroreData.message}`);
    }
    // Eccezione: una fattura caricata coi soli dati (senza xml_raw: il database
    // permette di scriverlo una volta sola, mai di cambiarlo) si completa col file
    // originale. Così lo zip del portale, importato dopo un caricamento dei dati,
    // aggiunge i file veri senza creare doppioni.
    if (!doppione.xml_raw || f.originaleObbligatorio) {
      const { error: erroreArchivio } = await supabase.storage
        .from("fatture-xml")
        .upload(percorso, new Blob([new Uint8Array(contenuto)], { type: firmata ? "application/pkcs7-mime" : "application/xml" }), { upsert: true });
      if (erroreArchivio && f.originaleObbligatorio) return { id: doppione.id, doppione: true, errore: "File originale non archiviato: riprova la sincronizzazione." };
      const campi: Record<string, unknown> = { ...(!doppione.xml_raw ? { xml_raw: f.xml } : {}), xml_url: erroreArchivio ? null : percorso };
      if (/^Dati caricati dallo zip/.test(doppione.note ?? "")) campi.note = null;
      const { error: erroreAggiornamento } = await supabase.from("fatture_ricevute").update(campi).eq("id", doppione.id);
      if (!erroreAggiornamento) {
        if (!doppione.xml_raw && f.xml.includes("FatturaElettronicaBody")) {
          await verificaNuovaFattura(supabase, f.companyId, doppione.id);
        }
        return { id: doppione.id, doppione: true, completata: true, percorso };
      }
      console.warn(`[salvaFatturaRicevuta] completamento ${doppione.id}: ${erroreAggiornamento.message}`);
    }
    return { id: doppione.id, doppione: true };
  }

  const { error: erroreFile } = await supabase.storage
    .from("fatture-xml")
    .upload(percorso, new Blob([new Uint8Array(contenuto)], { type: firmata ? "application/pkcs7-mime" : "application/xml" }), {
      upsert: true,
    });
  if (erroreFile) {
    if (f.originaleObbligatorio) return { id: null, doppione: false, errore: "File originale non archiviato: riprova la sincronizzazione.", percorso };
    // Senza il file originale la riga c'è lo stesso: l'XML è in xml_raw.
    console.warn(`[salvaFatturaRicevuta] storage ${percorso}: ${erroreFile.message}`);
  }

  const { data: inserita, error } = await supabase
    .from("fatture_ricevute")
    .insert({
      company_id: f.companyId,
      ...(f.indiceCorpo !== undefined ? { indice_corpo: f.indiceCorpo } : {}),
      sdi_id_trasmissione: idSdi,
      sdi_progressivo: l.sdi_progressivo || null,
      cedente_piva: l.cedente_piva,
      cedente_cf: l.cedente_cf,
      cedente_ragione_sociale: l.cedente_ragione_sociale,
      cedente_paese: l.cedente_paese,
      cedente_indirizzo: l.cedente_indirizzo,
      cedente_cap: l.cedente_cap,
      cedente_comune: l.cedente_comune,
      cedente_provincia: l.cedente_provincia,
      tipo_documento: l.tipo_documento,
      numero_fattura: l.numero_fattura,
      data_fattura: l.data_fattura,
      imponibile_totale: l.imponibile_totale,
      iva_totale: l.iva_totale,
      totale_documento: l.totale_documento,
      righe: l.righe,
      riepilogo_iva: l.riepilogo_iva,
      xml_raw: f.xml || null,
      xml_url: erroreFile ? null : percorso,
      openapi_id: f.openapiId ?? null,
      data_ricezione_sdi: f.ricevutaIl ?? null,
      note: l.note_import ?? (l.fatture_nel_file > 1 && f.indiceCorpo === undefined
        ? `Il file contiene ${l.fatture_nel_file} fatture (un lotto): qui c'è la prima. Le altre vanno registrate a mano dal file originale.`
        : null),
      stato: "non_letta",
    })
    .select("id")
    .single();

  if (error) {
    // 23505: un altro giro (o un'altra strada) l'ha appena registrata.
    if ((error as { code?: string }).code === "23505") return { id: null, doppione: true };
    return { id: null, doppione: false, errore: error.message, percorso };
  }
  if (inserita?.id && f.xml.includes("FatturaElettronicaBody")) {
    await verificaNuovaFattura(supabase, f.companyId, inserita.id);
  }
  return { id: inserita?.id ?? null, doppione: false, percorso };
}

/** Avviso in app agli amministratori dell'azienda: è arrivata una fattura. */
export async function avvisaFatturaRicevuta(
  supabase: Client,
  companyId: string,
  id: string,
  l: FatturaRicevutaLetta,
): Promise<void> {
  try {
    // Gli amministratori dell'azienda: profilo dell'azienda + ruolo company_admin.
    // user_roles non ha company_id: la versione di prima (ripresa da ricevi-sdi)
    // filtrava su una colonna che non esiste, falliva e l'avviso non partiva mai.
    const { data: profili } = await supabase
      .from("profiles")
      .select("id")
      .eq("company_id", companyId)
      .is("deleted_at", null);
    const ids = ((profili ?? []) as Array<{ id: string }>).map((p) => p.id);
    if (ids.length === 0) return;
    const { data: ruoli } = await supabase
      .from("user_roles")
      .select("user_id")
      .in("user_id", ids)
      .eq("role", "company_admin");
    const destinatari = [...new Set(((ruoli ?? []) as Array<{ user_id: string }>).map((r) => r.user_id))];
    if (destinatari.length === 0) return;
    await supabase.from("notifications").insert(destinatari.map((userId) => ({
      company_id: companyId,
      user_id: userId,
      type: "fattura_ricevuta",
      title: "Nuova fattura passiva ricevuta",
      body: `Fattura ${l.numero_fattura} da ${l.cedente_ragione_sociale} — €${l.totale_documento.toFixed(2)}`,
      entity_type: "fattura_ricevuta",
      entity_id: id,
      action_url: "/azienda/documenti/fatture-ricevute",
    })));
  } catch (e) {
    // L'avviso non è la fattura: se non parte, la fattura resta registrata.
    console.warn("[avvisaFatturaRicevuta]", e);
  }
}

/**
 * Tutte le fatture di un file (01/11/2026). Un file SDI può contenere un lotto di più fatture dello
 * stesso fornitore: prima ricevi-sdi e openapi salvavano solo la prima, con la nota «le altre vanno
 * registrate a mano» (costi e debiti che mancavano). Ora ogni corpo diventa la sua riga, con il suo
 * indice, come già faceva l'importazione dal cassetto fiscale (ITALA).
 *
 * Restituisce l'esito della prima (quello che i chiamanti già mostrano) e quante altre ne ha salvate.
 */
export async function salvaFattureDelFile(
  supabase: Client,
  base: Omit<FatturaDaSalvare, "letta" | "indiceCorpo">,
  prima: FatturaRicevutaLetta,
  leggi: (indiceCorpo: number) => FatturaRicevutaLetta | null,
): Promise<EsitoSalvataggio & { altre: number; altreErrori: string[] }> {
  const nelFile = Math.max(1, Number(prima.fatture_nel_file) || 1);
  if (nelFile === 1) return { ...(await salvaFatturaRicevuta(supabase, { ...base, letta: prima })), altre: 0, altreErrori: [] };
  const esito = await salvaFatturaRicevuta(supabase, { ...base, letta: prima, indiceCorpo: 0 });
  let altre = 0;
  const altreErrori: string[] = [];
  for (let i = 1; i < nelFile; i++) {
    const letta = leggi(i);
    if (!letta) { altreErrori.push(`fattura ${i + 1} di ${nelFile}: non leggibile`); continue; }
    // L'id openapi è unico per azienda: resta alla prima. Le altre si riconoscono da identificativo SDI
    // e indice, o da fornitore, numero e data.
    const r = await salvaFatturaRicevuta(supabase, { ...base, openapiId: null, letta, indiceCorpo: i });
    if (r.errore) altreErrori.push(`fattura ${i + 1} di ${nelFile}: ${r.errore}`);
    else if (!r.doppione) altre++;
  }
  // Corpi falliti: la prima tiene l'id openapi e il file risulterebbe già noto. Con questa
  // nota («Dati incompleti») il file si riprova, e la prima si riconosce come doppione.
  if (esito.id && altreErrori.length > 0) {
    await supabase.from("fatture_ricevute")
      .update({ note: `Dati incompleti (lotto): ${altreErrori.join("; ")}`.slice(0, 500) }).eq("id", esito.id);
  } else if (esito.id && esito.doppione) {
    await supabase.from("fatture_ricevute").update({ note: null }).eq("id", esito.id).like("note", "Dati incompleti (lotto):%");
  }
  return { ...esito, altre, altreErrori };
}
