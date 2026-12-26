import type { RitenutaBonifico } from "@/lib/fatturazione/bonificiParlanti";
import type { Installment } from "@/lib/orderUtils";
import { calculateGrossFromNet } from "@/lib/vatUtils";
import type { FatturaCommessa } from "./fattureCommessa";
import { vociIncassi } from "./elencoIncassi";
import { isDocumentoEmesso, isNotaCredito, isTipoVendita } from "@/lib/fatturazione/registroVendite";

const centesimi = (valore: number | string | null | undefined) => Math.round((Number(valore) || 0) * 100);

export function quadraturaCassaCommessa(
  residuoContratto: number,
  rate: Installment[],
  documenti: FatturaCommessa[],
  ritenutaSal: number,
  iva: number | null,
) {
  const rateAperte = vociIncassi(rate, documenti).reduce((totale, voce) => {
    const rata = voce.rata;
    if (!rata || rata.is_paid) return totale;
    const residuo = rata.quota_fattura_residua != null
      ? centesimi(rata.quota_fattura_residua)
      : centesimi(rata.amount) - centesimi(rata.fattura?.importo_pagato);
    return totale + Math.max(0, residuo);
  }, 0);
  const differenza = centesimi(residuoContratto) - rateAperte;
  const garanziaLorda = iva == null ? null : calculateGrossFromNet(ritenutaSal, iva).grossAmount;
  return {
    rateAperte: rateAperte / 100,
    differenza: differenza / 100,
    coerenteConGaranzia: differenza > 0 && garanziaLorda != null && differenza === centesimi(garanziaLorda),
  };
}

export type ImportiBonificoCommessa = Pick<RitenutaBonifico, "documento_id" | "lordo" | "ritenuta" | "commissioni" | "stato">;

/** Le fatture su cui può esserci un bonifico parlante registrato: emesse qui, non stornate, non note di credito. */
export const fattureConBonifico = <T extends FatturaCommessa>(documenti: T[]) => documenti.filter(doc =>
  doc.origine !== "importata" && isTipoVendita(doc.tipo) && !isNotaCredito(doc.tipo) && isDocumentoEmesso(doc.stato) && doc.stato !== "stornata");

export function riepilogoBonificiCommessa(
  documenti: FatturaCommessa[],
  bonifici: ImportiBonificoCommessa[],
) {
  const perId = new Map(documenti.filter(d => d.origine !== "importata").map(documento => [documento.id, documento]));
  let lordo = 0;
  let ritenuta = 0;
  let commissioni = 0;
  for (const bonifico of bonifici) {
    const documento = perId.get(bonifico.documento_id);
    if (!documento || bonifico.stato === "stornata") continue;
    const totaleFattura = Math.abs(centesimi(documento.totale_documento ?? documento.totale_da_pagare));
    // La quota della fattura non dimostra la destinazione del singolo bonifico.
    // Il lettore attuale ha solo importi del documento, senza le imputazioni
    // bancarie per movimento: non presentare una proporzione come accredito.
    if (documento.quota_da_verificare || (documento.importo_associato != null &&
      (totaleFattura <= 0 || centesimi(documento.importo_associato) !== totaleFattura))) {
      return { da_verificare: true, lordo: null, ritenuta: null, commissioni: null, netto: null };
    }
    lordo += centesimi(bonifico.lordo);
    ritenuta += centesimi(bonifico.ritenuta);
    commissioni += centesimi(bonifico.commissioni);
  }
  return { da_verificare: false, lordo: lordo / 100, ritenuta: ritenuta / 100, commissioni: commissioni / 100, netto: (lordo - ritenuta - commissioni) / 100 };
}
