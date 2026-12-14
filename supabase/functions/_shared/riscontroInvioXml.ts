import { leggiXml } from "./xmlMinimo.ts";
import { gruppiXml } from "./pagamentiXml.ts";

type Rata = {
  anticipo_xml?: boolean;
  metodo_pagamento?: string;
  importo?: number;
  data_scadenza?: string;
  iban?: string;
};
type Documento = {
  riepilogo_iva?: Array<{ aliquota?: string | number; natura?: string; imponibile?: number; imposta?: number }>;
  numero?: string;
  data_emissione?: string;
  totale_documento?: number;
  totale_da_pagare?: number;
  metodo_pagamento_codice?: string;
  data_scadenza?: string;
  scadenze_pagamento?: Rata[];
  iban_pagamento?: string;
};

const cent = (n: unknown) => Math.round(Number(n) * 100);
function controlla(ok: boolean, campo: string): asserts ok {
  if (!ok) throw new Error("Invio sospeso. Verifica XML non superata per " + campo + ".");
}

// Sul file definitivo, dopo il claim e prima di archiviare o chiamare il provider.
export function riscontroInvioXml(xml: string, doc: Documento) {
  const radice = leggiXml(xml);
  controlla(!!radice, "struttura");
  const corpi = radice.getElementsByTagName("FatturaElettronicaBody");
  controlla(corpi.length === 1, "numero documenti");
  const body = corpi[0];
  const testo = (nodo: typeof body, tag: string) => nodo.getElementsByTagName(tag)[0]?.textContent.trim() ?? "";
  const testa = body.getElementsByTagName("DatiGeneraliDocumento")[0];
  controlla(!!testa && testo(testa, "Numero") === String(doc.numero).trim(), "numero fattura");
  controlla(testo(testa, "Data") === doc.data_emissione?.slice(0, 10), "data fattura");
  const totale = testo(testa, "ImportoTotaleDocumento");
  controlla(!!totale && cent(totale) === cent(doc.totale_documento), "totale");
  const righe = body.getElementsByTagName("DatiRiepilogo");
  controlla(righe.length > 0 && righe.length === doc.riepilogo_iva?.length, "riepiloghi IVA");
  doc.riepilogo_iva.forEach((r, i) => {
    const campo = "riepilogo IVA " + (i + 1);
    const nodo = righe[i];
    for (
      const [tag, valore] of [["ImponibileImporto", r.imponibile], ["Imposta", r.imposta], [
        "AliquotaIVA",
        parseFloat(String(r.aliquota)),
      ]] as const
    ) {
      const letto = testo(nodo, tag);
      controlla(!!letto && cent(letto) === cent(valore), campo + " · " + tag);
    }
    controlla(testo(nodo, "Natura") === (r.natura || "").replace(/_/g, "."), campo + " · natura");
  });
  const base = doc.metodo_pagamento_codice;
  const rate = doc.scadenze_pagamento?.length
    ? doc.scadenze_pagamento
    : base
    ? [{ importo: doc.totale_da_pagare, data_scadenza: doc.data_scadenza }]
    : [];
  const gruppi = gruppiXml<Rata>(rate);
  const blocchi = body.getElementsByTagName("DatiPagamento");
  controlla(gruppi.length === blocchi.length, "gruppi di pagamento");
  let numero = 0;
  gruppi.forEach((g, i) => {
    const blocco = blocchi[i];
    controlla(
      testo(blocco, "CondizioniPagamento") === (g.anticipo ? "TP03" : g.rate.length > 1 ? "TP01" : "TP02"),
      "condizioni di pagamento",
    );
    const dettagli = blocco.getElementsByTagName("DettaglioPagamento");
    controlla(dettagli.length === g.rate.length, "numero rate");
    g.rate.forEach((r, k) => {
      const campo = "rata " + (++numero);
      const metodo = r.metodo_pagamento || base;
      const iban = metodo === "MP05" ? r.iban || (base === "MP05" ? doc.iban_pagamento : "") : "";
      const nodo = dettagli[k];
      const importo = testo(nodo, "ImportoPagamento");
      controlla(!!importo && cent(importo) === cent(r.importo), campo + " · importo");
      controlla(testo(nodo, "ModalitaPagamento") === metodo, campo + " · metodo");
      controlla(testo(nodo, "DataScadenzaPagamento") === (r.data_scadenza || ""), campo + " · data");
      controlla(testo(nodo, "IBAN") === (iban || "").replace(/\s/g, "").toUpperCase(), campo + " · IBAN");
    });
  });
}
