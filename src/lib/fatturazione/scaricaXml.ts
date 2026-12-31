import { supabase } from "@/integrations/supabase/client";
import { generateFatturaPAXML } from "@/lib/fatturazione/generateXML";
import type { AnagraficaAzienda, DocumentoFiscale } from "@/types/fatturazione";
import { leggiOriginaleEmessa, scaricaFileOriginale } from "./originaleEmessaImportata";

const TIPI_INVERSIONE = ["reverse_charge_interno", "integrazione_servizi_estero", "integrazione_beni_ue", "integrazione_beni_extra_ue"];

/**
 * Cosa non va nell'XML di una fattura PA che si sta per scaricare. Senza Codice
 * Univoco Ufficio il generatore scrive «000000» e la PEC: «Scarica XML» lo
 * produceva in silenzio, e solo l'invio lo bloccava (15/11/2026).
 */
export function avvisiXmlPa(doc: Pick<DocumentoFiscale, "tipo" | "cliente_snapshot">): string[] {
  const snap = doc.cliente_snapshot;
  if (!snap || snap.tipo_cliente !== "PA" || TIPI_INVERSIONE.includes(doc.tipo)) return [];
  const codice = String(snap.codice_sdi ?? "").trim().toUpperCase();
  if (/^[A-Z0-9]{6}$/.test(codice) && codice !== "000000") return [];
  return [
    codice.length === 7
      ? `Il codice destinatario «${codice}» ha 7 caratteri, quelli di un'azienda: a una PA serve il Codice Univoco Ufficio di 6 caratteri.`
      : "Manca il Codice Univoco Ufficio dell'ente (6 caratteri): l'XML esce con «000000» e lo SDI non saprebbe a quale ufficio consegnarla.",
  ];
}

/** Come fa l'invio: nota di credito e integrazione dichiarano la fattura che rettificano. */
async function conFatturaCollegata(doc: DocumentoFiscale): Promise<DocumentoFiscale> {
  const legge = async (tabella: string, id: string, numero: string, data: string) => {
    const { data: r } = await supabase.from(tabella as never).select(`${numero}, ${data}` as never).eq("id", id).maybeSingle();
    const riga = r as Record<string, string> | null;
    return riga?.[numero] ? { ...doc, fattura_collegata: { numero: riga[numero], data: riga[data] } } as DocumentoFiscale : doc;
  };
  if (doc.fattura_ricevuta_id) return legge("fatture_ricevute", doc.fattura_ricevuta_id, "numero_fattura", "data_fattura");
  if (["nota_credito", "nota_debito"].includes(doc.tipo) && doc.documento_correlato_id) {
    return legge("documenti_fiscali", doc.documento_correlato_id, "numero", "data_emissione");
  }
  return doc;
}

export function usaOriginale(doc: DocumentoFiscale) {
  return !!doc.sdi_file_xml_url || !!doc.sdi_identificativo ||
    (String(doc.sdi_stato ?? "").toUpperCase() !== "NS" &&
      (!!doc.sdi_id_trasmissione || ["inviata_sdi", "consegnata", "accettata"].includes(doc.stato)));
}

const errore = "XML originale SdI non verificabile. Riprova o recuperalo dal cassetto fiscale.";

export function esigiOriginaleSeTrasmesso(doc: DocumentoFiscale): void {
  if (usaOriginale(doc) && (!doc.id || !doc.company_id)) throw new Error(errore);
}

export async function originaleSdi(id: string, company_id: string) {
  if (!id || !company_id) throw new Error(errore);
  const { data, error, response } = await supabase.functions.invoke<Blob>("originale-sdi", {
    body: { id, company_id },
  });
  const nome = response?.headers.get("content-disposition")
    ?.match(/^attachment; filename="([a-z]{2}[a-z0-9]{2,28}_[a-z0-9]{1,5}\.xml(?:\.p7m)?)"$/i)?.[1];
  if (error || !data?.size || !nome) throw new Error(errore);
  return { file: data, nome };
}

export async function scaricaXmlFattura(
  doc: DocumentoFiscale,
  _azienda?: AnagraficaAzienda | null,
): Promise<void> {
  if (!usaOriginale(doc)) throw new Error("Nessun originale SdI disponibile. Consulta l’anteprima XML del documento.");
  const { file, nome } = await originaleSdi(doc.id, doc.company_id);
  scaricaFileOriginale(file, nome);
}

export async function leggiXmlFattura(
  doc: DocumentoFiscale,
  azienda: AnagraficaAzienda | null | undefined,
): Promise<{ xml: string; partito: boolean }> {
  esigiOriginaleSeTrasmesso(doc);
  if (usaOriginale(doc)) {
    const { file, nome } = await originaleSdi(doc.id, doc.company_id);
    if (/\.p7m$/i.test(nome)) throw new Error("File firmato. Scarica l’originale P7M.");
    return { xml: await file.text(), partito: true };
  }
  if (!azienda) throw new Error("Dati dell'azienda non ancora caricati: riprova tra un attimo.");
  return { xml: generateFatturaPAXML(await conFatturaCollegata(doc), azienda), partito: false };
}

type RigaXml = { id: string; numero: string; origine?: string; data_emissione?: string; senzaFile?: boolean };

export async function originalePerZip(d: RigaXml, companyId: string) {
  if (d.origine !== "importata") return originaleSdi(d.id, companyId);
  if (d.senzaFile) throw new Error(errore);
  const { data, error } = await supabase.from("invoices")
    .select("invoice_number,issue_date,external_xml_url,external_xml_body_index")
    .eq("company_id", companyId).eq("id", d.id).is("deleted_at", null).single();
  if (error || !data?.external_xml_url || data.invoice_number !== d.numero || data.issue_date !== d.data_emissione)
    throw new Error(errore);
  const originale = await leggiOriginaleEmessa(data.external_xml_url, companyId);
  const { leggiFatturaPA } = await import("../../../supabase/functions/_shared/fatturapaReader");
  const fattura = leggiFatturaPA(originale.xml, new DOMParser(), data.external_xml_body_index ?? 0);
  if (!fattura || fattura.numero !== d.numero || fattura.data !== d.data_emissione) throw new Error(errore);
  return { ...originale, sorgente: data.external_xml_url, indice: data.external_xml_body_index ?? 0 };
}

export async function zipOriginaliSdi(selectedDocs: readonly RigaXml[], companyId: string,
  avanzamento?: (fatti: number, mancanti: number) => void) {
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  const usati = new Map<string, { nome: string; sorgente?: string; indici: Set<number>; bytes: Uint8Array }>();
  const lotti: string[] = [];
  const mancanti: string[] = [];
  for (let i = 0; i < selectedDocs.length; i += 4) {
    const gruppo = selectedDocs.slice(i, i + 4);
    const risultati = await Promise.allSettled(gruppo.map(d => originalePerZip(d, companyId)));
    for (const [j, risultato] of risultati.entries()) {
      const d = gruppo[j];
      if (risultato.status === "rejected") {
        if (!avanzamento) throw new Error("ZIP annullato. Originale non verificabile per " + d.numero);
        mancanti.push([d.data_emissione, d.numero].join("  ").replace(/[\r\n]/g, " "));
        continue;
      }
      const { nome, file } = risultato.value;
      if (!/^[a-z0-9_-][a-z0-9_.-]*\.xml(?:\.p7m)?$/i.test(nome)) throw new Error("Nome file non valido per " + d.numero);
      const bytes = new Uint8Array(await file.arrayBuffer());
      const precedente = usati.get(nome.toLowerCase());
      const lotto = "sorgente" in risultato.value ? risultato.value : undefined;
      if (precedente) {
        if (!lotto || precedente.sorgente !== lotto.sorgente || precedente.nome !== nome ||
            precedente.indici.has(lotto.indice) || precedente.bytes.length !== bytes.length ||
            !bytes.every((byte, k) => byte === precedente.bytes[k]))
          throw new Error("ZIP annullato. Nome duplicato per " + d.numero);
        precedente.indici.add(lotto.indice);
        lotti.push(nome + " include anche " + d.numero.replace(/[\r\n]/g, " "));
        continue;
      }
      usati.set(nome.toLowerCase(), { nome, bytes, sorgente: lotto?.sorgente, indici: new Set(lotto ? [lotto.indice] : []) });
      zip.file(nome, bytes);
    }
    avanzamento?.(i + gruppo.length, mancanti.length);
  }
  if (!usati.size) throw new Error("Nessun originale disponibile per i documenti selezionati.");
  if (lotti.length) zip.file("Lotti.txt", [usati.size + " file per " + (selectedDocs.length - mancanti.length) + " documenti", ...lotti].join("\r\n"));
  if (mancanti.length) zip.file("Documenti-senza-originale.txt", ["Originali assenti o non verificabili", "Data  Numero", ...mancanti].join("\r\n"));
  return zip.generateAsync({ type: "blob", compression: "DEFLATE" });
}
