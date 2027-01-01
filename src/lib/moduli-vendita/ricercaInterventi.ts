import type { SalesArea, SalesIntervention } from "./areas";

const alternative: Record<string, string> = {
  "bagni/completo": "rifare rifacimento rinnovare rinnovo bagno bagni",
  "bagni/vasca-doccia": "togliere rimuovere trasformare cambiare sostituire vasca doccia",
  "serramenti/finestre": "cambio sostituire infisso infissi finestra finestre serramenti",
  "tetti/rifacimento": "rifare rifacimento tetto tetti copertura",
  "fotovoltaico/accumulo": "batteria batterie fotovoltaico accumulo",
  "fotovoltaico/nuovo": "pannelli solari elettrici fotovoltaico",
  "termoidraulica/caldaia": "cambiare sostituire caldaia",
  "facciate/cappotto": "isolare casa esternamente cappotto termico",
  "pavimenti/rifacimento": "rifare cambiare pavimento pavimenti",
};
const ignorate = new Set("a al all alla con da dal dalla di del della delle e il in la le lo per un una".split(" "));
const normalizza = (testo: string) => testo.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function paroleRicerca(testo: string) {
  const parole = normalizza(testo).split(" ").filter(Boolean);
  const utili = parole.filter(p => !ignorate.has(p));
  return utili.length ? utili : parole;
}

function termini(parola: string) {
  if (/^(cambio|cambiare|sostituire|sostituzione)$/.test(parola)) return ["cambio", "cambiare", "sostituire", "sostituzione"];
  return [parola];
}

export function pertinenza(area: SalesArea, modello: SalesIntervention, parole: string[]) {
  if (!parole.length) return 1;
  const titolo = normalizza(modello.title);
  const sinonimi = alternative[area.id + "/" + modello.id] ?? "";
  const testo = normalizza([area.title, modello.summary, ...modello.fields].join(" "));
  let punti = 0;
  for (const parola of parole) {
    const cerca = termini(parola);
    // "Infissi" non deve selezionare "infissione" o "infissioni" di palancole.
    const contiene = (campo: string) => cerca.some(p =>
      p === "infissi" || p === "infisso" ? campo.split(" ").includes(p) : campo.includes(p));
    if (contiene(titolo)) punti += 5;
    else if (contiene(sinonimi)) punti += 3;
    else if (contiene(testo)) punti++;
    else return 0;
  }
  return punti;
}
