import { totaleConIva } from "./dettaglioUscita";

export interface Riscontro {
  costo: string;
  revisione?: string | null;
  ultimo_id?: number;
  autorizzato?: boolean;
  scadenze_pagato?: number | null;
  cantiere: string | null;
  saldo: { pagato: number; residuo: number; verifica: boolean } | null;
  allegati: number;
  letta: boolean;
  protocollo: string | null;
  netto: number | null;
  movimenti: number | null;
  contabile: boolean;
  mancanti: number | null;
  anomalie: number | null;
  scritture: string | null;
}

// Il saldo di prima nota esclude compensazioni e prove bancarie senza scrittura.
// Uno scarto richiede verifica, non autorizza mai a registrare un secondo pagamento.
export function verificaUscita(u: { amount: number; vat_rate: number | null; is_paid: boolean }, r?: Riscontro, attiva?: boolean) {
  const totale = Math.round(totaleConIva(u.amount, u.vat_rate).totale * 100);
  const saldo = r?.netto == null ? null : Math.round(r.netto * 100);
  const scarto = saldo !== null && (saldo < 0 || saldo > totale || (u.is_paid ? saldo !== totale || !r?.movimenti : saldo === totale));
  const prima = saldo === null ? "Non disponibile" : !r?.movimenti ? (u.is_paid ? "Manca movimento" : "In attesa")
    : scarto ? "Importo da verificare" : saldo === 0 ? "Stornata" : saldo < totale ? "Parziale" : "Registrata";
  const contabile = attiva === false ? "Disattivata" : !r?.contabile || attiva == null ? "Non disponibile"
    : !r.movimenti ? "—" : r.anomalie ? "Da verificare" : r.mancanti ? "Scrittura mancante" : "Registrata";
  const scadenzaIncoerente = saldo !== null && r?.scadenze_pagato != null && Math.round(r.scadenze_pagato * 100) > saldo;
  const verifica = !!r && (!r.protocollo || !r.cantiere || scarto || scadenzaIncoerente || !!r.saldo?.verifica || (!!attiva && r.contabile && !!(r.mancanti || r.anomalie)));
  const esito = verifica ? "Da verificare" : saldo === null || attiva == null || (attiva && !r?.contabile) ? "Non disponibile"
    : r?.revisione === "approvata" ? "Approvata" : r?.revisione === "verificata" ? "Verificata" : "Coerente";
  const stato = contabile === "Registrata" ? "Contabilizzata" : contabile;
  return {
    verifica, esito, stato, cantiere: r?.cantiere, pagato: r?.saldo?.pagato, residuo: r?.saldo?.residuo,
    allegati: r?.allegati, letta: r?.letta,
    protocollo: r?.protocollo, prima, contabile, netto: saldo === null ? null : saldo / 100, scritture: r?.scritture,
  };
}
