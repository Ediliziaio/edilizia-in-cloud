/**
 * Computo o modello del modulo, per il preventivo chiesto su WhatsApp (07/12/2026).
 *
 * Regola di Florin: «i modelli veri sono o il computo oppure i vari modelli attivi».
 *  - «computo» detto esplicitamente → computo;
 *  - lavoro da bagno, modulo Bagni attivo e modello pubblicato → modello Bagni (l'unico
 *    modulo con il percorso WhatsApp completo fino al PDF);
 *  - lavoro di un altro modulo attivo con modelli pubblicati → computo, segnalando il modulo;
 *  - altrimenti → computo.
 */
import { chiedeComputo, moduloDelLavoro } from "../../../shared/moduli/moduloDelLavoro.ts";
import { MODEL_ARCHIVES, modelArchiveKey } from "../_shared/whatsappQuoteModels.ts";
import { moduloAttivo } from "../_shared/moduloAttivo.ts";

// deno-lint-ignore no-explicit-any
type Db = any;

export type Documento =
  | { tipo: "computo"; modulo_suggerito?: string; link_modulo?: string }
  | { tipo: "bagni"; modello: string };

function prefissoModulo(modulo: string, azienda: string): string {
  const spec = MODEL_ARCHIVES[modulo];
  return modulo === "tetti" || modulo === "serramenti"
    ? `eic:local-module-template:v1:${azienda}:${modulo}:`
    : `eic:full-${spec.archive}-module:v1:${azienda}:`;
}

export async function sceltaDocumento(db: Db, azienda: string, testo: string): Promise<Documento> {
  if (chiedeComputo(testo)) return { tipo: "computo" };
  const lavoro = moduloDelLavoro(testo);
  if (!lavoro || !Object.hasOwn(MODEL_ARCHIVES, lavoro.modulo)) return { tipo: "computo" };
  try {
    if (!await moduloAttivo(db, azienda, MODEL_ARCHIVES[lavoro.modulo].feature)) return { tipo: "computo" };
    if (lavoro.modulo === "bagni" && lavoro.modello) {
      const { data } = await db.from("modelli_libreria_azienda").select("chiave")
        .eq("company_id", azienda).eq("chiave", modelArchiveKey("bagni", azienda, lavoro.modello)).maybeSingle();
      if (data) return { tipo: "bagni", modello: lavoro.modello };
      return { tipo: "computo", modulo_suggerito: "bagni" };
    }
    const { data } = await db.from("modelli_libreria_azienda").select("chiave")
      .eq("company_id", azienda).like("chiave", `${prefissoModulo(lavoro.modulo, azienda)}%`).limit(1);
    if (!data?.length) return { tipo: "computo" };
    const base = (Deno.env.get("APP_URL") ?? "https://app.ediliziaincloud.com").replace(/\/$/, "");
    const area = lavoro.modulo === "termoidraulico" ? "termoidraulica" : lavoro.modulo;
    return { tipo: "computo", modulo_suggerito: lavoro.modulo, link_modulo: `${base}/azienda/marketing/preventivi?tab=moduli&area=${encodeURIComponent(area)}` };
  } catch {
    return { tipo: "computo" };
  }
}

export const NOMI_MODELLO_BAGNO: Record<string, string> = {
  completo: "Completo", "vasca-doccia": "Vasca → doccia", doccia: "Doccia", sanitari: "Sanitari", accessibilita: "Accessibilità", rinnovo: "Rinnovo",
};
