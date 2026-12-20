import { isValidIban } from "./doc-validation.ts";

type Rata = {
  metodo_pagamento?: unknown;
  iban?: unknown;
  data_scadenza?: unknown;
  anticipo_xml?: unknown;
  importo?: unknown;
};
type Piano = {
  data_scadenza?: unknown;
  metodo_pagamento_codice?: unknown;
  iban_pagamento?: unknown;
  scadenze_pagamento?: unknown;
  totale_da_pagare?: unknown;
};

export function metodoXml(valore: unknown): string {
  if (typeof valore !== "string" || !/^MP(0[1-9]|1\d|2[0-3])$/.test(valore)) {
    throw new Error("Scegli una modalità di pagamento valida prima di generare l’XML.");
  }
  return valore;
}

export function verificaPianoXml(doc: Piano) {
  const errori: string[] = [];
  if (doc.scadenze_pagamento != null && !Array.isArray(doc.scadenze_pagamento)) {
    return ["Formato delle scadenze non valido."];
  }
  const rate: Rata[] = Array.isArray(doc.scadenze_pagamento) ? doc.scadenze_pagamento : [];
  const base = doc.metodo_pagamento_codice;
  if (base) {
    try {
      metodoXml(base);
    } catch {
      errori.push("Seleziona un metodo di pagamento valido per il documento.");
    }
  }
  if (!rate.length && !base) return errori;
  const piano = rate.length ? rate : [{ importo: doc.totale_da_pagare, data_scadenza: doc.data_scadenza }];
  for (const [i, r] of piano.entries()) {
    const voce = "Rata " + (i + 1) + " — ";
    if (!r || typeof r !== "object") {
      errori.push(voce + "dati mancanti.");
      continue;
    }
    let metodo: string;
    try {
      metodo = metodoXml(r.metodo_pagamento || base);
    } catch {
      errori.push(voce + "scegli un metodo valido.");
      continue;
    }
    if (r.anticipo_xml != null && typeof r.anticipo_xml !== "boolean") {
      errori.push(voce + "verifica la condizione di anticipo.");
    }
    if (r.data_scadenza) {
      const d = String(r.data_scadenza);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(d) || !Number.isFinite(Date.parse(d)) ||
        new Date(d).toISOString().slice(0, 10) !== d
      ) {
        errori.push(voce + "controlla la data di scadenza.");
      }
    }
    if (metodo === "MP05") {
      const iban = String(r.iban || (base === "MP05" ? doc.iban_pagamento : "") || "").replace(/\s/g, "")
        .toUpperCase();
      if (
        iban &&
        (!isValidIban(iban) || iban.length < 15 ||
          (iban.startsWith("IT") && !/^IT\d{2}[A-Z]\d{10}[A-Z0-9]{12}$/.test(iban)))
      ) {
        errori.push(voce + "controlla l’IBAN del beneficiario.");
      }
    }
  }
  return errori;
}

export function gruppiXml<T extends Rata>(rate: T[]) {
  const gruppi: { anticipo: boolean; rate: T[] }[] = [];
  for (const rata of rate) {
    const anticipo = rata.anticipo_xml === true;
    const ultimo = gruppi[gruppi.length - 1];
    if (ultimo && ultimo.anticipo === anticipo) ultimo.rate.push(rata);
    else gruppi.push({ anticipo, rate: [rata] });
  }
  return gruppi;
}
