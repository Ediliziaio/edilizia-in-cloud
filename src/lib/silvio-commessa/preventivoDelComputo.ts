/**
 * Il preventivo di un computo scelto come fonte (28/12/2026). Silvio leggeva solo le voci: la commessa nasceva
 * anche da un computo mai vinto e senza legame col preventivo, così se ne poteva creare una seconda.
 * Un computo senza preventivo è ancora una bozza: si ferma anche lui, come «Crea commessa» nel computo. Vale per
 * le commesse nuove: in «Completa con Silvio» il computo resta una fonte come le altre.
 */
import { supabase } from "@/integrations/supabase/client";
import { moduleSourceTag } from "@/lib/moduli/quoteBridge";
import { preventivoNonVinto, SOLO_DA_UN_VINTO } from "@/lib/preventivi/prefillPreventivo";

export interface PreventivoDelComputo {
  id: string;
  status: string;
  /** È già nata una commessa, anche se ora è nel cestino: il database ne accetta una sola. */
  usato: boolean;
}

export const COMPUTO_GIA_USATO = "Da questo computo è già nata una commessa: aprila dall'elenco delle commesse, non se ne crea una seconda.";
export const COMPUTO_DA_COLLEGARE = "Il computo ha un preventivo vinto, ma questa bozza è di prima: aggiungi di nuovo il computo dalle Fonti, così la commessa resta collegata al preventivo.";
export const COMPUTO_DI_UN_ALTRO = "Ci sono due preventivi vinti nella stessa commessa: tienine uno e togli l'altro dalle Fonti. Ogni preventivo vinto fa la sua commessa.";

/** Un computo fatto nel programma. Un file caricato (XPWE, Excel) ha per id il suo percorso: non ha un preventivo, e non si ferma. */
export const eComputoDelProgramma = (id: string | null | undefined): id is string =>
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id ?? "");

export async function leggiPreventivoDelComputo(companyId: string, draftId: string): Promise<PreventivoDelComputo | null> {
  const { data, error } = await supabase.from("quotes").select("id, status")
    .eq("company_id", companyId).eq("source", moduleSourceTag("computo", draftId)).is("deleted_at", null)
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  // Una lettura fallita non vuol dire «senza preventivo».
  if (error) throw new Error("Non riesco a leggere il preventivo di questo computo: riprova.");
  if (!data) return null;
  const { data: commesse, error: e2 } = await supabase.from("orders").select("id")
    .eq("company_id", companyId).eq("quote_id", data.id).limit(1);
  if (e2) throw new Error("Non riesco a leggere il preventivo di questo computo: riprova.");
  return { id: data.id, status: data.status ?? "bozza", usato: (commesse ?? []).length > 0 };
}

/** Perché da questo computo la commessa nuova non può nascere; null se può. */
export function motivoFermoDelComputo(p: PreventivoDelComputo | null): string | null {
  if (!p) return SOLO_DA_UN_VINTO;
  if (p.usato) return COMPUTO_GIA_USATO;
  return preventivoNonVinto(p.status) ? SOLO_DA_UN_VINTO : null;
}
