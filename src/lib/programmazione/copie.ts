/**
 * Copie su più giorni: chi resta fuori, e in che giorno.
 *
 * Il server scrive tutte le giornate o nessuna: bastavano le ferie di una persona un solo giorno per non copiare niente,
 * con «persona assente» e basta. Qui, dai motivi del rifiuto, si toglie dalla copia solo quello che la ferma — la persona
 * che quel giorno non c'è, la scheda che lì non si può mettere — e si dice chi e quando, così si va avanti col resto.
 * Si tocca solo ciò che porta la copia: le schede che nel giorno di arrivo c'erano già restano come sono.
 */
import { giornoBreve, siSovrappongonoDiSicuro, spostaGiorno, stessiInterventi, type Giornata, type Intervento } from "./giornata";
import { etichettaProblema, fermaIlSalvataggio, type NomeDi, type ProblemaGiornate } from "./salvataggi";

/** `nessuno_rimasto`: tolti gli assenti, sulla scheda non c'è più nessuno e quel giorno non si copia. */
export type MotivoFuori = "assenza" | "persona_non_disponibile" | "sovrapposizione" | "cantiere_non_operativo" | "cantiere_mancante" | "orario_non_valido" | "nessuno_rimasto";
/** Una persona tolta da una scheda; senza `personaId`, la scheda intera. */
export interface FuoriDallaCopia { giorno: string; titolo: string; motivo: MotivoFuori; personaId?: string }
export interface CopiaRipulita {
  /** Quello che si può scrivere: i giorni rimasti uguali a prima, o senza schede, non ci sono. */
  giornate: Giornata[];
  fuori: FuoriDallaCopia[];
  /** Quello che non dipende da chi si copia (per esempio un assente già in programma lì): i suoi giorni non sono in `giornate`. */
  restano: ProblemaGiornate[];
}
export interface ModoCopia {
  /** Tolta una persona non resta nessuno: la scheda si tiene (va riassegnata) o quel giorno non si copia. */
  senzaNessuno?: "tieni" | "salta";
  /** Al posto di togliere la persona, la scheda resta com'era: una sostituzione con chi è assente non si fa. */
  lasciaComEra?: boolean;
  /**
   * Spostando, si lascia a casa solo chi quel giorno non c'è: una scheda intera lasciata indietro sparirebbe da tutti e
   * due i giorni, e chi lì ha già un altro lavoro va deciso da chi sposta.
   */
  soloAssenti?: boolean;
}

const DELLA_SCHEDA = new Set(["cantiere_non_operativo", "cantiere_mancante", "orario_non_valido"]);
const DELLA_PERSONA = new Set(["assenza", "persona_non_disponibile"]);

/** Le coppie di schede a cui la stessa persona è assegnata in orari che si toccano, con la regola del server. La seconda comincia dopo. */
function incroci(interventi: readonly Intervento[]): { personaId: string; prima: Intervento; dopo: Intervento }[] {
  const conOra = interventi.filter((i) => !!i.inizio).sort((a, b) => a.inizio!.localeCompare(b.inizio!));
  return conOra.flatMap((prima, k) => conOra.slice(k + 1).filter((dopo) => siSovrappongonoDiSicuro(prima, dopo))
    .flatMap((dopo) => prima.persone.filter((p) => dopo.persone.includes(p)).map((personaId) => ({ personaId, prima, dopo }))));
}

/** Toglie dalle giornate quello che il server non accetta. `prima`: com'erano quei giorni; senza, la copia li sostituisce per intero. */
export function togliImpedimenti(giornate: readonly Giornata[], prima: Readonly<Record<string, Giornata | undefined>>, problemi: readonly ProblemaGiornate[], modo: ModoCopia = {}): CopiaRipulita {
  const out: CopiaRipulita = { giornate: [], fuori: [], restano: [] };
  for (const g of giornate) {
    const suoi = problemi.filter((p) => p.giorno === g.giorno && fermaIlSalvataggio(p));
    if (!suoi.length) { out.giornate.push(g); continue; }
    const erano = new Map((prima[g.giorno]?.interventi ?? []).map((i) => [i.id, i]));
    const portata = (i: Intervento) => { const era = erano.get(i.id); return !era || !stessiInterventi([era], [i]); };
    const via = new Map<string, Set<string>>();
    const scartate = new Set<string>();
    const fuori: FuoriDallaCopia[] = [];
    const restano: ProblemaGiornate[] = [];
    const togli = (i: Intervento, personaId: string, motivo: MotivoFuori) => {
      const gia = via.get(i.id) ?? new Set<string>();
      if (gia.has(personaId)) return;
      via.set(i.id, gia.add(personaId));
      fuori.push({ giorno: g.giorno, titolo: i.titolo, motivo, personaId });
    };
    for (const p of suoi) {
      if (DELLA_PERSONA.has(p.tipo) && p.personaId) {
        const dove = g.interventi.filter((i) => i.persone.includes(p.personaId!) && portata(i));
        if (dove.length) for (const i of dove) togli(i, p.personaId, p.tipo as MotivoFuori);
        else restano.push(p);
      } else if (DELLA_SCHEDA.has(p.tipo)) {
        const i = g.interventi.find((x) => x.id === p.interventoId);
        if (!i || modo.soloAssenti || !portata(i)) restano.push(p);
        else if (!scartate.has(i.id)) { scartate.add(i.id); fuori.push({ giorno: g.giorno, titolo: i.titolo, motivo: p.tipo as MotivoFuori }); }
      } else if (p.tipo !== "sovrapposizione") restano.push(p);
    }
    // Il server dice solo il giorno: chi è in due posti si trova qui, dopo aver tolto gli assenti (che possono bastare).
    const doppio = suoi.find((p) => p.tipo === "sovrapposizione");
    if (doppio) {
      const tutti = incroci(g.interventi);
      const nostri = tutti.filter((x) => portata(x.prima) || portata(x.dopo));
      if (!nostri.length) restano.push(...(tutti.length ? [...new Set(tutti.map((x) => x.personaId))].map((personaId) => ({ ...doppio, personaId })) : [doppio]));
      for (const { personaId, prima: a, dopo: b } of nostri) {
        if (scartate.has(a.id) || scartate.has(b.id) || via.get(a.id)?.has(personaId) || via.get(b.id)?.has(personaId)) continue;
        if (!modo.soloAssenti) togli(portata(b) ? b : a, personaId, "sovrapposizione");
        else if (!restano.some((r) => r.tipo === doppio.tipo && r.personaId === personaId)) restano.push({ ...doppio, personaId });
      }
    }
    // Un giorno che non si tocca non ha nemmeno esclusi: resta com'è, e si dice perché.
    if (restano.length) { out.restano.push(...restano); continue; }
    out.fuori.push(...fuori);
    const comEra = (i: Intervento) => { const era = erano.get(i.id); return era ? [era] : []; };
    const interventi = g.interventi.flatMap((i) => {
      if (scartate.has(i.id)) return comEra(i);
      const tolte = via.get(i.id);
      if (!tolte) return [i];
      if (modo.lasciaComEra) return comEra(i);
      const persone = i.persone.filter((p) => !tolte.has(p));
      if (!persone.length && !i.esterni?.length && modo.senzaNessuno === "salta") {
        out.fuori.push({ giorno: g.giorno, titolo: i.titolo, motivo: "nessuno_rimasto" });
        return comEra(i);
      }
      return [{ ...i, persone, capoId: i.capoId && tolte.has(i.capoId) ? null : i.capoId }];
    });
    const era = prima[g.giorno];
    if (interventi.length && !(era && stessiInterventi(era.interventi, interventi))) out.giornate.push({ ...g, interventi });
  }
  return out;
}

const PERCHE: Record<MotivoFuori, string> = {
  assenza: "assente o a riposo",
  persona_non_disponibile: "non è più in elenco",
  sovrapposizione: "ha già un altro lavoro alla stessa ora",
  cantiere_non_operativo: "commessa chiusa o sospesa",
  cantiere_mancante: "commessa da scegliere",
  orario_non_valido: "orario da correggere",
  nessuno_rimasto: "non resta nessuno, quel giorno non si copia",
};

export interface RigaFuori { chiave: string; chi: string; perche: string; giorni: string[] }

/** Una riga per persona (o per scheda) e motivo, con i suoi giorni: «Luca Bianchi · assente o a riposo · lun 21 dic, mar 22 dic». */
export function righeFuori(fuori: readonly FuoriDallaCopia[], nomeDi: NomeDi): RigaFuori[] {
  const righe = new Map<string, RigaFuori>();
  for (const f of fuori) {
    const chiave = `${f.motivo}:${f.personaId ?? f.titolo}`;
    const riga = righe.get(chiave) ?? { chiave, chi: f.personaId ? nomeDi(f.personaId)?.trim() || "Una persona" : f.titolo, perche: PERCHE[f.motivo], giorni: [] };
    if (!riga.giorni.includes(f.giorno)) riga.giorni.push(f.giorno);
    righe.set(chiave, riga);
  }
  return [...righe.values()].map((r) => ({ ...r, giorni: r.giorni.sort() }));
}

/** I giorni che non si toccano, col motivo: «mer 23 dic: Luca Bianchi assente o a riposo». */
export const righeFerme = (restano: readonly ProblemaGiornate[], nomeDi: NomeDi): string[] => [...new Set(restano.map((p) => etichettaProblema(p, nomeDi)))];

/** La stessa cosa in una riga sola: «Luca Bianchi assente o a riposo (lun 21 dic); …». */
export function testoFuori(fuori: readonly FuoriDallaCopia[], restano: readonly ProblemaGiornate[], nomeDi: NomeDi): string {
  // «Non resta nessuno» è la conseguenza di una riga che c'è già: ripeterla allungherebbe e basta.
  const conMotivo = fuori.filter((f) => f.motivo !== "nessuno_rimasto");
  return [...righeFuori(conMotivo, nomeDi).map((r) => `${r.chi} ${r.perche} (${r.giorni.map(giornoBreve).join(", ")})`), ...righeFerme(restano, nomeDi)].join("; ");
}

const NOMI_USCITA: Record<string, [string, string]> = { manutenzione: ["assistenza", "assistenze"], sopralluogo: ["sopralluogo", "sopralluoghi"], commissione: ["commissione in agenda", "commissioni in agenda"] };

/** «1 assistenza e 2 sopralluoghi»: le uscite che una copia lascia nel loro giorno. */
export function testoUscite(uscite: readonly Pick<Intervento, "tipo">[]): string {
  const quanti = new Map<string, number>();
  for (const u of uscite) quanti.set(NOMI_USCITA[u.tipo] ? u.tipo : "altro", (quanti.get(NOMI_USCITA[u.tipo] ? u.tipo : "altro") ?? 0) + 1);
  const parti = [...quanti].map(([tipo, n]) => `${n} ${(NOMI_USCITA[tipo] ?? ["impegno in agenda", "impegni in agenda"])[n === 1 ? 0 : 1]}`);
  return parti.length > 1 ? `${parti.slice(0, -1).join(", ")} e ${parti.at(-1)}` : parti[0] ?? "";
}

/** «1 assistenza resta nel suo giorno», «1 assistenza e 2 sopralluoghi restano nel loro giorno»; vuoto se non ce ne sono. */
export const uscitaResta = (uscite: readonly Pick<Intervento, "tipo">[]): string =>
  !uscite.length ? "" : `${testoUscite(uscite)} ${uscite.length === 1 ? "resta nel suo giorno" : "restano nel loro giorno"}`;

/** Le feste e le chiusure fra due giorni, dal lunedì al venerdì: servono a dire perché in una copia quel giorno manca. */
export function festeFra(dal: string, al: string, chiusure: ReadonlySet<string>): string[] {
  return [...chiusure].filter((g) => g > dal && g <= al && ![0, 6].includes(new Date(`${g}T12:00:00Z`).getUTCDay())).sort();
}

/** L'ultima giornata preparata prima di questa, al massimo una settimana indietro: di lunedì è il venerdì, o il sabato se ci si è lavorato. */
export async function ultimaPreparata<G extends Giornata>(leggi: (giorno: string) => Promise<G | null>, giorno: string): Promise<G | null> {
  for (let k = 1; k <= 7; k++) {
    const g = await leggi(spostaGiorno(giorno, -k));
    if (g?.interventi.length) return g;
  }
  return null;
}

/** «Anche domani» solo se il prossimo giorno di lavoro è davvero domani: di venerdì, o prima di una festa, dice quale. */
export function etichettaAnche(prossimo: string | undefined, oggi: string): string {
  return !prossimo || prossimo === spostaGiorno(oggi, 1) ? "Anche domani" : `Anche ${giornoBreve(prossimo)}`;
}
