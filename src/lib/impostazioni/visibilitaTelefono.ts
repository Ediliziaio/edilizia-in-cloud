import type { SettingsNavItem } from "./navigazioneImpostazioni";

// Sezioni NASCOSTE nell'hub mobile: configurazioni avanzate/desktop che sul
// telefono sono solo rumore (si gestiscono da desktop). Le rotte restano
// raggiungibili da desktop e via ricerca/URL diretto — qui le togliamo solo
// dalla griglia mobile.
const HIDDEN_ON_MOBILE = new Set<string>([
  "/azienda/impostazioni/branding",           // White-Label
  "/azienda/impostazioni/stati-ordine",       // Stati ordine
  "/azienda/impostazioni/cartelle-documenti", // Cartelle documenti
  "/azienda/impostazioni/categorie-costi",    // Categorie costi
  "/azienda/impostazioni/fornitori",          // Fornitori
  "/azienda/impostazioni/listino",            // Listino prodotti
  "/azienda/impostazioni/margini",            // Modelli preventivi e contratti · Prezzo e margini
  "/azienda/impostazioni/catalogo-render",    // Catalogo render
  "/azienda/impostazioni/condizioni-firma",   // Firma e condizioni
  "/azienda/impostazioni/finanziamenti",      // Finanziamenti
  "/azienda/impostazioni/integrazioni",       // Integrazioni
  "/azienda/impostazioni/lead-forms",         // Lead Facebook
  "/azienda/impostazioni/ai-memoria",         // AI Personas
  "/azienda/impostazioni/ai-automazioni",     // AI Automazioni
  // Configurazioni da fare una volta, al computer (25/09/2026).
  "/azienda/impostazioni/sedi",               // Sedi
  "/azienda/impostazioni/fatturazione",       // Fatturazione (sistema e provider)
  "/azienda/impostazioni/sopralluoghi",       // Modelli dei sopralluoghi
  // I calendari su telefono si consultano, non si configurano (25/09/2026).
  "/azienda/impostazioni/calendari-lavori",   // Calendari lavori
  "/azienda/impostazioni/rapportini-cantiere",// Rapportini e presenze (si sceglie una volta, al computer)
  "/azienda/impostazioni/modelli-fasi",       // Modelli di fasi (si preparano una volta, al computer)
  "/azienda/impostazioni/modelli-pagamento",  // Modelli di pagamento (si preparano una volta, al computer)
  "/azienda/impostazioni/commesse-generali",  // Tipi di commessa (si accendono una volta, al computer)
  "/azienda/impostazioni/calendari",          // Calendari marketing
]);

/**
 * Una voce è nascosta da telefono se lo è uno qualsiasi dei suoi indirizzi. Le voci con le schede (Listino,
 * Modelli preventivi e contratti, Firma e condizioni) aprono la prima scheda che l'utente può vedere: guardare solo quella
 * lasciava sul telefono «Modelli preventivi e contratti» a chi ha il solo permesso degli Sconti, e lo nascondeva
 * all'amministratore.
 */
export const nascostaDaTelefono = (voce: SettingsNavItem): boolean => (voce.indirizzi ?? [voce.to]).some((a) => HIDDEN_ON_MOBILE.has(a));
