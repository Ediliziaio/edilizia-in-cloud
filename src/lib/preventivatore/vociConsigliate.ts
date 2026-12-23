/**
 * Gli avvisi del passo 2 che diventano voci del computo: amianto e sicurezza sui tetti, bagno accessibile.
 *
 * La voce si prende dal listino dell'azienda; se non c'è, nasce una voce libera SENZA prezzo, da completare.
 * Un prezzo inventato qui finirebbe nel preventivo del cliente.
 */
import { misuraDellaVoce, type MisurePasso2, type ModuloEdile, type VoceDaMisurare } from "./misurePasso2";

export interface VoceConsigliata {
  id: string;
  /** Il nome sul pulsante (chiave di traduzione). */
  nome: string;
  /** Perché: l'avviso da cui nasce (chiave di traduzione). */
  perche: string;
  /** Riconosce la voce nel listino, e nel computo per dire che c'è già. */
  riconosce: RegExp;
  /** La voce libera, quando il listino non ce l'ha. Quantità null = da definire. */
  libera: { descrizione: string; capitolo_nome: string; unita_misura: "mq" | "cad" | "corpo"; quantita: number | null };
}

const AMIANTO = "C'è amianto";
const SICUREZZA = "Lavoro in quota";
const ACCESSIBILE = "Bagno accessibile";
const CAPITOLO_AMIANTO = "Bonifica e smaltimento amianto";

const TETTI_AMIANTO: VoceConsigliata[] = [
  { id: "bonifica-amianto", nome: "Bonifica amianto", perche: AMIANTO,
    riconosce: /(?=.*\b(amiant|eternit))(?=.*\b(bonific|rimozion|rimuov|smontagg|incapsul|sovracopert))/,
    libera: { descrizione: "Bonifica e rimozione della copertura in amianto con ditta autorizzata", capitolo_nome: CAPITOLO_AMIANTO, unita_misura: "mq", quantita: null } },
  { id: "smaltimento-amianto", nome: "Smaltimento amianto", perche: AMIANTO,
    riconosce: /(?=.*\b(amiant|eternit))(?=.*\b(smaltiment|discaric|conferiment))/,
    libera: { descrizione: "Trasporto e smaltimento dell'amianto in discarica autorizzata", capitolo_nome: CAPITOLO_AMIANTO, unita_misura: "corpo", quantita: 1 } },
];
const TETTI_SICUREZZA: VoceConsigliata[] = [
  { id: "ponteggio", nome: "Ponteggio", perche: SICUREZZA, riconosce: /\bponteggi/,
    libera: { descrizione: "Montaggio, nolo e smontaggio del ponteggio", capitolo_nome: "Opere provvisionali e sicurezza", unita_misura: "corpo", quantita: 1 } },
  { id: "linea-vita", nome: "Linea vita", perche: SICUREZZA, riconosce: /\bline[ae] vita\b/,
    libera: { descrizione: "Fornitura e posa linea vita certificata", capitolo_nome: "Opere provvisionali e sicurezza", unita_misura: "corpo", quantita: 1 } },
];
const BAGNO_ACCESSIBILE: VoceConsigliata[] = [
  { id: "maniglioni", nome: "Maniglioni", perche: ACCESSIBILE, riconosce: /\b(maniglion|barr[ae] di sostegno|corrimano)/,
    libera: { descrizione: "Fornitura e posa maniglioni di sostegno", capitolo_nome: "Accessibilità", unita_misura: "cad", quantita: null } },
  { id: "piatto-filo", nome: "Piatto doccia a filo pavimento", perche: ACCESSIBILE, riconosce: /(?=.*\b(piatto|doccia)\b)(?=.*\b(a filo|filo paviment|a raso))/,
    libera: { descrizione: "Fornitura e posa piatto doccia a filo pavimento", capitolo_nome: "Accessibilità", unita_misura: "cad", quantita: 1 } },
  { id: "sanitari-accessibili", nome: "Sanitari accessibili", perche: ACCESSIBILE,
    riconosce: /(?=.*\b(sanitar|wc|vaso|lavabo|bidet))(?=.*\b(disabil|accessibil|rialzat|ergonomic|anzian|ridotta mobilita))/,
    libera: { descrizione: "Fornitura e posa sanitari accessibili (wc rialzato, lavabo ergonomico)", capitolo_nome: "Accessibilità", unita_misura: "cad", quantita: null } },
];

const pulito = (t: string | null | undefined) => (t ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");

/** «Rifacimento copertura, escluso ponteggio» non è un ponteggio; «compreso ponteggio» lo comprende ma non è la voce da aggiungere. */
const senzaEsclusi = (t: string) => t.replace(/\b(esclus|senza)\w*.*$/, "");
const senzaAccessori = (t: string) => t.replace(/\b(esclus|senza|compres|inclus)\w*.*$/, "");

/** Le voci da consigliare che nel computo non ci sono ancora. */
export function vociConsigliate(
  modulo: ModuloEdile,
  dati: { amianto?: boolean | null; accessibile?: boolean | null },
  voci: readonly { descrizione?: string | null }[],
): VoceConsigliata[] {
  const tutte = modulo === "tetti" ? [...(dati.amianto ? TETTI_AMIANTO : []), ...TETTI_SICUREZZA]
    : modulo === "bagni" && dati.accessibile ? BAGNO_ACCESSIBILE : [];
  const testi = voci.map((v) => senzaEsclusi(pulito(v.descrizione)));
  return tutte.filter((c) => !testi.some((t) => c.riconosce.test(t)));
}

export interface VoceDiListino {
  id: string; descrizione: string; unita_misura: string; prezzo_unitario: number;
  costo_materiali: number; costo_manodopera: number; capitolo_nome?: string | null; fonte?: string | null;
}

export const nelListino = (c: VoceConsigliata, listino: readonly VoceDiListino[]): VoceDiListino | null =>
  listino.find((v) => c.riconosce.test(senzaAccessori(pulito(v.descrizione)))) ?? null;

/** La voce da aggiungere, nella forma del selettore del listino (`PickedVoce`). */
export function voceDaConsiglio(c: VoceConsigliata, listino: readonly VoceDiListino[], misure: MisurePasso2, altre: readonly VoceDaMisurare[]) {
  const l = nelListino(c, listino);
  if (!l) return { ...c.libera, prezzo_unitario: 0, costo_materiali: 0, costo_manodopera: 0 };
  const capitolo_nome = l.capitolo_nome?.trim() || c.libera.capitolo_nome;
  const aCorpo = l.unita_misura === "corpo" || l.unita_misura === "a corpo";
  const quantita = misuraDellaVoce({ descrizione: l.descrizione, capitolo_nome, unita_misura: l.unita_misura }, misure, altre)?.valore
    ?? (aCorpo ? 1 : l.unita_misura === "cad" ? c.libera.quantita : null);
  return {
    descrizione: l.descrizione, capitolo_nome, unita_misura: l.unita_misura, quantita, prezzo_unitario: l.prezzo_unitario,
    costo_materiali: l.costo_materiali, costo_manodopera: l.costo_manodopera, listino_voce_id: l.id, fonte: l.fonte ?? null,
  };
}
