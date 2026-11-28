import type { StatoPianta, Tetto } from "./modello.ts";
import { facceTetto, fotovoltaicoSulTetto, rettangoloTetto } from "./tetto.ts";

export const RETI_ENERGIA = {
  fotovoltaica_dc: "Dal campo FV all’inverter (DC)",
  accumulo_dc: "Inverter ibrido e accumulo (DC)",
  alimentazione_ac: "Collegamenti dedicati AC",
  aria_mandata: "Canale di mandata aria",
  aria_ripresa: "Canale di ripresa aria",
  fumi: "Canna fumaria",
  vmc_mandata: "VMC · distribuzione aria nuova",
  vmc_estrazione: "VMC · estrazione dai locali umidi",
  vmc_presa_aria: "VMC · presa aria esterna",
  vmc_espulsione: "VMC · espulsione all’esterno",
} as const;

export const COLORI_RETI_ENERGIA = {
  fotovoltaica_dc: "#d2770b", accumulo_dc: "#9771bb", alimentazione_ac: "#aa3348",
  aria_mandata: "#1677a3", aria_ripresa: "#ab556f", fumi: "#62564e",
  vmc_mandata: "#157a62", vmc_estrazione: "#9560a0", vmc_presa_aria: "#166897", vmc_espulsione: "#a65d26",
} as const;

export const DISPOSITIVI_ENERGIA = [
  { tipo: "bocchetta_vmc_mandata", nome: "VMC · bocchetta aria nuova", gruppo: "Impianti", larghezza: 20, profondita: 20, altezza: 240 },
  { tipo: "bocchetta_vmc_estrazione", nome: "VMC · bocchetta estrazione", gruppo: "Impianti", larghezza: 20, profondita: 20, altezza: 240 },
  { tipo: "presa_aria_esterna", nome: "VMC · terminale presa aria esterna", gruppo: "Impianti", larghezza: 25, profondita: 15, altezza: 220 },
  { tipo: "espulsione_aria", nome: "VMC · terminale espulsione", gruppo: "Impianti", larghezza: 25, profondita: 15, altezza: 220 },
  { tipo: "campo_fotovoltaico", nome: "Punto di raccolta del campo FV", gruppo: "Energia", larghezza: 24, profondita: 18, altezza: 300 },
  { tipo: "unita_canalizzata", nome: "Unità interna canalizzata", gruppo: "Impianti", larghezza: 90, profondita: 56, altezza: 245 },
  { tipo: "bocchetta_mandata", nome: "Bocchetta di mandata", gruppo: "Impianti", larghezza: 40, profondita: 14, altezza: 240 },
  { tipo: "bocchetta_ripresa", nome: "Griglia di ripresa", gruppo: "Impianti", larghezza: 50, profondita: 22, altezza: 240 },
  { tipo: "camino_legna", nome: "Camino a legna", gruppo: "Energia", larghezza: 110, profondita: 55, altezza: 110 },
  { tipo: "camino_pellet", nome: "Stufa a pellet", gruppo: "Energia", larghezza: 62, profondita: 54, altezza: 114 },
  { tipo: "camino_gas", nome: "Camino a gas", gruppo: "Energia", larghezza: 98, profondita: 44, altezza: 96 },
  { tipo: "camino_elettrico", nome: "Camino elettrico", gruppo: "Energia", larghezza: 104, profondita: 31, altezza: 80 },
  { tipo: "terminale_fumi", nome: "Comignolo · quota sbocco", gruppo: "Energia", larghezza: 38, profondita: 38, altezza: 350 },
] as const;

export type TipoCamino = "camino_legna" | "camino_pellet" | "camino_gas" | "camino_elettrico";
export const eCamino = (tipo: string) => tipo.startsWith("camino_");

export function faldeDelLivello(stato: StatoPianta, tetto?: Tetto) {
  if (!tetto) return [];
  const muri = stato.muri.filter(m => m.stato !== "da_demolire");
  const base = rettangoloTetto(muri.map(m => ({ a:{x:m.p1.x,y:-m.p1.y}, b:{x:m.p2.x,y:-m.p2.y}, spessore:m.spessore })), tetto.sporto);
  return base && muri.length ? facceTetto(base, Math.max(...muri.map(m=>m.altezza)), tetto) : [];
}
/** Ancoraggi ricavati dai moduli effettivamente collocabili, nel riferimento del documento. */
export function campoSulTetto(facce: ReturnType<typeof faldeDelLivello>, tetto?: Tetto) {
  if (!tetto?.fotovoltaico || !facce.length) return [];
  const campo = fotovoltaicoSulTetto(facce,tetto.fotovoltaico);
  return campo.pannelli.map(p => ({
    x:p.reduce((s,v)=>s+v.x,0)/p.length,
    y:-p.reduce((s,v)=>s+v.y,0)/p.length,
    quota:p.reduce((s,v)=>s+v.z,0)/p.length,
  }));
}
