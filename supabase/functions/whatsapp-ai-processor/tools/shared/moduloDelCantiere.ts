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

/** Nessun modello risolto usa le impostazioni standard. Un errore di lettura non le sostituisce. */
export async function leggiModuloWhatsapp(
  ctx: ToolCtx, orderId: string, regole: {soloOre: boolean; responsabile?: boolean},
  dati: {ore_straordinario?: number; materiali_usati?: Array<{quantita?:number; unita_misura?:string}>} = {},
) {
  const { data, error } = await ctx.supabase.rpc("modulo_rapportino_servizio", {
    p_order_id: orderId, p_company_id: ctx.company_id,
  });
  if (error || (data != null && (typeof data !== "object" || Array.isArray(data)))) {
    throw new Error("Modulo non disponibile");
  }
  const schema = leggiSchema(data);
  const campi = campiPerContesto(schema, {
    ruolo: regole.responsabile ? "capo" : "operaio", momento: "giornaliero",
    subappaltatore: false, soloOre: regole.soloOre,
  });
  const righe = dati.materiali_usati ?? [];
  const config = schema.materiali;
  const problemi = () => {
    if (dati.ore_straordinario && !schema.blocchi.straordinario)
      return "Questo modulo non prevede straordinari. Verifica le ore con il responsabile.";
    if (!righe.length) return null;
    if (!schema.blocchi.materiali) return "In questo modulo i materiali sono disattivati. Verifica con il responsabile.";
    if (config && !config.sorgenti.includes("libero"))
      return "Qui i materiali vanno scelti dal computo o dal magazzino. Apri Campo per selezionarli.";
    if (config?.quantita_obbligatoria && righe.some(r => !(Number(r.quantita) > 0)))
      return "Qual è la quantità utilizzata per ciascun materiale?";
    if (config?.unita.length && righe.some(r => r.unita_misura && !config.unita.some(u => u.toLowerCase() === r.unita_misura?.trim().toLowerCase())))
      return "Quale unità usi tra quelle previste dal modulo? " + config.unita.join(", ");
    if (campiDelLivello(campi, "riga_materiale").some(c => c.obbligatorio))
      return "Apri Campo per completare i campi obbligatori dei materiali.";
    return null;
  };
  return { campi: campiDelLivello(campi, "rapportino"), problema: problemi() };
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
