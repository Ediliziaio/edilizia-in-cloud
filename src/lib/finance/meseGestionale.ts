import {
  cent,
  controlloCosto,
  type CostoVerifica,
  type MeseCE,
} from "./verificaCosti";
import { projectForecast, type ForecastMovement } from "./forecastLedger";
import { strutturaStorica } from "@/lib/controlloGestione/strutturaStorica";

export function riepilogoMese(
  ricavi: { importo_imponibile: number | null }[],
  costi: {
    importo: number | null;
    tipo: string | null;
    source_table: string | null;
  }[],
) {
  let entrate = 0,
    fissi = 0,
    variabili = 0,
    sospesi = 0,
    numero = 0,
    banca = 0;
  for (const r of ricavi) {
    if (r.importo_imponibile == null) throw Error("Ricavo incompleto");
    entrate += cent(r.importo_imponibile);
  }
  for (const r of costi) {
    if (r.importo == null) throw Error("Costo incompleto");
    const v = cent(r.importo);
    if (r.tipo === "F") fissi += v;
    else if (r.tipo === "V") variabili += v;
    else {
      sospesi += v;
      numero++;
    }
    if (r.source_table === "bank_transactions") banca += v;
  }
  return {
    ricavi: entrate / 100,
    costi_fissi: fissi / 100,
    costi_var: variabili / 100,
    sospesi,
    numero,
    banca,
  };
}

export function confrontoCassa(
  movimenti: ForecastMovement[],
  saldo: number | null,
  oggi: string,
) {
  return [0, 60].map((delayDays) =>
    projectForecast(movimenti, saldo, oggi, 90, 0, {
      delayDays,
      includeOverdueIncome: false,
      includeOverdueExpense: true,
      includeEstimates: true,
      includeVatEstimates: false,
    }),
  );
}

export function confrontoMargini(dati: MeseCE, struttura: number) {
  const ricavi = cent(dati.ricavi),
    variabili = cent(dati.costi_var),
    fissi = cent(struttura);
  const margine = ricavi - variabili;
  return {
    margine,
    risultato: margine - fissi,
    senzaVendite: -variabili - fissi,
    senzaAttivita: -fissi,
    copertura: fissi > 0 ? (100 * margine) / fissi : null,
  };
}

export function ripartoMese(
  storico: ReturnType<typeof strutturaStorica>,
  mese: string,
) {
  const r = storico.quadrature.find((x) => x.mese === mese);
  if (!r) return null;
  const quote = Array.from(storico.perOrdine, ([id, s]) => ({
    id,
    quota: cent(s.righe.find((x) => x.mese === mese)?.quota ?? 0),
  }))
    .filter((x) => x.quota !== 0)
    .sort((a, b) => a.id.localeCompare(b.id));
  return {
    ...r,
    quote,
    quadra:
      cent(r.origine) ===
        cent(r.azienda) + quote.reduce((s, q) => s + q.quota, 0) && !r.scarto,
  };
}

// Scenari indipendenti, mantenuti separati dalle registrazioni.
export function proveCantiere(mese: string, base: number, costo: number) {
  const fine = new Date(Date.UTC(+mese.slice(0, 4), +mese.slice(5), 0))
    .toISOString()
    .slice(0, 10);
  const spese = [{ importo: base, dal: mese + "-01" }];
  const senza = strutturaStorica([], spese, fine, new Set()).quadrature.at(-1)!;
  const chiuso = strutturaStorica(
    [
      {
        id: "chiuso",
        work_start_date: mese + "-01",
        work_end_date: mese + "-10",
        percentuale_avanzamento: 100,
      },
    ],
    spese,
    fine,
    new Set(),
  );
  const quota = chiuso.perOrdine.get("chiuso")?.righe.at(-1)?.quota ?? 0;
  const prima = cent(costo);
  const parte = Math.round(prima * 0.6);
  return {
    senza: cent(senza.azienda),
    quota: cent(quota),
    tardiva: prima,
    parte,
    resto: prima - parte,
  };
}

export function analizzaCostiVisibili(
  ricavi: number,
  costi: CostoVerifica[],
  mese: string,
) {
  const righe = costi
    .filter((c) => !c.annullato_il)
    .map((c) => controlloCosto(c, mese + "-01"))
    .filter((r) => r.data?.startsWith(mese));
  const sospesi = righe.filter(
    (r) =>
      r.dataStimata ||
      r.daAttribuire ||
      r.avvisi.includes("Riparto da correggere"),
  );
  return {
    ricavi,
    costi_var: righe.reduce((s, r) => s + r.diretto, 0) / 100,
    costi_fissi: righe.reduce((s, r) => s + r.struttura, 0) / 100,
    numero: sospesi.length,
    sospesi: sospesi.reduce((s, r) => s + r.netto, 0),
    banca: 0,
  };
}

type Addetto = {
  employeeId: string;
  lordoMensile: number;
  costoOrario: number;
  rapportini: {
    orderId: string | null;
    stato?: string;
    ore_lavorate: number;
    ore_straordinario: number;
  }[];
};
export function verificaOre(
  addetti: Addetto[],
  ruoli: Record<string, "ufficio" | "operativo"> = {},
) {
  const esito = {
    ufficio: 0,
    operativi: 0,
    senzaRuolo: 0,
    senzaCommessa: 0,
    ufficioSenzaCommessa: 0,
    operativiSenzaCommessa: 0,
    senzaOre: 0,
    oreNonAssegnate: 0,
    oreAssegnate: 0,
    oreApprovate: 0,
    oreInAttesa: 0,
    piuCommesse: 0,
    senzaLordoConTariffa: 0,
    senzaBase: 0,
  };
  for (const d of addetti) {
    const ruolo = ruoli[d.employeeId];
    if (ruolo === "ufficio") esito.ufficio++;
    else if (ruolo === "operativo") esito.operativi++;
    else esito.senzaRuolo++;
    if (!(d.lordoMensile > 0)) {
      if (d.costoOrario > 0) esito.senzaLordoConTariffa++;
      else esito.senzaBase++;
    }
    const cantieri = new Set<string>();
    let ore = 0;
    for (const r of d.rapportini) {
      const h = r.ore_lavorate + r.ore_straordinario;
      if (!(h > 0)) continue;
      ore += h;
      if (r.orderId) {
        cantieri.add(r.orderId);
        esito.oreAssegnate += h;
        if (r.stato === "approvato") esito.oreApprovate += h;
        else esito.oreInAttesa += h;
      } else esito.oreNonAssegnate += h;
    }
    if (!ore) esito.senzaOre++;
    if (cantieri.size > 1) esito.piuCommesse++;
    if (!cantieri.size) {
      esito.senzaCommessa++;
      if (ruolo === "ufficio") esito.ufficioSenzaCommessa++;
      if (ruolo === "operativo") esito.operativiSenzaCommessa++;
    }
  }
  return esito;
}

export function simulaSquadre(
  addetti: (Addetto & { oreContrattuali: number })[],
  ruoli: Record<string, "ufficio" | "operativo">,
  ids: string[],
  giorni: number,
  squadre: number,
) {
  const candidati = addetti
    .filter(
      (d) =>
        ruoli[d.employeeId] === "operativo" &&
        !d.rapportini.some(
          (r) => r.orderId && r.ore_lavorate + r.ore_straordinario > 0,
        ),
    )
    .sort((a, b) => a.employeeId.localeCompare(b.employeeId));
  const righe = [...new Set(ids)]
    .sort()
    .slice(0, Math.max(0, Math.trunc(squadre)))
    .map((id) => ({ id, persone: 0, ore: 0, cent: 0 }));
  let persone = 0,
    ore = 0,
    cent = 0;
  for (const d of candidati) {
    const usate = d.rapportini.reduce(
      (n, r) => n + Math.max(0, r.ore_lavorate + r.ore_straordinario),
      0,
    );
    const h = Math.min(Math.trunc(giorni) * 8, d.oreContrattuali - usate);
    if (!righe.length || !(h > 0) || !(d.costoOrario > 0)) continue;
    const r = righe[persone % righe.length];
    const costo = Math.round(h * d.costoOrario * 100);
    r.persone++;
    r.ore += h;
    r.cent += costo;
    persone++;
    ore += h;
    cent += costo;
  }
  return {
    righe: righe.filter((r) => r.persone),
    persone,
    ore,
    cent,
    esclusi: candidati.length - persone,
  };
}
