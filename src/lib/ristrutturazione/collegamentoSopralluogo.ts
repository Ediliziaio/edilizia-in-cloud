/**
 * Il preventivo Ristrutturazione collegato al sopralluogo da cui nasce (22/12/2026).
 *
 * La colonna `rst_progetti.survey_id` è di `supabase/migrations/20291231330000_rst_progetti_sopralluogo.sql`.
 * Finché non c'è, il collegamento resta nel browser di chi ha creato il preventivo e si riprova a salvarlo a ogni
 * apertura: nessun salvataggio del preventivo dipende da quella colonna.
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { getSurvey } from "@/lib/api/surveys";
import {
  datiRstDalRilievo, lavorazioniDalRilievo, leggiSopralluogoRst, type DatiRstDalRilievo, type LavorazioneRilevata,
} from "@/lib/ristrutturazione/catenaSopralluogo";
import type { SurveyMediaRow } from "@/types/surveys";

const chiaveLegame = (progettoId: string) => `rst-collegamento:${progettoId}`;
const chiaveViste = (progettoId: string) => `rst-lavorazioni-viste:${progettoId}`;
const leggi = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const scrivi = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* navigazione privata */ } };

export function sopralluogoDelProgetto(progetto: { id: string } & Record<string, unknown> | null | undefined): string | null {
  if (!progetto?.id) return null;
  return leggiSopralluogoRst(progetto) ?? leggiSopralluogoRst({ survey_id: leggi(chiaveLegame(progetto.id)) });
}

/** Salva il collegamento: nel database se può, altrimenti nel browser. Non lancia mai. */
export async function salvaSopralluogoRst(progettoId: string, companyId: string, surveyId: string): Promise<"database" | "browser"> {
  scrivi(chiaveLegame(progettoId), surveyId);
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (supabase as any).from("rst_progetti").update({ survey_id: surveyId }).eq("id", progettoId).eq("company_id", companyId).select("id").maybeSingle();
    if (!error && data) { try { localStorage.removeItem(chiaveLegame(progettoId)); } catch { /* resta */ } return "database"; }
    if (error && !/survey_id/.test(error.message ?? "")) console.warn("[ristrutturazione] collegamento al sopralluogo non salvato", error.message);
  } catch { /* rete */ }
  return "browser";
}

/** Le lavorazioni già aggiunte o rimandate su questo preventivo: non si ripropongono. */
export function lavorazioniViste(progettoId: string): Set<string> {
  try { const v = JSON.parse(leggi(chiaveViste(progettoId)) ?? "[]"); return new Set(Array.isArray(v) ? v.map(String) : []); } catch { return new Set(); }
}
export function segnaLavorazioniViste(progettoId: string, ids: readonly string[]): Set<string> {
  const tutte = new Set([...lavorazioniViste(progettoId), ...ids]);
  scrivi(chiaveViste(progettoId), JSON.stringify([...tutte]));
  return tutte;
}

export interface RilievoDellaRistrutturazione {
  surveyId: string;
  codice: string | null;
  dati: DatiRstDalRilievo;
  lavorazioni: LavorazioneRilevata[];
  foto: SurveyMediaRow[];
}

export function useRilievoRst(surveyId: string | null) {
  return useQuery({
    queryKey: ["rst-rilievo", surveyId],
    enabled: !!surveyId,
    staleTime: 30_000,
    queryFn: async (): Promise<RilievoDellaRistrutturazione> => {
      const detail = await getSurvey(surveyId!);
      return {
        surveyId: detail.survey.id, codice: detail.survey.code ?? null,
        dati: datiRstDalRilievo(detail), lavorazioni: lavorazioniDalRilievo(detail),
        foto: detail.media.filter((m) => ["photo", "annotated_photo"].includes(m.type) && !!m.url && (!m.mime_type || m.mime_type.startsWith("image/"))),
      };
    },
  });
}
