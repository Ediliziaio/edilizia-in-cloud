import { z } from "zod";

export const id = z.string().trim().min(1).max(120).regex(/^[\p{L}\p{N}_.:/ -]+$/u);
export const importo = z.number().int().min(-1e12).max(1e12);
export const positivo = importo.nonnegative();
export const periodo = z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/);
export const evento = z.strictObject({
  id,
  conto: id,
  riferimento: id,
  importo: positivo,
  esito: z.enum(["addebitato", "respinto", "ritorno", "pendente", "accettato", "incerto"]),
  data: z.iso.date().optional(),
});
export type Evento = z.infer<typeof evento>;

// Profilo di confronto locale per estratti e notifiche SEPA EUR, senza ordini di pagamento.
export function leggiFlusso(xml: string): Evento[] {
  if (xml.length > 3000000 || /<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error("XML non ammesso");
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const root = doc.documentElement;
  const ns = root.namespaceURI ?? "";
  if (
    root.localName !== "Document" ||
    !/^urn:iso:std:iso:20022:tech:xsd:(?:camt\.05[34]|pain\.002)\.001\.\d{2}$/.test(ns) ||
    doc.querySelector("parsererror")
  ) throw Error("Formato ISO non riconosciuto");
  const tutti = (e: Element, k: string) => Array.from(e.getElementsByTagNameNS(ns, k));
  const uno = (e: Element, k: string) => {
    const v = tutti(e, k);
    if (v.length !== 1) throw Error("Dato assente o ambiguo · " + k);
    return v[0];
  };
  const testo = (e: Element, k: string) => uno(e, k).textContent?.trim() ?? "";
  const campo = (e: Element, k: string) =>
    Array.from(e.children).find((c) => c.namespaceURI === ns && c.localName === k);
  const euro = (e: Element | undefined) => {
    const t = e?.textContent?.trim() ?? "";
    if (!e || e.getAttribute("Ccy") !== "EUR" || !/^\d{1,10}(\.\d{1,2})?$/.test(t) || Number(t) <= 0) {
      throw Error("Importo EUR non valido");
    }
    return Math.round(Number(t) * 100);
  };
  const rows: Evento[] = [];
  const add = (e: Evento) => {
    if (/^(NOTPROVIDED|NONREF|N\/A)$/i.test(e.riferimento) || !e.riferimento.trim()) {
      throw Error("Riferimento univoco mancante");
    }
    rows.push(evento.parse(e));
  };
  if (ns.includes("pain.002")) {
    const report = uno(root, "CstmrPmtStsRpt");
    const msg = testo(uno(report, "GrpHdr"), "MsgId");
    for (const r of tutti(report, "TxInfAndSts")) {
      const stato = testo(r, "TxSts"), ref = testo(r, "OrgnlEndToEndId");
      const originale = uno(r, "OrgnlTxRef");
      const conto = testo(uno(originale, "DbtrAcct"), "IBAN");
      add({
        id: msg + "/" + ref,
        conto,
        riferimento: ref,
        importo: euro(uno(originale, "InstdAmt")),
        esito: stato === "RJCT"
          ? "respinto"
          : stato === "PDNG"
          ? "pendente"
          : /^AC/.test(stato)
          ? "accettato"
          : "incerto",
      });
    }
  } else {
    for (const s of tutti(root, ns.includes("camt.053") ? "Stmt" : "Ntfctn")) {
      const conto = testo(uno(s, "Acct"), "IBAN");
      for (const entry of tutti(s, "Ntry")) {
        const importo = euro(campo(entry, "Amt"));
        const stato = campo(entry, "Sts")?.textContent?.trim();
        const data = campo(entry, "BookgDt")?.textContent?.trim().slice(0, 10);
        const verso = campo(entry, "CdtDbtInd")?.textContent?.trim();
        const dett = tutti(entry, "TxDtls");
        const key = campo(entry, "AcctSvcrRef")?.textContent?.trim() ||
          campo(entry, "NtryRef")?.textContent?.trim();
        if (!key || !dett.length || !data) throw Error("Movimento privo di riferimento, data o dettaglio");
        let somma = 0;
        for (const d of dett) {
          const ref = testo(d, "EndToEndId");
          const importi = tutti(d, "TxAmt");
          const quota = importi.length
            ? euro(uno(uno(d, "TxAmt"), "Amt"))
            : dett.length === 1
            ? importo
            : euro(campo(d, "Amt"));
          somma += quota;
          const ritorno = campo(entry, "RvslInd")?.textContent?.trim() === "true" ||
            tutti(d, "RtrInf").length > 0;
          add({
            id: key + "/" + ref,
            conto,
            riferimento: ref,
            importo: quota,
            data,
            esito: stato !== "BOOK"
              ? "pendente"
              : ritorno && verso === "CRDT"
              ? "ritorno"
              : !ritorno && verso === "DBIT"
              ? "addebitato"
              : "incerto",
          });
        }
        if (somma !== importo) throw Error("Dettaglio diverso dal totale della distinta");
      }
    }
  }
  if (!rows.length || rows.length > 5000) throw Error("Numero di righe non ammesso");
  if (new Set(rows.map((r) => r.conto + "|" + r.id)).size !== rows.length) {
    throw Error("Righe ripetute nel file");
  }
  return rows;
}

export function integra(prima: Evento[], nuovi: Evento[]) {
  const m = new Map<string, Evento>();
  for (const e of [...prima, ...nuovi]) {
    const k = e.conto + "|" + e.id;
    const vecchio = m.get(k);
    if (vecchio && JSON.stringify(evento.parse(vecchio)) !== JSON.stringify(evento.parse(e))) {
      throw Error("Riferimento già presente con dati diversi");
    }
    m.set(k, e);
  }
  return [...m.values()];
}

export function regolato(eventi: Evento[], conto: string, ref: string, atteso: number) {
  const rows = eventi.filter((e) => e.conto === conto && e.riferimento === ref);
  const addebiti = rows.filter((e) => e.esito === "addebitato");
  if (!rows.length || rows.some((e) => e.importo !== atteso || e.esito === "incerto") || addebiti.length > 1) {
    return "verificare";
  }
  if (rows.some((e) => e.esito === "ritorno" || e.esito === "respinto")) return "riaprire";
  return addebiti.length === 1 && addebiti[0].data ? "regolato" : "in attesa";
}
