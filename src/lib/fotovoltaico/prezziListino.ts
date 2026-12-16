import { applyMarkup, applyScontiFornitore } from "@/lib/priceMarkup";
import type { MarkupTipo } from "@/types/articleFamily";

export function prezziListinoFv(r: {
  prezzo_base_vendita:number|null; prezzo_base_acquisto:number|null;
  prezzo_base_mode:string|null; sconto_fornitore_1:number|null; sconto_fornitore_2:number|null;
  markup_tipo:string|null; markup_valore:number|null;
}) {
  const ricarico = r.prezzo_base_mode === "acquisto_markup";
  const costo = ricarico && r.prezzo_base_acquisto != null
    ? applyScontiFornitore(r.prezzo_base_acquisto,r.sconto_fornitore_1??0,r.sconto_fornitore_2??0)
    : r.prezzo_base_acquisto;
  const prezzo = ricarico && costo != null && !(Number(r.prezzo_base_vendita)>0)
    ? applyMarkup({prezzoAcquisto:costo, markupTipo:(r.markup_tipo??"none") as MarkupTipo, markupValore:r.markup_valore??0}).prezzoVendita
    : r.prezzo_base_vendita;
  return {prezzo,prezzo_acquisto:costo};
}
