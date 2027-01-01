import { curvaOraria, type ProfiloSolare } from "./fvSerieOraria.ts";
import type { ProfiloOrarioFv } from "./fvBollette.ts";
export type MeseEnergiaFv = {
  consumo: number;
  produzione: number;
  autoconsumo: number;
  immessa: number;
  acquistata: number;
};
export type FlussiEnergiaFv = {
  consumo: number;
  produzione: number;
  autoconsumo: number;
  diretto: number;
  daBatteria: number;
  cicliEquivalenti: number;
  potenzaAccumuloKw: number | null;
  serieOrariaPvgis: boolean;
  immessa: number;
  acquistata: number;
  perditeAccumulo: number;
  energiaFinaleBatteria: number;
  coperturaConsumi: number;
  quotaProduzioneUsata: number;
  risparmioAcquisti: number;
  ricaviImmissione: number;
  mensili: MeseEnergiaFv[];
};
const finito = (v: number, max = 1e10) =>
  Number.isFinite(v) && v >= 0 && v <= max;
const cacheProfili = new Map<
  string,
  { c: Float64Array; s: Float64Array; pvgis: boolean }
>();
// I calendari di entrambi gli anni hanno 365 giorni.
const mesiOre = Uint8Array.from({ length: 8760 }, (_, i) => new Date(Date.UTC(2023, 0, 1, i)).getUTCMonth());
export const PESI_SOLARI_FV = [
  .045,
  .055,
  .08,
  .1,
  .12,
  .125,
  .13,
  .115,
  .09,
  .065,
  .04,
  .035,
];
/** Un anno orario convenzionale: nessun ciclo della batteria inventato dai totali annui. */
export function simulaEnergiaFv(
  input: {
    consumoAnnuo: number;
    produzioneAnnua: number;
    batteriaKwh: number;
    potenzaAccumuloKw?: number;
    costoEvitabileKwh: number;
    prezzoImmissione: number;
    profilo: ProfiloOrarioFv;
    pesiProduzioneMensili?: number[];
    profiloSolare?: ProfiloSolare;
    azimut?: number;
    latitudine?: number;
  },
): FlussiEnergiaFv {
  const { profilo: p } = input;
  if (
    ![
      input.consumoAnnuo,
      input.produzioneAnnua,
      input.batteriaKwh,
      input.costoEvitabileKwh,
      input.prezzoImmissione,
    ].every((x) => finito(x)) || !p.pesiMensili.some((x) => x > 0) ||
    p.pesiMensili.length !== 12 ||
    !p.pesiMensili.every((x) => finito(x, 100)) || !finito(p.oraInizio, 23) ||
    !finito(p.oraFine, 24) ||
    p.oraFine <= p.oraInizio || !finito(p.quotaFuoriOrario, 1) ||
    !finito(p.aumentoConsumiPct, 500) ||
    !p.giorni.every((x) => Number.isInteger(x) && x >= 0 && x <= 6)
  ) throw Error("Completa i consumi e le ipotesi del profilo energetico.");
  const consumo = input.consumoAnnuo * (1 + p.aumentoConsumiPct / 100),
    produzione = input.produzioneAnnua;
  const solare = input.pesiProduzioneMensili?.length === 12
    ? input.pesiProduzioneMensili
    : PESI_SOLARI_FV;
  if (!solare.every((x) => finito(x, 100)) || !solare.some((x) => x > 0)) {
    throw Error("Distribuzione mensile della produzione non valida.");
  }
  const lat = input.profiloSolare?.latitudine ?? input.latitudine ?? 42;
  const ovest = input.profiloSolare?.ovest;
  if (!Number.isFinite(lat) || Math.abs(lat) > 90 || (ovest != null &&
      (!Array.isArray(ovest) || ovest.length !== 12 || !ovest.every(x => Number.isFinite(x) && Math.abs(x) <= 1.000001)))) {
    throw Error("Orientamento solare non valido.");
  }
  const key = JSON.stringify([p, input.azimut, lat, solare, ovest, input.profiloSolare?.faldeOrarie]);
  let ore = cacheProfili.get(key);
  if (!ore) {
    const curva = curvaOraria(input.profiloSolare?.faldeOrarie, solare);
    ore = { c: new Float64Array(8760), s: new Float64Array(8760), pvgis: !!curva };
    const totaliConsumo = Array(12).fill(0) as number[],
      totaliSole = Array(12).fill(0) as number[];
    const anticipo = ((input.azimut ?? 180) - 180) / 90;
    for (let giorno = 0; giorno < 365; giorno++) {
      const mese = mesiOre[giorno * 24],
        // Il primo gennaio era domenica nel 2023 e mercoledì nel 2025.
        lavorativo = p.giorni.includes((giorno + (curva ? 0 : 3)) % 7);
      const durata = 12 +
        3.3 * Math.sin((giorno - 80) * 2 * Math.PI / 365) *
          Math.min(1.25, Math.max(.65, lat / 42));
      for (let ora = 0; ora < 24; ora++) {
        const inOrario = lavorativo && ora >= p.oraInizio && ora < p.oraFine;
        const c = p.tipo === "azienda"
          ? (inOrario ? 1 : p.quotaFuoriOrario)
          : ((ora >= 18 && ora < 23)
            ? 1
            : (inOrario ? .45 : p.quotaFuoriOrario));
        const t = (ora + .5 - (12 + anticipo - durata / 2)) / durata,
          // Curva convenzionale asimmetrica entro le ore di luce. La normalizzazione
          // sottostante conserva i kWh mensili già stimati per le singole falde.
          s = curva ? curva[giorno * 24 + ora] : t > 0 && t < 1
            ? Math.sin(Math.PI * t) * (1 - .9 * (ovest?.[mese] ?? 0) * Math.cos(Math.PI * t))
            : 0;
        const i = giorno * 24 + ora;
        ore.c[i] = c;
        ore.s[i] = s;
        totaliConsumo[mese] += c;
        totaliSole[mese] += s;
      }
    }
    const pesoC = p.pesiMensili.reduce((a, b) => a + b, 0),
      pesoS = solare.reduce((a, b) => a + b, 0);
    if (totaliConsumo.some((v, m) => p.pesiMensili[m] > 0 && v === 0)) {
      throw Error("Il profilo deve prevedere consumi nei mesi selezionati.");
    }
    for (let i = 0; i < mesiOre.length; i++) {
      const m = mesiOre[i];
      ore.c[i] = totaliConsumo[m] ? p.pesiMensili[m] / pesoC * ore.c[i] / totaliConsumo[m] : 0;
      ore.s[i] = totaliSole[m] ? solare[m] / pesoS * ore.s[i] / totaliSole[m] : 0;
    }
    cacheProfili.set(key, ore);
    if (cacheProfili.size > 8) {
      cacheProfili.delete(cacheProfili.keys().next().value!);
    }
  }
  // Intervalli di un’ora: il limite in kW equivale ai kWh trasferibili nel passo.
  const limite = Number.isFinite(input.potenzaAccumuloKw) && Number(input.potenzaAccumuloKw) > 0
    ? Number(input.potenzaAccumuloKw) : Infinity;
  const eff = Math.sqrt(.9),
    capacita = input.batteriaKwh * .9,
    mensili: MeseEnergiaFv[] = Array.from(
      { length: 12 },
      () => ({
        consumo: 0,
        produzione: 0,
        autoconsumo: 0,
        immessa: 0,
        acquistata: 0,
      }),
    );
  let soc = 0,
    diretto = 0,
    daBatteria = 0,
    immessa = 0,
    acquistata = 0,
    perdite = 0;
  for (let i = 0; i < mesiOre.length; i++) {
    const mese = mesiOre[i],
      c = consumo * ore.c[i],
      s = produzione * ore.s[i],
      m = mensili[mese];
    m.consumo += c;
    m.produzione += s;
    const uso = Math.min(c, s);
    diretto += uso;
    m.autoconsumo += uso;
    if (!capacita) {
      immessa += s - uso;
      m.immessa += s - uso;
      acquistata += c - uso;
      m.acquistata += c - uso;
    } else if (s > c) {
      const carica = Math.min(limite, s - c, Math.max(0, capacita - soc) / eff),
        exportata = s - c - carica;
      soc += carica * eff;
      perdite += carica * (1 - eff);
      immessa += exportata;
      m.immessa += exportata;
    } else {
      const scarica = Math.min(limite, c - s, Math.max(0, soc) * eff),
        importata = c - s - scarica;
      soc -= scarica / eff;
      daBatteria += scarica;
      perdite += scarica / eff - scarica;
      acquistata += importata;
      m.acquistata += importata;
      m.autoconsumo += scarica;
    }
  }
  const autoconsumo = diretto + daBatteria;
  return {
    consumo,
    produzione,
    autoconsumo,
    diretto,
    daBatteria,
    cicliEquivalenti: capacita > 0 ? daBatteria / eff / capacita : 0,
    potenzaAccumuloKw: capacita && Number.isFinite(limite) ? limite : null,
    serieOrariaPvgis: ore.pvgis,
    immessa,
    acquistata,
    perditeAccumulo: perdite,
    energiaFinaleBatteria: soc,
    coperturaConsumi: consumo ? autoconsumo / consumo : 0,
    quotaProduzioneUsata: produzione ? autoconsumo / produzione : 0,
    risparmioAcquisti: autoconsumo * input.costoEvitabileKwh,
    ricaviImmissione: immessa * input.prezzoImmissione,
    mensili,
  };
}
export type BilancioOrarioFv = {
  profilo: ProfiloOrarioFv;
  capacitaAccumulo: number;
  potenzaAccumuloKw?: number;
  pesiProduzioneMensili?: number[];
  profiloSolare?: ProfiloSolare;
};
export function flussiAnnoOrarioFv(
  produzione: number,
  consumo: number,
  bilancio: BilancioOrarioFv,
) {
  return simulaEnergiaFv({
    produzioneAnnua: produzione,
    consumoAnnuo: consumo,
    batteriaKwh: bilancio.capacitaAccumulo,
    potenzaAccumuloKw: bilancio.potenzaAccumuloKw,
    costoEvitabileKwh: 0,
    prezzoImmissione: 0,
    profilo: bilancio.profilo,
    profiloSolare: bilancio.profiloSolare,
    pesiProduzioneMensili: bilancio.pesiProduzioneMensili,
  });
}
export function consigliaModuliFv(
  input: {
    massimo: number;
    watt: number;
    consumoAnnuo: number;
    resaKwhKwp: number;
    profilo: ProfiloOrarioFv;
    obiettivo: "spesa" | "autoconsumo" | "copertura";
    copertura: number;
    pesiProduzioneMensili?: number[];
    profiloSolare?: ProfiloSolare;
  },
) {
  if (
    !Number.isInteger(input.massimo) || input.massimo < 0 ||
    input.massimo > 2000 || !(input.watt > 0) || !(input.resaKwhKwp > 0) ||
    !(input.consumoAnnuo > 0)
  ) return null;
  const consumo = input.consumoAnnuo *
    (1 + input.profilo.aumentoConsumiPct / 100);
  const flussi = (n: number) =>
    simulaEnergiaFv({
      consumoAnnuo: input.consumoAnnuo,
      produzioneAnnua: n * input.watt / 1000 * input.resaKwhKwp,
      batteriaKwh: 0,
      costoEvitabileKwh: 1,
      prezzoImmissione: 0,
      profilo: input.profilo,
      profiloSolare: input.profiloSolare,
      pesiProduzioneMensili: input.pesiProduzioneMensili,
    });
  try {
    const massimo = flussi(input.massimo),
      target = input.obiettivo === "copertura"
        ? consumo * input.copertura
        : massimo.autoconsumo * .98;
    let basso = input.massimo ? 1 : 0, alto = input.massimo;
    while (basso < alto) {
      const meta = input.obiettivo === "autoconsumo"
          ? Math.ceil((basso + alto) / 2)
          : Math.floor((basso + alto) / 2),
        f = flussi(meta);
      if (input.obiettivo === "autoconsumo") {
        if (f.quotaProduzioneUsata >= .7) {
          basso = meta;
        } else alto = meta - 1;
      } else {if (f.autoconsumo >= target) alto = meta;
        else basso = meta + 1;}
    }
    const finale = flussi(basso),
      desiderati = Math.max(
        1,
        Math.ceil(
          consumo * input.copertura / (input.watt / 1000 * input.resaKwhKwp),
        ),
      );
    return {
      consigliati: basso,
      desiderati,
      limiteSpazio: input.obiettivo === "copertura" &&
        desiderati > input.massimo,
      coperturaRaggiunta: finale.coperturaConsumi,
      obiettivoRaggiungibile: input.obiettivo === "copertura"
        ? massimo.coperturaConsumi >= input.copertura
        : input.obiettivo === "autoconsumo"
        ? finale.quotaProduzioneUsata >= .7
        : true,
      criterio: input.obiettivo === "spesa"
        ? "Taglia minima che raggiunge il 98% del minor costo degli acquisti ottenibile con la massima posa e lo stesso profilo orario, senza accumulo."
        : input.obiettivo === "autoconsumo"
        ? "Taglia massima che mantiene almeno il 70% della produzione utilizzata sul posto, senza accumulo."
        : "Taglia minima che raggiunge la copertura oraria scelta, nei limiti del tetto disegnato.",
    };
  } catch {
    return null;
  }
}

export function potenzaBatterieFv(righe: Array<{categoria?:unknown; potenza_unitaria_kw?:unknown; quantita?:unknown}>) {
  const batterie = righe.filter(r => r.categoria === "accumulo");
  let totale = 0;
  for (const r of batterie) {
    const kw = Number(r.potenza_unitaria_kw), n = Number(r.quantita ?? 1);
    if (!Number.isFinite(kw) || kw <= 0 || !Number.isInteger(n) || n <= 0) return undefined;
    totale += kw*n;
  }
  return totale || undefined;
}
