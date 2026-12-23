/**
 * Il registro delle timbrature una giornata per riga, con segnalato solo ciò che non torna.
 * Nel dubbio non segnala: riposi, feste, permessi approvati e giornate già corrette a mano non sono anomalie.
 */
import type { HrProfilo, HrRichiesta } from "@/types/hr";
import { lavoraIl } from "./attesiOggi";
import { projectHoliday, type Holiday } from "./calendarioLavorativo";
import { NON_DIPENDENTI } from "./regolePersonale";
import { eAssenza } from "./tipiRichiesta";
import { oreMinuti, riepilogoGiornaliero, unisciNotti, type RigaRiepilogoGiorno, type RigaTimbratura } from "./timbrature";

const RITARDO_MINUTI = 15;
/** Oltre le ore previste si segnala solo da due ore in su; senza ore nella scheda, da dieci. */
const OLTRE_MINUTI = 120, LUNGA_MINUTI = 600;

export interface Segnale { chiave: "uscita" | "entrata" | "doppia" | "ritardo" | "lunga" | "cambiata"; testo: string; valori?: Record<string, string> }
type SchedaOrario = Pick<HrProfilo, "id" | "attivo" | "tipo_contratto" | "orario_inizio" | "orario_fine" | "giorni_lavorativi" | "ore_giornaliere">;
export interface GiornataRegistro<T extends RigaTimbratura = RigaTimbratura> extends RigaRiepilogoGiorno {
  chiave: string; eventi: T[]; cantieri: string[]; segnali: Segnale[];
  /** Oggi, non ancora uscito. */ inCorso: boolean;
  /** Ore scritte a mano in Presenze: valgono quelle. */ corretta: boolean;
}
export interface DatiRegistro<T extends RigaTimbratura> {
  oggi: string; righe: readonly T[]; profili: readonly SchedaOrario[];
  richieste: readonly Pick<HrRichiesta, "profilo_id" | "tipo" | "stato" | "data_inizio" | "data_fine">[];
  corrette: readonly { profilo_id: string; data: string; ore_lavorate: number | null; anomalia: boolean | null }[];
  festivita: readonly Holiday[];
}

const CHIAVE_ANOMALIA: Record<string, Segnale["chiave"]> = { "Uscita mancante": "uscita", "Uscita senza entrata": "entrata", "Entrata mancante": "entrata", "Due entrate di fila": "doppia" };
const minuti = (ora: string) => Number(ora.slice(0, 2)) * 60 + Number(ora.slice(3, 5));

export function giornateRegistro<T extends RigaTimbratura>(d: DatiRegistro<T>): GiornataRegistro<T>[] {
  const righe = unisciNotti(d.righe);
  const eventi = new Map<string, T[]>();
  for (const r of righe) { const k = `${r.profilo_id}|${r.data_evento}`; const g = eventi.get(k); if (g) g.push(r); else eventi.set(k, [r]); }
  const schede = new Map(d.profili.map((p) => [p.id, p]));
  const corrette = new Map(d.corrette.map((g) => [`${g.profilo_id}|${g.data}`, g]));
  const approvate = new Map<string, typeof d.richieste[number][]>();
  for (const r of d.richieste) if (r.stato === "approvata" && r.profilo_id) approvate.set(r.profilo_id, [...(approvate.get(r.profilo_id) ?? []), r]);
  const feste = new Map<number, Set<string>>();
  const festa = (g: string) => {
    const anno = Number(g.slice(0, 4));
    if (!feste.has(anno)) feste.set(anno, new Set(d.festivita.map((h) => projectHoliday(h, anno)?.projectedDate).filter((x): x is string => !!x)));
    return feste.get(anno)!.has(g);
  };

  return riepilogoGiornaliero(righe).map((g) => {
    const chiave = `${g.profilo_id}|${g.data}`, suoi = eventi.get(chiave)!;
    suoi.sort((a, b) => (a.ora_evento ?? "").localeCompare(b.ora_evento ?? "") || (a.timestamp ?? "").localeCompare(b.timestamp ?? ""));
    const base = { ...g, chiave, eventi: suoi, cantieri: [...new Set(suoi.map((e) => e.cantiere_codice).filter((c): c is string => !!c))], inCorso: false, corretta: false };
    const mano = corrette.get(chiave);
    if (mano) return { ...base, corretta: true, lavoratiMin: mano.ore_lavorate == null ? null : Math.round(mano.ore_lavorate * 60), segnali: mano.anomalia ? [{ chiave: "cambiata", testo: "Timbrata dopo la correzione" }] : [] };

    let anomalie = g.anomalia ? g.anomalia.split(", ") : [];
    const inCorso = g.data >= d.oggi && anomalie.includes("Uscita mancante");
    if (inCorso) anomalie = anomalie.filter((a) => a !== "Uscita mancante");
    const segnali: Segnale[] = anomalie.map((testo) => ({ chiave: CHIAVE_ANOMALIA[testo] ?? "doppia", testo }));

    const p = schede.get(g.profilo_id);
    const coperte = (approvate.get(g.profilo_id) ?? []).filter((r) => r.data_inizio <= g.data && r.data_fine >= g.data).map((r) => r.tipo as string);
    const inizio = p?.orario_inizio?.slice(0, 5), fine = p?.orario_fine?.slice(0, 5);
    if (p && inizio && g.entrata && !g.anomalia.includes("ntrata") && !NON_DIPENDENTI.has(p.tipo_contratto ?? "") && p.giorni_lavorativi?.length
      && lavoraIl(g.data, p.giorni_lavorativi) && !festa(g.data) && !coperte.some((tipo) => eAssenza(tipo) || tipo === "cambio_turno" || tipo === "trasferta")) {
      const ritardo = minuti(g.entrata) - minuti(inizio);
      // Chi entra a orario già finito è stato chiamato fuori turno, non è in ritardo.
      if (ritardo > RITARDO_MINUTI && (!fine || fine <= inizio || g.entrata < fine))
        segnali.push({ chiave: "ritardo", testo: "In ritardo di {tempo}", valori: { tempo: ritardo < 60 ? `${ritardo} min` : `${oreMinuti(ritardo)} h` } });
    }
    // Chi non timbra la pausa ha un'ora di pranzo dentro le ore: non sono ore in più.
    const pausaNonTimbrata = g.pausaMin > 0 ? 0 : 60;
    const previste = Number(p?.ore_giornaliere ?? 0) * 60;
    if (g.lavoratiMin != null && !coperte.includes("straordinario") && g.lavoratiMin >= (previste > 0 ? previste + OLTRE_MINUTI : LUNGA_MINUTI) + pausaNonTimbrata)
      segnali.push({ chiave: "lunga", testo: "Più ore del previsto" });
    return { ...base, inCorso, segnali };
  });
}

export function filtraGiornate<T extends RigaTimbratura>(giornate: readonly GiornataRegistro<T>[], f: { testo?: string; reparto?: string; mansione?: string; profilo?: string | null; soloSegnali?: boolean }) {
  const testo = (f.testo ?? "").trim().toLowerCase();
  return giornate.filter((g) => (!f.profilo || g.profilo_id === f.profilo) && (!f.reparto || g.reparto === f.reparto) && (!f.mansione || g.mansione === f.mansione)
    && (!f.soloSegnali || g.segnali.length > 0)
    && (!testo || g.persona.toLowerCase().includes(testo) || g.eventi.some((e) => `${e.cantiere_codice ?? ""} ${e.cantiere_descrizione ?? ""}`.toLowerCase().includes(testo))));
}
