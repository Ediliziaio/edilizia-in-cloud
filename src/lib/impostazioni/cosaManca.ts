/**
 * Cosa manca da completare nelle impostazioni, detto solo quando si sa. Un dato non letto è `null` e la sua riga non
 * esiste: né tra le cose che mancano, né nel conto.
 */
export interface DatiAvvio {
  azienda: {
    vat_number: string | null; legal_address: string | null; logo_url: string | null;
    billing_mode: string | null; billing_mode_set_at: string | null;
  } | null;
  /** Le coordinate stampate in fattura: serve saperle solo se l'azienda fattura con Edilizia in Cloud. */
  iban: boolean | null;
  squadre: number | null;
  condizioni: number | null;
}

export interface PuntoAvvio {
  /** La pagina delle impostazioni dove si completa: la riga c'è solo per chi quella pagina la può aprire. */
  sezione: string;
  to: string;
  titolo: string;
  perche: string;
  fatto: boolean;
}

const BASE = "/azienda/impostazioni";
const pieno = (v: string | null | undefined): boolean => Boolean(v?.trim());

export function puntiAvvio(d: DatiAvvio): PuntoAvvio[] {
  const punti: PuntoAvvio[] = [];
  const a = d.azienda;
  if (a) {
    punti.push({ sezione: "profilo", to: `${BASE}/profilo`, titolo: "Dati dell'azienda", perche: "Partita IVA e sede compaiono sui documenti", fatto: pieno(a.vat_number) && pieno(a.legal_address) });
    punti.push({ sezione: "fatturazione", to: `${BASE}/fatturazione`, titolo: "Come fatturi", perche: "Con Edilizia in Cloud o con un altro programma", fatto: pieno(a.billing_mode_set_at) });
    if (a.billing_mode === "native" && pieno(a.billing_mode_set_at) && d.iban !== null)
      punti.push({ sezione: "fatturazione", to: `${BASE}/fatturazione?tab=nativa&sezione=pagamenti`, titolo: "Dove incassi", perche: "Manca l'IBAN in fattura", fatto: d.iban });
  }
  if (d.squadre !== null) punti.push({ sezione: "calendari-lavori", to: `${BASE}/calendari-lavori`, titolo: "Squadre", perche: "Servono per programmare i lavori", fatto: d.squadre > 0 });
  if (d.condizioni !== null) punti.push({ sezione: "contratti-e-condizioni", to: `${BASE}/contratti-e-condizioni`, titolo: "Condizioni e firma", perche: "Il testo che il cliente firma", fatto: d.condizioni > 0 });
  if (a) punti.push({ sezione: "profilo", to: `${BASE}/profilo#logo`, titolo: "Logo aziendale", perche: "Compare su preventivi ed email", fatto: pieno(a.logo_url) });
  return punti;
}
