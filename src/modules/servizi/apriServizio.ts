export const eventoServizio = "servizi:apri-finestra";
export type Apertura = { url: string; titolo: string };
export function apriServizio(dettaglio: Apertura) {
  window.dispatchEvent(new CustomEvent(eventoServizio, { detail: dettaglio }));
}
