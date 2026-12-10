/** Dimensioni in cm. L'altezza indica il bordo superiore dell'accessorio montato. */
export const ACCESSORI_PARETE = [
  { tipo: "portarotolo", nome: "Portarotolo a parete", gruppo: "Bagno", larghezza: 17, profondita: 13, altezza: 72 },
  { tipo: "portasciugamani", nome: "Portasciugamani a barra", gruppo: "Bagno", larghezza: 58, profondita: 8, altezza: 110 },
  { tipo: "appendino", nome: "Appendino per accappatoio", gruppo: "Bagno", larghezza: 5, profondita: 6, altezza: 164 },
  { tipo: "cestello_doccia", nome: "Cestello doccia a griglia", gruppo: "Bagno", larghezza: 32, profondita: 12, altezza: 128 },
  { tipo: "nicchia_doccia", nome: "Nicchia doccia in controparete", gruppo: "Bagno", larghezza: 64, profondita: 12, altezza: 155 },
  { tipo: "cappa_integrata", nome: "Cappa integrata sottopensile", gruppo: "Cucina", larghezza: 60, profondita: 32, altezza: 152 },
  { tipo: "cappa", nome: "Cappa aspirante a parete", gruppo: "Cucina", larghezza: 75, profondita: 45, altezza: 222 },
] as const;
export type TipoAccessorio = typeof ACCESSORI_PARETE[number]["tipo"];
export const TIPI_ACCESSORI = ACCESSORI_PARETE.map(a => a.tipo);
export const eAccessorioParete = (tipo: string): tipo is TipoAccessorio => TIPI_ACCESSORI.some(t => t === tipo);

/** Elementi quotabili singolarmente, con misure in centimetri. */
export const FINITURE_ELEMENTI = [
  { tipo: "soglia", nome: "Soglia in pietra", gruppo: "Finiture", larghezza: 95, profondita: 20, altezza: 2 },
  { tipo: "coprifilo", nome: "Coprifilo porta su un lato", gruppo: "Finiture", larghezza: 95, profondita: 1.4, altezza: 217 },
  { tipo: "controsoffitto", nome: "Controsoffitto rettangolare ribassato", gruppo: "Finiture", larghezza: 240, profondita: 180, altezza: 250 },
] as const;
export type TipoFinituraElemento = typeof FINITURE_ELEMENTI[number]["tipo"];
export const eFinituraElemento = (tipo: string): tipo is TipoFinituraElemento => FINITURE_ELEMENTI.some(e => e.tipo===tipo);

/** Dispositivi opzionali, inseriti singolarmente dal catalogo. Le quote sono modificabili. */
export const DISPOSITIVI_SICUREZZA = [
  { tipo: "rilevatore_fumo", nome: "Rilevatore di fumo", gruppo: "Sicurezza e domotica", larghezza: 12, profondita: 12, altezza: 270 },
  { tipo: "rilevatore_co", nome: "Rilevatore di monossido di carbonio (CO)", gruppo: "Sicurezza e domotica", larghezza: 12, profondita: 3.5, altezza: 160 },
  { tipo: "sensore_allagamento", nome: "Sensore di allagamento", gruppo: "Sicurezza e domotica", larghezza: 7, profondita: 5, altezza: 2.5 },
] as const;
export type TipoSicurezza = typeof DISPOSITIVI_SICUREZZA[number]["tipo"];
export const eDispositivoSicurezza = (tipo: string): tipo is TipoSicurezza => DISPOSITIVI_SICUREZZA.some(e => e.tipo === tipo);

export function misuraDotazione(e: {tipo: string; larghezza: number; profondita: number; altezza?: number}): { quantita: number; unita: "m²" | "m" | "cad"; criterio: string } {
  if (e.tipo==="controsoffitto") return {quantita:e.larghezza*e.profondita/10000,unita:"m²",criterio:"Superficie del pannello in pianta."};
  if (e.tipo==="soglia") return {quantita:e.larghezza/100,unita:"m",criterio:"Lunghezza disegnata della soglia."};
  if (e.tipo==="coprifilo") return {quantita:(e.larghezza+2*((e.altezza??217)-Math.min(6,e.larghezza/6)))/100,unita:"m",criterio:"Due montanti sotto il traverso e un traverso, su un lato della porta."};
  return {quantita:1,unita:"cad",criterio:"Dotazioni nuove disegnate singolarmente nel progetto."};
}
