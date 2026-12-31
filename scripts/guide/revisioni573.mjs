import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";

const revisioni = JSON.parse(readFileSync(new URL("./revisioni573.json", import.meta.url), "utf8"));
export const firma = o => createHash("sha256").update(JSON.stringify(o)).digest("hex");

export function revisiona(indice, dettaglio) {
  const r = revisioni[indice.id];
  if (!r) return;
  const campi = (o, modello) => Object.fromEntries(Object.keys(modello).map(k => [k, o[k]]));
  const stato = firma([campi(indice, r.indice), campi(dettaglio, r.dettaglio)]);
  if (stato === firma([r.indice, r.dettaglio])) return;
  if (stato !== r.prima) throw new Error("Fonte cambiata, riesaminare la guida " + indice.id);
  Object.assign(indice,r.indice);
  Object.assign(dettaglio,r.dettaglio);
}
