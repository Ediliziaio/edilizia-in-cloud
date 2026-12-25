import { addMonths } from "date-fns";
import {
  calendarDate,
  dayKey,
  moveDay,
  projectForecast,
  type ForecastMovement,
} from "./forecastLedger";
import type { verificaConsuntivo, controlloBozze } from "./controlloAnno";
import { molConBozze } from "./controlloAnno";

type Mese = ReturnType<typeof verificaConsuntivo>;
type Paga = ReturnType<typeof controlloBozze>;
export function annoEconomico(mesi: Mese[], paghe?: Paga[]) {
  if (
    mesi.length !== 12 ||
    mesi.some((r, i) => r.mese !== i + 1 || r.scarti.length)
  )
    throw Error("Consuntivi da verificare");
  const vendite = mesi.reduce((s, r) => s + r.ricavi, 0);
  const mol = mesi.reduce((s, r) => s + r.mol, 0);
  const diretto = mesi.reduce((s, r) => s + r.venduto, 0);
  const margine = vendite - diretto;
  const fissi = mesi.reduce((s, r) => s + r.primoMargine - r.mol, 0);
  const pareggio =
    vendite > 0 && margine > 0 && fissi >= 0
      ? Math.ceil((fissi * vendite) / margine / 12)
      : null;
  const perso = mesi.map((r, i) => ({
    ...r,
    senzaVendite: mol - r.ricavi,
    meseFermo: r.mol - r.ricavi,
    conBozze: paghe?.[i] ? molConBozze(r.mol, r.personale, paghe[i]) : null,
  }));
  return {
    vendite,
    mol,
    pareggio,
    personale: mesi.reduce((s, r) => s + r.personale, 0),
    margine,
    fissi,
    righe: perso,
  };
}

export const prove = {
  base: "Scadenze attuali",
  trenta: "Incassi +30 giorni",
  sessanta: "Incassi +60 giorni",
  insoluto: "Incasso maggiore insoluto",
  assunzione: "Assunzione dal 4° mese",
  cantiere: "Nuova commessa",
  ritardoSal: "Commessa con SAL in ritardo",
  combinato: "Prova combinata",
  ciclo: "Nuovi ordini ogni mese",
  fermo: "Un mese senza nuovi ordini",
} as const;
export type Prova = keyof typeof prove;

function scadenze(
  oggi: string,
  prova: Prova,
  stipendio: number,
  volume: number,
) {
  const extra: ForecastMovement[] = [];
  const data = (mese: number) =>
    dayKey(addMonths(calendarDate(oggi), mese - 1));
  function voce(
    descrizione: string,
    mese: number,
    importo: number,
    personale = false,
  ) {
    extra.push({
      id: "sim-anno-" + extra.length,
      description: descrizione,
      counterparty: "Simulazione",
      category: personale ? "personale" : importo > 0 ? "clienti" : "fornitori",
      direction: importo > 0 ? "in" : "out",
      cents: Math.abs(importo),
      date: data(mese),
      source: "Simulazione",
      estimated: true,
      href: "",
    });
  }
  if (prova === "assunzione" || prova === "combinato") {
    for (let m = 4; m <= 12; m++) voce("Nuova assunzione", m, -stipendio, true);
  }
  if (["cantiere", "ritardoSal", "combinato"].includes(prova)) {
    voce("Acconto", 1, 2440000);
    voce("Materiali", 2, -3660000);
    voce("Fornitori", 3, -4880000);
    voce(
      "SAL approvato nel quarto mese",
      prova === "cantiere" ? 4 : 6,
      6100000,
    );
    voce("Saldo alla chiusura", 9, 3660000);
  }
  if (prova === "ciclo" || prova === "fermo") {
    const lordo = Math.round(volume * 1.22);
    const acconto = Math.round(lordo * 0.2),
      sal = Math.round(lordo * 0.5);
    const materiali = Math.round(lordo * 0.3),
      totaleCosti = Math.round(lordo * 0.7);
    for (let i = 1; i <= 12; i++) {
      if (prova === "fermo" && i === 6) continue;
      voce("Acconto " + i, i, acconto);
      voce("Materiali " + i, i, -materiali);
      voce("SAL " + i, i + 1, sal);
      voce("Fornitori " + i, i + 1, materiali - totaleCosti);
      voce("Chiusura " + i, i + 2, lordo - acconto - sal);
    }
  }
  return extra;
}

export function annoCassa(
  movimenti: ForecastMovement[],
  saldo: number,
  oggi: string,
  scaduti: boolean,
  stipendio: number,
  volume = 40000000,
) {
  if (
    !Number.isSafeInteger(saldo) ||
    !Number.isSafeInteger(stipendio) ||
    !Number.isSafeInteger(volume) ||
    volume < 0 ||
    stipendio < 0
  )
    throw Error("Importi non validi");
  const opzioni = {
    includeEstimates: true,
    includeVatEstimates: false,
    includeOverdueIncome: false,
    includeOverdueExpense: scaduti,
    delayDays: 0,
  };
  const base = projectForecast(movimenti, saldo, oggi, 365, 0, opzioni);
  const maggiore = base.included
    .filter((m) => m.direction === "in" && m.cents > 0)
    .sort((a, b) => b.cents - a.cents)[0];
  // Recupera una sola riga sorgente, anche se due movimenti hanno lo stesso importo.
  const indice = maggiore
    ? movimenti.findIndex(
        (m) =>
          m.id === maggiore.id &&
          m.direction === "in" &&
          m.date === maggiore.date &&
          m.cents === maggiore.cents &&
          !m.possibleDuplicate,
      )
    : -1;
  const confini = Array.from({ length: 13 }, (_, i) =>
    i === 12 ? moveDay(oggi, 365) : dayKey(addMonths(calendarDate(oggi), i)),
  );
  const risultati = (Object.keys(prove) as Prova[]).map((id) => {
    const escludi = id === "insoluto" || id === "combinato";
    const ritardo =
      id === "sessanta" || id === "combinato" ? 60 : id === "trenta" ? 30 : 0;
    const originali = escludi
      ? movimenti.filter((_, i) => i !== indice)
      : movimenti;
    const extra = scadenze(oggi, id, stipendio, volume);
    // Il ritardo generale riguarda solo le scadenze originarie. Le date del SAL sono già simulate.
    const voci = ritardo
      ? originali.map((m) =>
          m.direction === "in" && m.date && m.date >= oggi
            ? { ...m, date: moveDay(m.date, ritardo) }
            : m,
        )
      : originali;
    const p =
      id === "base"
        ? base
        : projectForecast([...voci, ...extra], saldo, oggi, 365, 0, opzioni);
    const righe = confini.slice(0, 12).map((dal, i) => {
      const giorni = p.days.filter(
        (g) => g.date >= dal && g.date < confini[i + 1],
      );
      const ultimo = giorni[giorni.length - 1];
      return {
        dal,
        al: ultimo.date,
        entrate: giorni.reduce((s, g) => s + g.income, 0),
        uscite: giorni.reduce((s, g) => s + g.expense, 0),
        saldo: ultimo.balance!,
        minimo: Math.min(...giorni.map((g) => g.balance!)),
        eventi: extra.filter((e) => e.date === dal).map((e) => e.description),
      };
    });
    // Accantonamento illustrativo sui soli incassi e pagamenti aggiunti entro l’orizzonte.
    const extraLordo = extra
      .filter((v) => v.category !== "personale" && v.date! < confini[12])
      .reduce((tot, v) => tot + (v.direction === "in" ? v.cents : -v.cents), 0);
    const riservaIva = Math.max(0, Math.round((extraLordo * 22) / 122));
    return {
      riservaIva,
      id,
      righe,
      oltre: extra
        .filter((e) => e.date! >= confini[12])
        .reduce((tot, e) => tot + (e.direction === "in" ? 1 : -1) * e.cents, 0),
      finale: p.finalBalance!,
      minimo: p.minimum!,
      prima: p.firstBelow,
      quando: p.minimumDate,
      fabbisogno: Math.max(0, -p.minimum!),
    };
  });
  return {
    risultati,
    maggiore,
    senzaData: base.undated.length,
    duplicati: base.possibleDuplicates.length,
  };
}
