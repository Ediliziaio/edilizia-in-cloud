import { etichetteAnagraficheHr } from "./hrAnagraficheControllo";
import type { RigaMensile } from "./hrMensile";

export interface DifferenzaOreMensili {
  personaId: string;
  nome: string;
  data: string;
  hr: number;
  cantiere: number;
  delta: number;
}

export interface ConfrontoOreMensili {
  giornateHr: number;
  orePreviste: number | null;
  oreHr: number | null;
  confrontabili: number;
  oreHrConfrontabili: number | null;
  oreCantiereConfrontabili: number | null;
  delta: number | null;
  differenze: DifferenzaOreMensili[];
  giorniInAttesa: number;
  hrSenzaCantiere: number;
  cantiereSenzaHr: number;
  giorniDatiNonValidi: number;
}

function misura(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function somma(a: number | null, b: number | null) {
  return a !== null && b !== null ? misura(a + b) : null;
}

function scarto(cantiere: number, hr: number) {
  const delta = cantiere - hr;
  // 0,1 + 0,2 e 0,3 descrivono le stesse ore anche se i double non coincidono.
  return Math.abs(delta) <= Number.EPSILON * 8 * Math.max(Math.abs(cantiere), Math.abs(hr)) ? 0 : delta;
}

/** Le ore previste si riferiscono esclusivamente alle giornate HR registrate nella griglia selezionata. */
export function confrontaOreMensili(righe: readonly RigaMensile[], options?: { cantiereDisponibile: boolean }): ConfrontoOreMensili {
  const nomi = etichetteAnagraficheHr(righe.map(r => r.persona));
  const esito: ConfrontoOreMensili = { giornateHr: 0, orePreviste: null, oreHr: null, confrontabili: 0,
    oreHrConfrontabili: null, oreCantiereConfrontabili: null, delta: null, differenze: [], giorniInAttesa: 0,
    hrSenzaCantiere: 0, cantiereSenzaHr: 0, giorniDatiNonValidi: 0 };
  let previste: number | null = 0, registrate: number | null = 0;
  let hrAbbinato: number | null = 0, cantiereAbbinato: number | null = 0;
  for (const { persona, celle } of righe) for (const [data, cella] of celle) {
    const g = cella.giornata;
    let hr: number | null = null;
    let nonValida = false;
    if (g) {
      esito.giornateHr++;
      const coerente = g.profilo_id === persona.id && g.data === data;
      hr = coerente ? misura(g.ore_lavorate) : null;
      const previsto = coerente ? misura(g.ore_previste) : null;
      registrate = somma(registrate, hr);
      previste = somma(previste, previsto);
      nonValida = hr === null || previsto === null;
    }
    if (options?.cantiereDisponibile) {
      const linee = cella.oreCantiere;
      if (g && !linee.length) esito.hrSenzaCantiere++;
      if (!g && linee.length) esito.cantiereSenzaHr++;
      if (linee.length) {
        let cantiere: number | null = 0;
        let inAttesa = false;
        const chiavi = new Set<string>();
        for (const r of linee) {
          inAttesa ||= r.pending === true;
          const coerente = r.employeeId === persona.employee_id && r.day === data && typeof r.pending === "boolean" && !!r.key && !chiavi.has(r.key);
          cantiere = somma(cantiere, coerente ? misura(r.hours) : null);
          chiavi.add(r.key);
        }
        if (inAttesa) esito.giorniInAttesa++;
        if (cantiere === null) nonValida = true;
        if (!inAttesa && hr !== null && cantiere !== null) {
          esito.confrontabili++;
          hrAbbinato = somma(hrAbbinato, hr);
          cantiereAbbinato = somma(cantiereAbbinato, cantiere);
          const delta = scarto(cantiere, hr);
          if (delta !== 0) esito.differenze.push({ personaId: persona.id, nome: nomi.get(persona.id)!, data, hr, cantiere, delta });
        }
      }
    }
    if (nonValida) esito.giorniDatiNonValidi++;
  }
  if (esito.giornateHr) { esito.orePreviste = previste; esito.oreHr = registrate; }
  if (esito.confrontabili) {
    esito.oreHrConfrontabili = hrAbbinato;
    esito.oreCantiereConfrontabili = cantiereAbbinato;
    if (hrAbbinato !== null && cantiereAbbinato !== null) esito.delta = scarto(cantiereAbbinato, hrAbbinato);
  }
  return esito;
}
