import type { RfqSupplier } from "@/hooks/useSupplierRfqs";
export const TRASPORTO_LABELS: Record<string, string> = {
  da_confermare: "Da confermare",
  incluso: "Incluso",
  extra: "Extra",
  ritiro: "Ritiro a cura dell’impresa",
};

export function coperturaOfferta(
  totaleDocumento: number | null,
  righe: { somma: number; quotate: number; indisponibili: number },
  numeroVoci: number,
) {
  const daRighe = righe.quotate > 0;
  const senzaVociDisponibili = !daRighe && righe.indisponibili > 0;
  return {
    daRighe,
    senzaVociDisponibili,
    totale: daRighe ? righe.somma : totaleDocumento == null ? null : Number(totaleDocumento),
    righeCoperte: !daRighe && !senzaVociDisponibili && totaleDocumento != null ? numeroVoci : righe.quotate,
  };
}

/** Perché un'offerta ricevuta non entra nel confronto: la prima cosa da completare. */
export function motivoNonConfrontabile(offerta: ReturnType<typeof confrontoOfferta>, daAbbinare?: boolean) {
  if (offerta.confrontabile) return null;
  if (daAbbinare) return "Fornitore da confermare";
  if (offerta.scaduta) return "Offerta scaduta";
  if (!offerta.completa) return "Voci da quotare";
  if (!offerta.trasportoNoto) return "Trasporto da definire";
  return "Importo da verificare";
}

/** Totale documento = complessivo netto, già comprensivo del trasporto. Non sommarlo due volte. */
export function confrontoOfferta(
  f: Pick<
    RfqSupplier,
    | "status"
    | "totale_offerto"
    | "validita_offerta"
    | "trasporto_tipo"
    | "costo_trasporto"
  > & { aggancio_da_confermare?: boolean },
  righe: { totale: number | null; righeCoperte: number; daRighe?: boolean },
  numeroVoci: number,
  oggi: string,
) {
  const scaduta = !!f.validita_offerta && f.validita_offerta < oggi;
  const trasportoNoto =
    ["incluso", "ritiro"].includes(f.trasporto_tipo ?? "") ||
    (f.trasporto_tipo === "extra" && f.costo_trasporto != null);
  const extra =
    f.trasporto_tipo === "extra" ? Number(f.costo_trasporto ?? 0) : 0;
  const totale =
    f.totale_offerto != null
      ? Number(f.totale_offerto)
      : righe.totale != null
        ? righe.totale + extra
        : null;
  const daRighe = righe.daRighe === false ? null : righe.totale;
  const centesimi = totale == null ? null : Math.round(totale * 100);
  const coerente =
    f.totale_offerto == null ||
    daRighe == null ||
    Math.abs(Math.round(Number(f.totale_offerto)*100) - Math.round((daRighe + extra)*100)) <= 2;
  const completa = numeroVoci > 0 && righe.righeCoperte === numeroVoci;
  return {
    totale: centesimi == null ? null : centesimi / 100,
    scaduta,
    trasportoNoto,
    coerente,
    completa,
    confrontabile:
      f.status === "risposta" &&
      !f.aggancio_da_confermare &&
      completa &&
      !scaduta &&
      trasportoNoto &&
      coerente &&
      centesimi != null && Number.isSafeInteger(centesimi) && centesimi > 0,
  };
}
