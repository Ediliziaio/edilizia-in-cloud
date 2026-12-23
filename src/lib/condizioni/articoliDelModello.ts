/** Un modello di «Contratti e condizioni» come articoli del contratto (22/12/2026), coi campi riempiti e i vuoti a righe. */
import { clausoleDelModello, testoPiano, type ModelloCondizioni } from "@/lib/condizioni/archivio";
import { conRigheVuote, riempiAMano, riempiAutomatici, valoriConNoti, type DatiAutomatici } from "@/lib/condizioni/campi";
import { dividiInArticoli } from "@/lib/condizioni/dividiArticoli";
import { titoloArticolo, type ArticoloCliente } from "@/lib/contratti/contrattoCliente";

const uguale = (a: string, b: string): boolean => a.replace(/\s+/g, " ").trim().toLowerCase() === b.replace(/\s+/g, " ").trim().toLowerCase();

export function articoliDelModello(modello: Pick<ModelloCondizioni, "clausole">, a: { dati: DatiAutomatici; valori?: Record<string, string>; noti?: unknown }): { articoli: ArticoloCliente[]; daApprovare: string[] } {
  const valori = Object.fromEntries(Object.entries(valoriConNoti(a.valori, a.noti)).map(([k, v]) => [`contratto.${k}`, v]));
  const riempi = (t: string): string => conRigheVuote(riempiAMano(riempiAutomatici(t, a.dati), valori));
  const articoli: ArticoloCliente[] = [];
  const daApprovare: string[] = [];
  for (const c of clausoleDelModello(modello).flatMap((x) => dividiInArticoli(x) ?? [x])) {
    const paragrafi = testoPiano(riempi(c.testo)).split("\n").map((r) => r.trim()).filter(Boolean);
    // Il titolo ripetuto in testa al testo lo mette già il documento, col suo numero.
    if (paragrafi.length && uguale(paragrafi[0], riempi(c.titolo))) paragrafi.shift();
    const titolo = titoloArticolo(riempi(c.titolo));
    articoli.push({ titolo, paragrafi });
    if (c.vessatoria && titolo) daApprovare.push(titolo);
  }
  return { articoli, daApprovare };
}
