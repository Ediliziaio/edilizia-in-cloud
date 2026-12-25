/**
 * Note, dati generali e stanze del rilievo non ancora arrivati al gestionale (telefono, 25/12/2026).
 * Il salvataggio automatico provava una volta sola: caduta la rete, chiudere l'app le perdeva. Qui se ne tiene la
 * copia, solo dei campi cambiati, finché il gestionale non li ha. Una per persona e per sopralluogo, sette giorni.
 */
import type { SurveyAreaRow } from "@/types/surveys";
import { sameSurveyJson } from "@/lib/surveys/autosave";

type Dati = Record<string, unknown>;
export interface ModificheInAttesa {
  /** Solo le chiavi cambiate. */
  header: Dati;
  notes?: string;
  /** Le note del gestionale quando le ho cambiate: se un collega le ha riscritte non si butta via niente. */
  notesPrima?: string;
  areas: Record<string, Partial<SurveyAreaRow>>;
}
const VALIDE = 7 * 24 * 3600 * 1000;
export const chiaveModifiche = (userId: string, surveyId: string) => `sopralluogo-modifiche:v1:${userId}:${surveyId}`;

const cambiate = (mie: Dati, server: Dati) => Object.fromEntries(Object.entries(mie).filter(([k, v]) => !sameSurveyJson(v, server[k])));

/** Ciò che è sullo schermo e non ancora nel gestionale. `null`: è tutto salvato. */
export function modificheDaTenere(mie: { header: Dati; notes: string; areas: Map<string, Partial<SurveyAreaRow>> }, server: { header: Dati; notes: string; areas: SurveyAreaRow[] }): ModificheInAttesa | null {
  const m: ModificheInAttesa = { header: cambiate(mie.header, server.header), areas: {} };
  if (mie.notes !== server.notes) { m.notes = mie.notes; m.notesPrima = server.notes; }
  for (const [id, bozza] of mie.areas) {
    const riga = server.areas.find((a) => a.id === id);
    if (!riga) continue;
    const dati = cambiate((bozza.area_data ?? {}) as Dati, (riga.area_data ?? {}) as Dati);
    const patch: Partial<SurveyAreaRow> = {
      ...(bozza.name !== undefined && bozza.name !== riga.name && { name: bozza.name }),
      ...(Object.keys(dati).length > 0 && { area_data: dati as SurveyAreaRow["area_data"] }),
    };
    if (Object.keys(patch).length) m.areas[id] = patch;
  }
  return Object.keys(m.header).length || m.notes !== undefined || Object.keys(m.areas).length ? m : null;
}

/** Le note da rimettere sullo schermo: le mie, ma se nel frattempo le ha scritte anche un collega si tengono tutte e due. */
export function noteRiprese(m: ModificheInAttesa, server: string): string {
  if (m.notes === undefined) return server;
  if (server === (m.notesPrima ?? "") || !server.trim() || m.notes.includes(server)) return m.notes;
  return server.includes(m.notes) ? server : `${server}\n\n${m.notes}`;
}

export function leggiModifiche(chiave: string, ora = Date.now()): ModificheInAttesa | null {
  try {
    const d = JSON.parse(localStorage.getItem(chiave) ?? "null");
    if (!d || typeof d !== "object" || typeof d.il !== "number") return null;
    if (ora - d.il > VALIDE) { localStorage.removeItem(chiave); return null; }
    return {
      header: d.header ?? {}, areas: d.areas ?? {},
      ...(typeof d.notes === "string" && { notes: d.notes, notesPrima: String(d.notesPrima ?? "") }),
    };
  } catch { return null; }
}

/** Torna `false` se il telefono non ha potuto scrivere: allora non si può dire «al sicuro». */
export function scriviModifiche(chiave: string, m: ModificheInAttesa | null): boolean {
  try {
    if (m) localStorage.setItem(chiave, JSON.stringify({ ...m, il: Date.now() }));
    else localStorage.removeItem(chiave);
    return true;
  } catch { return false; }
}
