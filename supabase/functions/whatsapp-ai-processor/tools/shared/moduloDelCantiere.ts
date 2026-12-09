// I campi che l'azienda vuole sul rapportino di una commessa, letti dal bot.
//
// Il bot gira col service role e spesso per un operaio che non ha un account auth:
// `modulo_rapportino_per_ordine` passa da `auth.uid()` e qui solleverebbe 42501.
// Si usa `modulo_rapportino_servizio`, che risolve la stessa catena (scelto sulla
// commessa -> assegnazione -> predefinito dell'azienda) e controlla solo che la
// commessa sia di quell'azienda.

import type { ToolCtx } from "./types.ts";
import {
  campiDelLivello,
  campiPerContesto,
  leggiSchema,
  type CampoModulo,
} from "../../../_shared/moduliCantiere.ts";

/** I campi che questa persona deve compilare sul rapportino di questa commessa. Vuoto se l'azienda non chiede niente. */
export async function campiDelRapportino(
  ctx: ToolCtx,
  orderId: string,
  opzioni: { soloOre?: boolean; subappaltatore?: boolean; fineLavori?: boolean } = {},
): Promise<CampoModulo[]> {
  const { data, error } = await ctx.supabase.rpc("modulo_rapportino_servizio", {
    p_order_id: orderId,
    p_company_id: ctx.company_id,
  });
  if (error || data == null) return [];
  const schema = leggiSchema(data);
  const campi = campiPerContesto(schema, {
    ruolo: "operaio",
    momento: opzioni.fineLavori ? "fine_lavori" : "giornaliero",
    subappaltatore: opzioni.subappaltatore ?? false,
    soloOre: opzioni.soloOre ?? false,
  });
  // I campi di riga di materiale non si chiedono a voce: stanno dentro la riga e
  // li completa l'ufficio. Da WhatsApp non si scelgono nemmeno le fasi.
  return campiDelLivello(campi, "rapportino");
}

/** Come si chiede un campo a voce: etichetta, cosa rispondere, e la chiave da ripassare. */
export function campoDaChiedere(c: CampoModulo): {
  chiave: string;
  domanda: string;
  tipo: string;
  obbligatorio: boolean;
  opzioni?: string[];
} {
  const unita = c.unita ? ` (in ${c.unita})` : "";
  return {
    chiave: c.chiave,
    domanda: `${c.etichetta}${unita}${c.aiuto ? ` - ${c.aiuto}` : ""}`,
    tipo: c.tipo,
    obbligatorio: c.obbligatorio,
    ...(c.opzioni?.length ? { opzioni: c.opzioni } : {}),
  };
}

const SI = ["si", "sì", "s", "yes", "y", "true", "vero", "ok", "1"];
const NO = ["no", "n", "false", "falso", "0"];

/**
 * Le risposte dette a voce, nella forma che `componiValori` si aspetta.
 *
 * Quello che non si capisce si lascia fuori invece di indovinarlo: un valore
 * sbagliato nel rapportino e' peggio di un campo vuoto, che l'ufficio vede e
 * completa. Una tendina accetta solo una delle sue voci.
 */
export function valoriDaRisposte(
  campi: CampoModulo[],
  risposte: Array<{ chiave?: string; valore?: unknown }> | undefined,
): Record<string, unknown> {
  const perChiave = new Map(campi.map(c => [c.chiave, c]));
  const out: Record<string, unknown> = {};
  for (const r of risposte ?? []) {
    const c = r?.chiave ? perChiave.get(r.chiave) : undefined;
    if (!c || r.valore === null || r.valore === undefined) continue;
    const testo = typeof r.valore === "string" ? r.valore.trim() : String(r.valore).trim();
    if (!testo) continue;
    if (c.tipo === "boolean") {
      if (typeof r.valore === "boolean") out[c.chiave] = r.valore;
      else if (SI.includes(testo.toLowerCase())) out[c.chiave] = true;
      else if (NO.includes(testo.toLowerCase())) out[c.chiave] = false;
      continue;
    }
    if (c.tipo === "select") {
      const scelta = c.opzioni?.find(o => o.toLowerCase() === testo.toLowerCase());
      if (scelta) out[c.chiave] = scelta;
      continue;
    }
    if (c.tipo === "multiselect") {
      const scelte = testo.split(/[,;]/).map(t => t.trim()).filter(Boolean)
        .map(t => c.opzioni?.find(o => o.toLowerCase() === t.toLowerCase()))
        .filter((o): o is string => !!o);
      if (scelte.length) out[c.chiave] = scelte;
      continue;
    }
    out[c.chiave] = testo;
  }
  return out;
}
