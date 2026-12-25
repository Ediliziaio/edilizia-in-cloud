/**
 * Chi è atteso oggi. La timbratura vince sempre; poi le assenze; poi l'orario della scheda.
 * «Manca» solo chi di solito timbra, doveva già essere entrato e non ha un motivo scritto: niente falsi allarmi.
 */
import type { HrProfilo, HrRichiesta } from "@/types/hr";
import { tipoAssenzaLabel } from "@/types/hrDocumenti";
import type { AssenzaScheda } from "./avvisiPresenze";
import { workingDates, projectHoliday, type Holiday } from "./calendarioLavorativo";
import { statoPresenzaHr } from "./presenze";
import { presenzaDaOrarioPossibile } from "./regolePersonale";
import { eAssenza, nomeTipoRichiesta } from "./tipiRichiesta";
import { statoPresenza } from "./timbrature";

export type GruppoOggi = "manca" | "in_azienda" | "in_pausa" | "uscito" | "piu_tardi" | "non_timbra" | "altrove" | "assente" | "riposo" | "senza_orario";
export const GRUPPI_OGGI: GruppoOggi[] = ["manca", "in_azienda", "in_pausa", "uscito", "piu_tardi", "non_timbra", "altrove", "assente", "riposo", "senza_orario"];
export const ETICHETTA_GRUPPO: Record<GruppoOggi, string> = {
  manca: "Mancano", in_azienda: "In azienda", in_pausa: "In pausa", uscito: "Usciti", piu_tardi: "Arrivano più tardi",
  non_timbra: "Attesi, non timbrano", altrove: "Lavorano altrove", assente: "Assenti", riposo: "Oggi non lavorano", senza_orario: "Senza orario",
};

/** Lo stato di oggi in due parole, per una colonna: il motivo se c'è, altrimenti il gruppo. Da tradurre. */
export function statoBreve(p: Pick<PersonaOggi, "gruppo" | "nota">): string {
  if (p.gruppo === "assente" || p.gruppo === "altrove") return p.nota ?? ETICHETTA_GRUPPO[p.gruppo];
  return ({ manca: "Manca", in_azienda: "In azienda", in_pausa: "In pausa", uscito: "Uscito", piu_tardi: "Arriva più tardi", non_timbra: "Non timbra", riposo: "Riposo", senza_orario: "Senza orario" } as const)[p.gruppo];
}

type Scheda = Pick<HrProfilo, "id" | "nome" | "cognome" | "colore_avatar" | "foto_url" | "mansione" | "reparto" | "telefono" | "attivo" | "tipo_contratto" | "data_assunzione"
  | "data_cessazione" | "ore_giornaliere" | "giorni_lavorativi" | "orario_inizio" | "timbra_dall_app" | "ferie_residue" | "permessi_residui_ore" | "rol_residuo_ore">;
export interface PersonaOggi {
  id: string; nome: string; cognome: string; colore: string | null; foto?: string | null; mansione: string | null; reparto: string | null; telefono: string | null;
  gruppo: GruppoOggi;
  /** Frase da tradurre, oppure un'ora già pronta. */
  nota: string | null; ora: string | null;
}
export interface DatiOggi {
  oggi: string; /** «HH:MM» a Roma */ adesso: string;
  profili: readonly Scheda[];
  live: readonly { id: string; last_tipo: string | null; last_ora: string | null }[];
  richieste: readonly Pick<HrRichiesta, "profilo_id" | "tipo" | "stato" | "data_inizio" | "data_fine" | "ore_richieste">[];
  assenze: readonly AssenzaScheda[];
  giornate: readonly { profilo_id: string; stato: string }[];
  festivita: readonly Holiday[];
  /** Chi ha timbrato almeno tre giorni nell'ultimo mese. */
  timbranti: ReadonlySet<string>;
}

const TOLLERANZA_MINUTI = 15;
const ALTROVE = new Set(["smart_working", "trasferta", "formazione", "missione"]);
const RIPOSO = new Set(["non_lavorativo", "festivita"]);
const LAVORA = new Set(["presente", "da_consolidare"]);
const minuti = (ora: string) => Number(ora.slice(0, 2)) * 60 + Number(ora.slice(3, 5));

/** Giorni scritti in un modo che non si riconosce valgono come non lavorativi: nessun falso «manca». */
export function lavoraIl(oggi: string, giorni: string[]) {
  try { return workingDates(oggi, oggi, giorni, []).length > 0; } catch { return false; }
}

export function attesiOggi(d: DatiOggi): PersonaOggi[] {
  const live = new Map(d.live.map((x) => [x.id, x]));
  const giornate = new Map(d.giornate.map((g) => [g.profilo_id, g.stato]));
  const copre = (dal: string, al: string | null) => dal <= d.oggi && (al == null || d.oggi <= al);
  const assenze = new Map(d.assenze.filter((a) => copre(a.data_inizio, a.data_fine)).map((a) => [a.hr_profilo_id, a.tipo]));
  const richieste = new Map<string, string>();
  for (const r of d.richieste) {
    // Straordinari, rimborsi e rettifiche approvati non sono un'assenza.
    if (r.stato !== "approvata" || !r.profilo_id || !copre(r.data_inizio, r.data_fine) || !(eAssenza(r.tipo) || ALTROVE.has(r.tipo))) continue;
    if (!richieste.has(r.profilo_id) || eAssenza(r.tipo)) richieste.set(r.profilo_id, r.tipo);
  }
  const festa = d.festivita.map((h) => projectHoliday(h, Number(d.oggi.slice(0, 4)))).find((h) => h?.projectedDate === d.oggi);

  const decidi = (p: Scheda): [GruppoOggi, (string | null)?, (string | null)?] => {
    const l = live.get(p.id);
    const timbrato = statoPresenza(l?.last_tipo);
    if (timbrato !== "non_timbrato") return [timbrato, null, l?.last_ora];
    const richiesta = richieste.get(p.id), giornata = giornate.get(p.id), scheda = assenze.get(p.id);
    if (richiesta) return [eAssenza(richiesta) ? "assente" : "altrove", nomeTipoRichiesta(richiesta)];
    if (scheda) return ["assente", tipoAssenzaLabel(scheda)];
    if (giornata) {
      if (ALTROVE.has(giornata)) return ["altrove", statoPresenzaHr(giornata).label];
      if (RIPOSO.has(giornata)) return ["riposo", statoPresenzaHr(giornata).label];
      if (LAVORA.has(giornata)) return ["non_timbra", "Presenza già registrata"];
      return ["assente", statoPresenzaHr(giornata).label];
    }
    if (p.data_assunzione && p.data_assunzione > d.oggi) return ["riposo", "Non ancora in servizio"];
    if (p.data_cessazione && p.data_cessazione < d.oggi) return ["riposo", "Contratto finito"];
    if (!presenzaDaOrarioPossibile(p)) return ["senza_orario", "Autonomo o collaboratore"];
    if (festa) return ["riposo", festa.descrizione || "Festività"];
    if (!p.giorni_lavorativi?.length) return ["senza_orario", "Giorni di lavoro non scritti"];
    if (!lavoraIl(d.oggi, p.giorni_lavorativi)) return ["riposo", "Giorno di riposo"];
    const inizio = p.orario_inizio?.slice(0, 5) ?? null;
    if (inizio && minuti(d.adesso) < minuti(inizio)) return ["piu_tardi", null, inizio];
    if (p.timbra_dall_app === false || !d.timbranti.has(p.id)) return ["non_timbra", null, inizio];
    if (!inizio) return ["senza_orario", "Ora di inizio non scritta"];
    return minuti(d.adesso) < minuti(inizio) + TOLLERANZA_MINUTI ? ["piu_tardi", null, inizio] : ["manca", null, inizio];
  };

  return d.profili.filter((p) => p.attivo || (p.data_cessazione && p.data_cessazione >= d.oggi)).map((p) => {
    const [gruppo, nota, ora] = decidi(p);
    return { id: p.id, nome: p.nome, cognome: p.cognome, colore: p.colore_avatar, foto: p.foto_url ?? null, mansione: p.mansione, reparto: p.reparto, telefono: p.telefono, gruppo, nota: nota ?? null, ora: ora ?? null };
  });
}

/** Chi timbra di solito: almeno tre giorni diversi prima di oggi. Come nel database. */
export function chiTimbraDiSolito(righe: readonly { profilo_id: string; data_evento: string }[], oggi: string): Set<string> {
  const giorni = new Map<string, Set<string>>();
  for (const r of righe) if (r.data_evento < oggi) giorni.set(r.profilo_id, (giorni.get(r.profilo_id) ?? new Set()).add(r.data_evento));
  return new Set([...giorni].filter(([, g]) => g.size >= 3).map(([id]) => id));
}
