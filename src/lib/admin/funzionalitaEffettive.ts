/**
 * Chi ha davvero una funzionalità: stessa precedenza di resolve_company_feature.
 *   1. eccezione dell'azienda non scaduta
 *   2. impostazione del piano (plan_feature_defaults)
 *   3. piano elencato in plans_included
 *   4. «attiva di base»
 * Serve al catalogo admin, che deve contare tutte le aziende in un colpo solo:
 * chiamare la RPC sarebbe una chiamata per azienda. Se cambia la funzione SQL
 * va cambiata anche qui.
 */
export type LivelloAccesso = "enabled" | "preview" | "disabled";
export type FonteAccesso = "eccezione" | "piano" | "base";

interface RegolaAccesso { access_level: string | null; is_enabled: boolean | null }

export interface AccessoEffettivo { livello: LivelloAccesso; fonte: FonteAccesso }

export function livelloDi(regola: RegolaAccesso): LivelloAccesso {
  if (regola.access_level === "enabled" || regola.access_level === "preview" || regola.access_level === "disabled") {
    return regola.access_level;
  }
  return regola.is_enabled ? "enabled" : "disabled";
}

/** Un'eccezione scaduta non vale più: il database la ignora (expires_at <= now()). */
export function eccezioneScaduta(o: { expires_at: string | null }, adesso = Date.now()): boolean {
  return o.expires_at != null && new Date(o.expires_at).getTime() <= adesso;
}

export function accessoEffettivo({ flag, eccezione, regolaPiano, pianoSlug, adesso }: {
  flag: { default_value: boolean | null; plans_included: string[] | null };
  eccezione?: (RegolaAccesso & { expires_at: string | null }) | null;
  regolaPiano?: RegolaAccesso | null;
  pianoSlug?: string | null;
  adesso?: number;
}): AccessoEffettivo {
  if (eccezione && !eccezioneScaduta(eccezione, adesso)) return { livello: livelloDi(eccezione), fonte: "eccezione" };
  if (regolaPiano) return { livello: livelloDi(regolaPiano), fonte: "piano" };
  if (pianoSlug && flag.plans_included?.includes(pianoSlug)) return { livello: "enabled", fonte: "piano" };
  return { livello: flag.default_value ? "enabled" : "disabled", fonte: "base" };
}

/** Nomi delle categorie del catalogo. Più chiavi possono avere lo stesso nome: si raggruppano. */
export const CATEGORIE_FUNZIONALITA: Record<string, string> = {
  core: "Funzioni principali",
  addon: "Componenti aggiuntivi",
  modulo_vendita: "Moduli di vendita",
  verticale: "Settori",
  marketing: "Marketing",
  finanza: "Amministrazione",
  operativo: "Operatività",
  operativa: "Operatività",
  orders: "Commesse",
  analytics: "Analisi",
  productivity: "Produttività",
  documents: "Documenti",
  beta: "In sperimentazione",
  enterprise: "Enterprise",
};

export const nomeCategoria = (categoria: string) => CATEGORIE_FUNZIONALITA[categoria] ?? categoria;
