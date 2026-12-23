/** Patrono delle città principali, solo come proposta: la persona vede data e nome prima di salvare e può cambiarli. */
const PATRONI: Record<string, [giorno: string, nome: string]> = {
  ancona: ["05-04", "San Ciriaco"], arezzo: ["08-07", "San Donato"], bari: ["12-06", "San Nicola"], bergamo: ["08-26", "Sant’Alessandro"],
  bologna: ["10-04", "San Petronio"], brescia: ["02-15", "Santi Faustino e Giovita"], cagliari: ["10-30", "San Saturnino"], catania: ["02-05", "Sant’Agata"],
  como: ["08-31", "Sant’Abbondio"], cremona: ["11-13", "Sant’Omobono"], ferrara: ["04-23", "San Giorgio"], firenze: ["06-24", "San Giovanni Battista"],
  genova: ["06-24", "San Giovanni Battista"], lecce: ["08-26", "Sant’Oronzo"], livorno: ["05-22", "Santa Giulia"], lucca: ["07-12", "San Paolino"],
  mantova: ["03-18", "Sant’Anselmo"], messina: ["06-03", "Madonna della Lettera"], milano: ["12-07", "Sant’Ambrogio"], modena: ["01-31", "San Geminiano"],
  monza: ["06-24", "San Giovanni Battista"], napoli: ["09-19", "San Gennaro"], novara: ["01-22", "San Gaudenzio"], padova: ["06-13", "Sant’Antonio"],
  palermo: ["07-15", "Santa Rosalia"], parma: ["01-13", "Sant’Ilario"], pavia: ["12-09", "San Siro"], perugia: ["01-29", "San Costanzo"],
  piacenza: ["07-04", "Sant’Antonino"], pisa: ["06-17", "San Ranieri"], ravenna: ["07-23", "Sant’Apollinare"], "reggio emilia": ["11-24", "San Prospero"],
  roma: ["06-29", "Santi Pietro e Paolo"], salerno: ["09-21", "San Matteo"], siena: ["12-01", "Sant’Ansano"], siracusa: ["12-13", "Santa Lucia"],
  taranto: ["05-10", "San Cataldo"], torino: ["06-24", "San Giovanni Battista"], trento: ["06-26", "San Vigilio"], treviso: ["04-27", "San Liberale"],
  trieste: ["11-03", "San Giusto"], udine: ["07-12", "Santi Ermacora e Fortunato"], varese: ["05-08", "San Vittore"], venezia: ["04-25", "San Marco"],
  verona: ["05-21", "San Zeno"], vicenza: ["09-08", "Madonna di Monte Berico"],
};

export function patronoDi(citta: string | null | undefined): { giorno: string; nome: string } | null {
  const chiave = (citta ?? "").toLocaleLowerCase("it").replace(/\(.*\)/, "").replace(/\s+/g, " ").trim();
  const p = Object.hasOwn(PATRONI, chiave) ? PATRONI[chiave] : null;
  return p && { giorno: p[0], nome: p[1] };
}
