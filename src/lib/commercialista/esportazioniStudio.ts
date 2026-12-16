/** Documenti di uno o più clienti in un solo zip, con gli stessi esportatori delle pagine dell'azienda. */
import { supabase } from "@/integrations/supabase/client";
import { creaXlsx } from "@/lib/controlloGestione/exportXlsx";
import { righeExcelIva, type RigaIva } from "@/lib/contabilita/registroIva";
import type { CodiceIva } from "@/lib/contabilita/ivaCodici";
import { caricaRegistroVendite } from "@/lib/fatturazione/caricaRegistroVendite";
import { creaXmlRicevuteZip } from "@/lib/fatturazione/esportaRicevute";
import { fiscalRows, fiscalTotals, SALES_TYPES, type FiscalDocument, type FiscalRow } from "@/lib/fatturazione/fiscalWorkspace";
import { leggiDocumentiIva } from "@/lib/fatturazione/leggiDocumentiIva";
import { documentoNelRegistro } from "@/lib/fatturazione/registroVendite";
import { zipOriginaliSdi } from "@/lib/fatturazione/scaricaXml";
import { creaCsv, dataBreve } from "@/lib/periodoReport";
import { readAllPages } from "@/lib/personale/readAllPages";

export const COSA_ESPORTARE = [
  { value: "vendite", label: "Registro IVA vendite", nota: "Excel" },
  { value: "acquisti", label: "Registro IVA acquisti", nota: "Excel, per data di detrazione" },
  { value: "ricevute_xml", label: "XML delle fatture ricevute", nota: "File originali, per data fattura" },
  { value: "emesse_xml", label: "XML delle fatture emesse", nota: "File trasmessi allo SdI" },
] as const;
export type CosaEsportare = (typeof COSA_ESPORTARE)[number]["value"];

export interface EsitoEsportazione { cliente: string; cosa: string; stato: "ok" | "avviso" | "vuoto" | "errore"; dettaglio: string }

export const nomeSicuro = (v: string) => v.normalize("NFC").replace(/[\\/:*?"<>|]+/g, " ").split("").filter((c) => c.charCodeAt(0) > 31).join("").replace(/\s+/g, " ").replace(/^[. ]+|[. ]+$/g, "").slice(0, 80) || "Cliente";

/** Due clienti con lo stesso nome non finiscono nella stessa cartella. */
export function cartelle(clienti: { id: string; nome: string }[]): Map<string, string> {
  const usate = new Set<string>(), out = new Map<string, string>();
  for (const c of clienti) {
    const base = nomeSicuro(c.nome);
    let nome = base;
    for (let n = 2; usate.has(nome.toLowerCase()); n++) nome = `${base} (${n})`;
    usate.add(nome.toLowerCase());
    out.set(c.id, nome);
  }
  return out;
}

/** Perché un file non è uscito, detto a chi lavora nello studio. */
export function motivoEsportazione(errore: unknown): string {
  const e = errore as { code?: string; message?: string } | null;
  if (/potenzialmente sovrapposti/i.test(e?.message ?? "")) return "Ci sono possibili doppioni da risolvere in Fatture emesse: finché restano, il registro non si può calcolare.";
  if (e?.code === "42501" || /permission|accesso negato/i.test(e?.message ?? "")) return "La delega non permette di leggere questi documenti.";
  if (/^(Importi del registro|Nessun originale|ZIP annullato|Registro vendite)/.test(e?.message ?? "")) return e!.message!;
  return "Lettura non riuscita. Riprova solo con questo cliente.";
}

const NON_EMESSI = new Set(["bozza", "draft", "annullata", "annullato", "cancelled", "canceled", "void", "deleted", "rifiutata", "in_invio", "errore"]);
const COLONNE = [
  { header: "Data documento", key: "data", width: 14 }, { header: "Data periodo", key: "periodo", width: 14 },
  { header: "Numero", key: "numero", width: 16 }, { header: "Protocollo", key: "protocollo", width: 18 },
  { header: "Sezionale", key: "sezionale", width: 24 }, { header: "Data registrazione", key: "registrazione", width: 18 },
  { header: "Controparte", key: "controparte", width: 38 }, { header: "Imponibile", key: "imponibile", type: "number", width: 15 },
  { header: "Imposta", key: "imposta", type: "number", width: 14 }, { header: "Aliquota", key: "aliquota", width: 10 },
  { header: "Natura", key: "natura", width: 10 }, { header: "Titolo di inapplicabilità", key: "titolo_inapplicabilita", width: 28 },
  { header: "Norma", key: "norma", width: 34 }, { header: "Nota", key: "nota", width: 34 }, { header: "Da verificare", key: "verifica", width: 50 },
];

async function leggiVendite(azienda: string, dal: string, al: string) {
  const righe = await leggiDocumentiIva<FiscalDocument>(azienda, dal, al);
  return righe.filter((d) => SALES_TYPES.includes(d.tipo ?? "") && !!d.stato && !NON_EMESSI.has(d.stato));
}
const leggiAcquisti = async (azienda: string, dal: string, al: string) => (await readAllPages((da, a) => supabase.from("fatture_ricevute_periodo_iva" as never)
  .select("id,numero_fattura,data_fattura,data_ricezione_sdi,data_detrazione,tipo_documento,cedente_ragione_sociale,imponibile_totale,iva_totale,totale_documento,riepilogo_iva,aliquota_reverse_charge,ricezione_dichiarata_il,ricezione_origine,integrazione,detraibilita_percentuale")
  .eq("company_id", azienda).gte("data_detrazione", dal).lte("data_detrazione", al).in("stato", ["non_letta", "letta", "contabilizzata"])
  .order("data_detrazione").order("id").range(da, a))) as unknown as FiscalDocument[];

type Protocollo = { sezionale_id: string; documento_id: string; lato: string; anno: number; numero: number; data_registrazione: string };
/** Protocolli, sezionali e codici IVA. */
async function leggiRegistri(azienda: string) {
  // Con una delega di sola lettura il server li darebbe vuoti: va detto, non lasciato in bianco.
  const permesso = await supabase.rpc("contabilita_puo_leggere", { p_company: azienda });
  if (permesso.error) throw permesso.error;
  if (permesso.data !== true) return { leggibili: false, protocolli: new Map<string, Protocollo>(), sezionali: new Map<string, { codice: string; nome: string }>(), codici: [] as CodiceIva[] };
  const [protocolli, sezionali, codici] = await Promise.all([
    readAllPages((da, a) => supabase.from("iva_protocolli" as never).select("sezionale_id,documento_id,lato,anno,numero,data_registrazione").eq("company_id", azienda).is("annullato_il", null).order("id").range(da, a)),
    supabase.from("iva_sezionali" as never).select("id,codice,nome").eq("company_id", azienda),
    supabase.from("iva_codici" as never).select("id,codice,descrizione,aliquota,lato,regime,detraibile_percentuale,natura_sdi,registro,attivo,norma").eq("company_id", azienda).order("codice"),
  ]);
  if (sezionali.error) throw sezionali.error;
  if (codici.error) throw codici.error;
  return {
    leggibili: true,
    protocolli: new Map((protocolli as unknown as Protocollo[]).map((p) => [`${p.lato}:${p.documento_id}`, p])),
    sezionali: new Map(((sezionali.data ?? []) as unknown as { id: string; codice: string; nome: string }[]).map((s) => [s.id, s])),
    codici: ((codici.data ?? []) as unknown as CodiceIva[]).map((c) => ({ ...c, aliquota: c.aliquota === null ? null : Number(c.aliquota), detraibile_percentuale: Number(c.detraibile_percentuale ?? 100) })),
  };
}
type Registri = Awaited<ReturnType<typeof leggiRegistri>>;

function excelRegistro(righe: FiscalRow[], registri: Registri, lato: "vendite" | "acquisti", nome: string, dal: string, al: string) {
  const complete = righe.map((r): RigaIva => {
    const p = r.synthetic || r.protocolAmbiguous ? undefined : registri.protocolli.get(`${r.side}:${r.documentId}`);
    const s = p && registri.sezionali.get(p.sezionale_id);
    return { ...r, protocol: !registri.leggibili ? "Non visibile con questa delega" : r.protocolAmbiguous ? "Da verificare" : p ? `${s?.codice ?? ""} ${p.numero}/${p.anno}`.trim() : "", section: s ? `${s.codice} · ${s.nome}` : "", registrationDate: p?.data_registrazione ?? "" };
  });
  const celle = righeExcelIva(complete, { codici: registri.codici.length ? registri.codici : null })
    // Un importo che manca resta vuoto: zero direbbe che non c'era niente da pagare.
    .map((c, i) => ({ ...c, imponibile: righe[i].base === null ? null : c.imponibile, imposta: righe[i].tax === null ? null : c.imposta, verifica: righe[i].issues.join(" · ") }));
  return creaXlsx({
    brand: { company_name: nome, title: lato === "vendite" ? "Registro IVA vendite" : "Registro IVA acquisti", subtitle: `Dal ${dataBreve(dal)} al ${dataBreve(al)}` },
    sheets: [{ name: "Registro IVA", rows: celle as unknown[], columns: COLONNE }] as never,
  });
}

const doc = (n: number) => `${n} ${n === 1 ? "documento" : "documenti"}`;

export async function esportaClienti(o: {
  clienti: { id: string; nome: string }[]; dal: string; al: string; cosa: ReadonlySet<CosaEsportare>;
  avanzamento?: (testo: string, fatti: number, totale: number) => void; fermato?: () => boolean;
}): Promise<{ blob: Blob | null; esiti: EsitoEsportazione[] }> {
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip(), esiti: EsitoEsportazione[] = [], riepilogo: (string | number | null)[][] = [];
  const nomi = cartelle(o.clienti), periodo = `${o.dal}_${o.al}`;
  const voci = COSA_ESPORTARE.filter((c) => o.cosa.has(c.value));
  const totale = o.clienti.length * voci.length;
  let fatti = 0, file = 0;

  // Uno alla volta: letture leggere e, se un cliente va male, gli altri escono lo stesso.
  for (const c of o.clienti) {
    const cartella = nomi.get(c.id)!, numeri: Record<"vendite" | "acquisti", (number | null)[]> = { vendite: [null, null, null], acquisti: [null, null, null] };
    let registri: Promise<Registri> | undefined;
    for (const v of voci) {
      if (o.fermato?.()) return { blob: null, esiti };
      o.avanzamento?.(`${c.nome}: ${v.label}`, fatti, totale);
      const esito = (stato: EsitoEsportazione["stato"], dettaglio: string) => esiti.push({ cliente: c.nome, cosa: v.label, stato, dettaglio });
      const metti = (nome: string, blob: Blob) => { zip.file(`${cartella}/${nome}`, blob.arrayBuffer()); file++; };
      try {
        if (v.value === "vendite" || v.value === "acquisti") {
          const lato = v.value;
          // L'integrazione di una ricevuta sta anche nelle vendite: per quel registro servono entrambi i lati.
          const acquisti = await leggiAcquisti(c.id, o.dal, o.al);
          const righe = fiscalRows(lato === "vendite" ? await leggiVendite(c.id, o.dal, o.al) : [], acquisti).filter((r) => r.side === lato);
          const t = fiscalTotals(righe);
          numeri[lato] = [t.count, t.base === null ? null : t.base / 100, t.tax === null ? null : t.tax / 100];
          if (righe.length === 0) esito("vuoto", "Nessun documento nel periodo");
          else {
            registri ??= leggiRegistri(c.id);
            const letti = await registri;
            metti(`registro-iva-${lato}-${periodo}.xlsx`, await excelRegistro(righe, letti, lato, c.nome, o.dal, o.al));
            const daVerificare = new Set(righe.filter((r) => r.issues.length).map((r) => r.documentId)).size;
            esito(daVerificare || !letti.leggibili ? "avviso" : "ok", [doc(t.count), daVerificare > 0 && `${daVerificare} da verificare (ultima colonna)`, !letti.leggibili && "protocolli non visibili con questa delega"].filter(Boolean).join(", "));
          }
        } else if (v.value === "ricevute_xml") {
          const righe = await readAllPages((da, a) => supabase.from("fatture_ricevute").select("id,data_fattura,numero_fattura,cedente_ragione_sociale,cedente_piva")
            .eq("company_id", c.id).gte("data_fattura", o.dal).lte("data_fattura", o.al).neq("stato", "rifiutata").order("data_fattura").order("id").range(da, a));
          const r = await creaXmlRicevuteZip(supabase, c.id, righe as never);
          if (!r.blob) esito("vuoto", "Nessuna fattura nel periodo");
          else {
            metti(`fatture-ricevute-xml-${periodo}.zip`, r.blob);
            esito(r.senzaXml ? "avviso" : "ok", `${r.inclusi} file${r.senzaXml ? `, ${r.senzaXml} senza originale (elenco in LEGGIMI.txt)` : ""}`);
          }
        } else {
          const righe = (await caricaRegistroVendite(c.id)).filter((d) => d.data_emissione >= o.dal && d.data_emissione <= o.al && documentoNelRegistro(d));
          if (righe.length === 0) esito("vuoto", "Nessuna fattura nel periodo");
          else {
            let mancano = 0;
            metti(`fatture-emesse-xml-${periodo}.zip`, await zipOriginaliSdi(righe, c.id, (_, m) => { mancano = m; }));
            esito(mancano ? "avviso" : "ok", `${righe.length - mancano} file${mancano ? `, ${mancano} senza originale (elenco in Documenti-senza-originale.txt)` : ""}`);
          }
        }
      } catch (e) {
        esito("errore", motivoEsportazione(e));
      }
      fatti++;
    }
    if (o.cosa.has("vendite") || o.cosa.has("acquisti")) riepilogo.push([c.nome, ...numeri.vendite, ...numeri.acquisti]);
  }
  o.avanzamento?.("Preparo il file", totale, totale);
  if (file === 0) return { blob: null, esiti };
  if (riepilogo.length) zip.file("Riepilogo.csv", creaCsv(["Cliente", "Documenti vendite", "Imponibile vendite", "IVA vendite", "Documenti acquisti", "Imponibile acquisti", "IVA acquisti"], riepilogo));
  zip.file("Esito.csv", creaCsv(["Cliente", "Documento", "Esito", "Dettaglio"], esiti.map((e) => [e.cliente, e.cosa, { ok: "Completo", avviso: "Da controllare", vuoto: "Vuoto", errore: "Non esportato" }[e.stato], e.dettaglio])));
  return { blob: await zip.generateAsync({ type: "blob", compression: "DEFLATE" }), esiti };
}
