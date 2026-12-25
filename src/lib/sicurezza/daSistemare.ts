/**
 * Cosa non è in regola nella sicurezza dell'azienda (25/12/2026): una riga per ogni cosa da fare, con dove, chi e
 * dove si risolve. Qui solo si mettono in fila fatti già registrati: le regole di validità restano nei loro file
 * (`sicurezza_scadenze`, `statiDocumenti`, `fasePos`, `statoPosCommessa`).
 */
import { differenceInCalendarDays, parseISO } from "date-fns";
import type { ScadenzaAzienda } from "@/hooks/useHrDocumenti";
import type { FiguraSicurezza, PosRiga } from "@/hooks/usePos";
import type { SicurezzaEvento } from "@/integrations/supabase/appDatabase";
import { NOME_TIPO_SICUREZZA, type ScadenzaSicurezza } from "@/lib/sicurezza/scadenzeCommessa";
import { fasePos } from "@/lib/sicurezza/workflow";
import { statoPosCommessa } from "@/lib/sicurezza/posIter";
import { categoriaLabel } from "@/types/hrDocumenti";
import { vociMancanti } from "../../../supabase/functions/_shared/posModello";

export type GruppoSicurezza = "segnalazioni" | "attestati" | "documenti" | "senza_pos" | "pos";

export interface VoceDaSistemare {
  id: string;
  gruppo: GruppoSicurezza;
  /** Rosso: scaduto, infortunio da prendere in carico, verifica negativa. Il resto è arancio. */
  grave: boolean;
  cosa: string;
  dove: string | null;
  /** Chi se ne occupa. `null` = nessuno indicato, e la pagina lo dice. */
  chi: string | null;
  quando: string | null;
  /** Prima i numeri più bassi: giorni che mancano, negativi se è già passata. */
  urgenza: number;
  to: string;
}

type T = (frase: string, valori?: Record<string, string | number>) => string;
export type CommessaSicurezza = {
  id: string; order_code: string | null; description: string | null; work_start_date?: string | null; assigned_to?: string | null;
};
export type ScadenzaSicurezzaAzienda = ScadenzaSicurezza & { order_id: string | null };

const HUB = "/azienda/sicurezza-cantiere";
/** Gli attestati della sicurezza: patente, contratto e documenti d'identità restano nel Personale. */
const CATEGORIE_SICUREZZA = ["corso_sicurezza", "visita_medica", "idoneita"];
/** Solo per il nome da mostrare: l'elenco delle figure sta in `FigureSicurezzaTab`. */
const RUOLO: Record<string, string> = {
  datore_lavoro: "Datore di lavoro", direttore_tecnico: "Direttore tecnico di cantiere", capocantiere: "Capocantiere", rspp: "RSPP",
  medico_competente: "Medico competente", rls: "RLS aziendale", rlst: "RLST territoriale", addetto_antincendio: "Addetto antincendio ed evacuazione",
  addetto_primo_soccorso: "Addetto al primo soccorso", dirigente: "Dirigente", preposto: "Preposto",
};
export const TIPO_EVENTO: Record<SicurezzaEvento["tipo"], string> = {
  infortunio: "Infortunio", quasi_incidente: "Quasi incidente", pericolo: "Situazione pericolosa",
};

const giorno = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const mancano = (iso: string, oggi: string) => differenceInCalendarDays(parseISO(iso.slice(0, 10)), parseISO(oggi));
function quandoScadeIl(iso: string, giorni: number, t: T): string {
  if (giorni < 0) return t("scaduto il {data}", { data: giorno(iso) });
  if (giorni === 0) return t("scade oggi");
  return t("scade il {data}", { data: giorno(iso) });
}
const nomeCommessa = (c: CommessaSicurezza | undefined) => (c ? [c.order_code, c.description].filter(Boolean).join(" · ") || null : null);

export function vociDaSistemare({ oggi, eventi, scadenze, attestati, figure, pos, senzaPos, commesse, nomi, t }: {
  oggi: string;
  eventi: readonly SicurezzaEvento[];
  scadenze: readonly ScadenzaSicurezzaAzienda[];
  attestati: readonly ScadenzaAzienda[];
  figure: readonly FiguraSicurezza[];
  pos: readonly PosRiga[];
  senzaPos: readonly CommessaSicurezza[];
  commesse: ReadonlyMap<string, CommessaSicurezza>;
  nomi: ReadonlyMap<string, string>;
  t: T;
}): VoceDaSistemare[] {
  const voci: VoceDaSistemare[] = [];
  const responsabile = (c: CommessaSicurezza | undefined) => (c?.assigned_to ? nomi.get(c.assigned_to) ?? null : null);

  for (const e of eventi) {
    if (e.stato === "chiusa") continue;
    voci.push({
      id: `evento:${e.id}`, gruppo: "segnalazioni", grave: e.stato === "nuova" && e.tipo === "infortunio",
      cosa: `${t(TIPO_EVENTO[e.tipo])}: ${e.descrizione}`,
      dove: nomeCommessa(e.order_id ? commesse.get(e.order_id) : undefined) ?? e.luogo,
      chi: e.gestita_da ? nomi.get(e.gestita_da) ?? null : null,
      quando: e.stato === "nuova" ? t("da prendere in carico") : t("da chiudere"),
      // Una segnalazione non aspetta: sta sopra le scadenze, la più vecchia per prima.
      urgenza: -10_000 + mancano(e.accaduto_il, oggi), to: `${HUB}?tab=eventi`,
    });
  }
  for (const s of scadenze) {
    const giorni = mancano(s.data_scadenza, oggi), titolo = s.titolo?.trim() || t(NOME_TIPO_SICUREZZA[s.tipo ?? ""] ?? "Documento");
    const c = s.order_id ? commesse.get(s.order_id) : undefined, cerca = encodeURIComponent(s.titolo?.trim() || s.subappaltatore || "");
    voci.push({
      id: `${s.origine}:${s.riferimento_id}`, gruppo: "documenti", grave: giorni < 0, cosa: titolo,
      dove: nomeCommessa(c), chi: s.subappaltatore ?? responsabile(c), quando: quandoScadeIl(s.data_scadenza, giorni, t), urgenza: giorni,
      to: s.origine === "adempimento" ? `${HUB}?tab=scadenzario&sic_scadenze_cerca=${cerca}`
        : s.origine === "durc_ditta" ? `${HUB}?tab=subappaltatori&sic_subappaltatori_cerca=${encodeURIComponent(s.subappaltatore ?? "")}`
        : s.order_id ? `/azienda/ordini/${s.order_id}?tab=cantiere&vista_cantiere=sicurezza`
        : `${HUB}?tab=documenti&sic_documenti_cerca=${cerca}`,
    });
  }
  for (const d of attestati) {
    if (d.attivo === false || !d.data_scadenza || !CATEGORIE_SICUREZZA.includes(d.categoria) || (d.stato !== "scaduto" && d.stato !== "in_scadenza")) continue;
    const giorni = mancano(d.data_scadenza, oggi);
    voci.push({
      id: `attestato:${d.id}`, gruppo: "attestati", grave: d.stato === "scaduto", cosa: d.titolo?.trim() || t(categoriaLabel(d.categoria)),
      dove: d.mansione, chi: d.persona, quando: quandoScadeIl(d.data_scadenza, giorni, t), urgenza: giorni,
      to: `/azienda/personale?tab=documenti&filtro=${d.stato}`,
    });
  }
  for (const f of figure) {
    if (!f.scadenza) continue;
    const giorni = mancano(f.scadenza, oggi);
    if (giorni > 30) continue;
    voci.push({
      id: `figura:${f.id}`, gruppo: "attestati", grave: giorni < 0, cosa: f.attestato?.trim() || t("Attestato"), dove: t(RUOLO[f.ruolo] ?? f.ruolo),
      chi: f.nominativo, quando: quandoScadeIl(f.scadenza, giorni, t), urgenza: giorni, to: `${HUB}?tab=figure`,
    });
  }
  for (const p of pos) {
    const fase = fasePos(p), negativo = statoPosCommessa(p, null).esitoNegativo;
    if (!negativo && fase !== "compilare" && fase !== "approvare") continue;
    const c = commesse.get(p.order_id), n = p.daCompilare ? 0 : vociMancanti(p.contenuto).length;
    voci.push({
      id: `pos:${p.id}`, gruppo: "pos", grave: negativo,
      cosa: negativo ? t("Verifica negativa: i lavori non possono iniziare") : fase === "approvare" ? t("POS da approvare") : p.daCompilare ? t("POS da compilare") : n === 1 ? t("POS: 1 voce da completare") : t("POS: {n} voci da completare", { n }),
      dove: nomeCommessa(c) ?? [p.commessa?.order_code, p.commessa?.description].filter(Boolean).join(" · "),
      chi: responsabile(c), quando: null, urgenza: negativo ? -5_000 : 40, to: `${HUB}/pos/${p.id}`,
    });
  }
  for (const c of senzaPos) voci.push({
    id: `senza:${c.id}`, gruppo: "senza_pos", grave: false, cosa: t("Cantiere senza POS"), dove: nomeCommessa(c), chi: responsabile(c),
    quando: c.work_start_date ? t("lavori iniziati il {data}", { data: giorno(c.work_start_date) }) : null, urgenza: 35,
    to: `/azienda/ordini/${c.id}?tab=cantiere&vista_cantiere=sicurezza`,
  });
  // Prima il rosso; poi l'urgenza; a parità un ordine fisso, così l'elenco non si rimescola.
  return voci.sort((a, b) => Number(b.grave) - Number(a.grave) || a.urgenza - b.urgenza || a.id.localeCompare(b.id));
}
