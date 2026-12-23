/**
 * Ore di sole di riserva, quando PVGIS non risponde (a dicembre 2026 è rimasto spento per
 * giorni): medie mensili NASA POWER riportate sul piano dei pannelli. Dati a maglia larga e
 * senza montagne attorno: un po' più prudenti di PVGIS in Italia, e dichiarati per quello che sono.
 */
import { posizioniSole } from "./fvSoleTetto.ts";

/** Medie giornaliere per mese, kWh/m²: globale a terra, diretta verso il sole, diffusa. */
export type ClimaSole = { globale: number[]; diretta: number[]; diffusa: number[] };
const MESI = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const GIORNI = [31, 28.25, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const RAD = Math.PI / 180;

/** La maglia NASA è di decine di chilometri: un decimo di grado basta e non dice quale casa è. */
export const cellaNasa = (v: number) => Math.round(v * 10) / 10;
export const urlNasa = (lat: number, lng: number) =>
  "https://power.larc.nasa.gov/api/temporal/climatology/point?parameters=ALLSKY_SFC_SW_DWN,ALLSKY_SFC_SW_DNI,ALLSKY_SFC_SW_DIFF" +
  `&community=RE&latitude=${cellaNasa(lat)}&longitude=${cellaNasa(lng)}&format=JSON`;

export function leggiClimaNasa(json: unknown): ClimaSole {
  const p = (json as { properties?: { parameter?: Record<string, Record<string, unknown>> } })?.properties?.parameter;
  const serie = (nome: string) => MESI.map((m) => {
    const v = p?.[nome]?.[m];
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 15) throw new Error("Risposta NASA incompleta");
    return v;
  });
  return { globale: serie("ALLSKY_SFC_SW_DWN"), diretta: serie("ALLSKY_SFC_SW_DNI"), diffusa: serie("ALLSKY_SFC_SW_DIFF") };
}

/** Stessa forma della risposta PVGIS. `azimut`: 0 nord, 180 sud. */
export function stimaDaClima(clima: ClimaSole, lat: number, kwp: number, inclinazione: number, azimut: number) {
  const s = Math.sin(inclinazione * RAD), n = { e: s * Math.sin(azimut * RAD), n: s * Math.cos(azimut * RAD), z: Math.cos(inclinazione * RAD) };
  const peso = Array(12).fill(0) as number[], utile = Array(12).fill(0) as number[];
  for (const p of posizioniSole(lat)) {
    peso[p.mese] += p.diretta;
    utile[p.mese] += p.diretta * Math.max(0, n.e * p.sole.e + n.n * p.sole.n + n.z * p.sole.z);
  }
  // Diretta + luce del cielo + riflesso del terreno (20%).
  const mesi = GIORNI.map((g, m) => g * (clima.diretta[m] * utile[m] / peso[m] + clima.diffusa[m] * (1 + n.z) / 2 + clima.globale[m] * .2 * (1 - n.z) / 2));
  const ore = mesi.reduce((a, b) => a + b, 0);
  if (!(ore > 0 && ore <= 4000)) throw new Error("Stima NASA non valida");
  return {
    fonte: "nasa",
    qualita: "nasa",
    produzione_annua_kwh: Math.round(ore * kwp * .7565),
    produzione_mensile_kwh: mesi.map((v) => Math.round(v * kwp * .7565 * 10) / 10),
    perdite_totali_pct: 14,
    elevation: null as number | null,
    raddatabase: "NASA POWER",
    ore_sole_annue_equivalenti: Math.round(ore),
  };
}
