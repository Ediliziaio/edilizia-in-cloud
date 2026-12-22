import { ASSENZE_SENZA_SALDO } from "./assenzePresenze";
import type { GiornataWithProfilo } from "@/hooks/useGiornate";
import type { DailyHoursLine } from "@/lib/orders/dailyHours";
import type { HrRichiesta } from "@/types/hr";
import { giornataDaVerificare, giorniMese, intervalloBreve } from "@/lib/personale/presenze";

export interface PersonaMensile {
  id: string;
  employee_id: string | null;
  nome: string;
  cognome: string;
  reparto: string | null;
  mansione?: string | null;
  sede_id: string | null;
  attivo: boolean | null;
  data_assunzione: string | null;
  data_cessazione: string | null;
}

export interface TimbraturaMensile {
  id: string;
  profilo_id: string;
  data_evento: string;
  ora_evento: string | null;
  tipo: string;
  fonte: string | null;
}

export type RichiestaMensile = Pick<HrRichiesta, "id" | "profilo_id" | "tipo" | "stato" | "data_inizio" | "data_fine" | "ore_richieste"> & {
  consumo_calendario?: string[] | null;
};

export interface CellaMensile {
  giornata?: GiornataWithProfilo & { source?: string | null };
  oreCantiere: DailyHoursLine[];
  timbrature: TimbraturaMensile[];
  richieste: RichiestaMensile[];
}

export interface RigaMensile {
  persona: PersonaMensile;
  celle: Map<string, CellaMensile>;
}

const CAUSALI_ASSENZA = new Set([
  "ferie", "permesso", "rol", "malattia", "infortunio", "maternita", "paternita", "lutto",
  "legge_104", "sciopero", "congedo_studio",
]);

/** Assenze senza uno stato proprio in Presenze: giornata intera «assente», poche ore «permesso». Il nome sta nella richiesta. */
const SOLO_NELLA_RICHIESTA = new Set(ASSENZE_SENZA_SALDO);

function statoDellaRichiesta(tipo: string, stato?: string | null) {
  return tipo === stato || (SOLO_NELLA_RICHIESTA.has(tipo) && (stato === "assente" || stato === "permesso"));
}

/** La causale da mostrare: «Legge 104» invece del generico «Assente» quando c'è la richiesta approvata. */
export function causaleGiornata(cella: Pick<CellaMensile, "giornata" | "richieste">) {
  const stato = cella.giornata?.stato;
  return cella.richieste.find((r) => r.stato === "approvata" && r.tipo !== stato && statoDellaRichiesta(r.tipo, stato))?.tipo ?? stato;
}

export function periodoMensile(mese: string) {
  const giorni = giorniMese(mese).filter((giorno): giorno is string => giorno !== null);
  return { giorni, inizio: giorni[0], fine: giorni[giorni.length - 1] };
}

export function creaGrigliaMensile({
  mese, persone, giornate, oreCantiere, timbrature, richieste,
}: {
  mese: string;
  persone: PersonaMensile[];
  giornate: GiornataWithProfilo[];
  oreCantiere: DailyHoursLine[];
  timbrature: TimbraturaMensile[];
  richieste: RichiestaMensile[];
}) {
  const { giorni, inizio, fine } = periodoMensile(mese);
  const righe = new Map<string, RigaMensile>(persone.map((persona) => [persona.id, { persona, celle: new Map() }]));
  const personeCollegate = new Map<string, PersonaMensile[]>();
  for (const persona of persone) {
    if (!persona.employee_id) continue;
    const gruppo = personeCollegate.get(persona.employee_id) ?? [];
    gruppo.push(persona);
    personeCollegate.set(persona.employee_id, gruppo);
  }

  function cella(personaId: string, giorno: string) {
    const riga = righe.get(personaId);
    if (!riga || giorno < inizio || giorno > fine) return;
    const esistente = riga.celle.get(giorno);
    if (esistente) return esistente;
    const nuova: CellaMensile = { oreCantiere: [], timbrature: [], richieste: [] };
    riga.celle.set(giorno, nuova);
    return nuova;
  }

  for (const giornata of giornate) {
    const giorno = cella(giornata.profilo_id, giornata.data);
    if (giorno) giorno.giornata = giornata;
  }
  for (const timbratura of timbrature) {
    cella(timbratura.profilo_id, timbratura.data_evento)?.timbrature.push(timbratura);
  }
  const viste = new Set<string>();
  for (const ore of oreCantiere) {
    const identita = JSON.stringify([ore.reportId, ore.employeeId, ore.key]);
    if (viste.has(identita)) continue;
    viste.add(identita);
    const profili = personeCollegate.get(ore.employeeId) ?? [];
    // Anche un profilo non più attivo conserva le ore già registrate.
    const candidati = profili.length <= 1 ? profili : profili.filter(p => impiegataNelPeriodo(p, ore.day, ore.day));
    if (candidati.length === 1) cella(candidati[0].id, ore.day)?.oreCantiere.push(ore);
  }
  for (const richiesta of richieste) {
    if (!CAUSALI_ASSENZA.has(richiesta.tipo) || !["in_attesa", "approvata"].includes(richiesta.stato)) continue;
    const giornateRichiesta = giorni.filter((giorno) => giorno >= richiesta.data_inizio && giorno <= richiesta.data_fine);
    for (const giorno of giornateRichiesta) {
      if (richiesta.stato === "approvata" && richiesta.consumo_calendario && !richiesta.consumo_calendario.includes(giorno)) continue;
      // Una richiesta approvata per più giorni può comprendere sabati, festività
      // e giorni cui non è stata allocata alcuna ora. Vale la causale consolidata.
      if (richiesta.stato === "approvata" && richiesta.data_inizio !== richiesta.data_fine &&
        !statoDellaRichiesta(richiesta.tipo, righe.get(richiesta.profilo_id)?.celle.get(giorno)?.giornata?.stato)) continue;
      cella(richiesta.profilo_id, giorno)?.richieste.push(richiesta);
    }
  }

  return [...righe.values()].filter(({ persona, celle }) => celle.size || impiegataNelPeriodo(persona, inizio, fine));
}

export function impiegataNelPeriodo(persona: PersonaMensile, inizio: string, fine: string) {
  return (!!persona.attivo || !!persona.data_cessazione) &&
    (!persona.data_assunzione || persona.data_assunzione <= fine) &&
    (!persona.data_cessazione || persona.data_cessazione >= inizio);
}

export function anomalieCella(cella: CellaMensile, oggi: string): string[] {
  const { giornata, timbrature, oreCantiere } = cella;
  const anomalie: string[] = [];
  if ((giornata?.data ?? timbrature[0]?.data_evento ?? oreCantiere[0]?.day) > oggi) return anomalie;
  if (!giornata && oreCantiere.length) anomalie.push("Da consolidare");
  if (conflittoPermessoParziale(cella)) anomalie.push("Ore ordinarie e permessi superiori al previsto");
  if (giornata && giornata.data <= oggi && intervalloBreve(giornata)) anomalie.push("Intervallo inferiore a 5 minuti");
  else if (giornata && giornataDaVerificare(giornata, oggi) && !permessoParzialeCompatibile(cella)) {
    anomalie.push(giornata.anomalia_motivo || "Giornata HR da verificare");
  }
  if (!giornata && timbrature.length && timbrature[0].data_evento < oggi) {
    anomalie.push("Timbratura senza giornata consolidata");
  }
  const ferieParziali = giornata?.stato === "ferie" && cella.richieste.some(r => r.tipo === "ferie" && r.stato === "approvata"
    && r.data_inizio === giornata.data && r.data_fine === giornata.data && Number(r.ore_richieste) > 0 && Number(r.ore_richieste) < Number(giornata.ore_previste));
  const assenzaIntera = giornata && !ferieParziali && ["assente", "ferie", "malattia", "infortunio", "maternita", "paternita", "lutto"].includes(giornata.stato);
  if (assenzaIntera && oreCantiere.length) anomalie.push("Ore di cantiere su giornata di assenza");
  // Il contrario è normale (magazzino, ufficio, viaggio): in cantiere, però, non si lavora più di quanto si è stati presenti.
  const approvate = oreCantiere.reduce((n, r) => r.pending ? n : n + r.hours, 0);
  if (giornata && !assenzaIntera && giornata.ore_lavorate != null && approvate - Number(giornata.ore_lavorate) >= 0.5) anomalie.push("Più ore sul cantiere che in presenza");
  return anomalie;
}

export function permessoParzialeCompatibile({ giornata: g, richieste }: CellaMensile) {
  if (!g || !["permesso", "rol"].includes(g.stato) ||
    g.anomalia_motivo !== "Timbrature presenti su giornata con richiesta HR approvata" ||
    (g.prima_entrata && !g.ultima_uscita) || !(g.ore_lavorate > 0) || !(g.ore_previste > 0)) return false;
  const approvata = richieste.filter(r => statoDellaRichiesta(r.tipo, g.stato) && r.stato === "approvata" &&
    r.data_inizio === g.data && r.data_fine === g.data && Number(r.ore_richieste) > 0);
  return approvata.length === 1 && Number(g.ore_lavorate) + Number(approvata[0].ore_richieste) <= Number(g.ore_previste);
}

/** Una rettifica manuale non può cancellare un conflitto matematico con assenze approvate. */
export function conflittoPermessoParziale({giornata: g, richieste}: CellaMensile) {
  if (!g || !["ferie","permesso","rol"].includes(g.stato) || !(Number(g.ore_previste)>0)) return false;
  const ore = richieste.filter(r=>(["ferie","permesso","rol"].includes(r.tipo) || SOLO_NELLA_RICHIESTA.has(r.tipo)) && r.stato==="approvata" &&
    r.data_inizio===g.data && r.data_fine===g.data && Number(r.ore_richieste)>0)
    .reduce((sum,r)=>sum+Number(r.ore_richieste),0);
  return Number(g.ore_lavorate)-Number(g.ore_straordinario ?? 0)+ore>Number(g.ore_previste);
}
