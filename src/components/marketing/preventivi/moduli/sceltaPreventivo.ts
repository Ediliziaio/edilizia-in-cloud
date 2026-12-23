// Aiuti del pop-up «Che preventivo vuoi creare?»: gruppi delle aree e ultime scelte.
export const GRUPPI_AREE = [
  { id: "involucro", label: "Involucro", aree: ["serramenti", "tetti", "facciate", "risanamento"] },
  { id: "interni", label: "Interni", aree: ["ristrutturazioni", "bagni", "pareti-soffitti", "pavimenti", "falegnameria", "interni-legno"] },
  { id: "impianti", label: "Impianti", aree: ["fotovoltaico", "climatizzazione", "termoidraulica", "elettrico", "antincendio", "ascensori", "impianti-fabbrica", "spurghi"] },
  { id: "esterni", label: "Esterni", aree: ["pergole", "giardini", "piscine", "sport", "strade", "florovivaismo", "verde-ciclico", "segnaletica", "urbano", "memoriali"] },
  { id: "strutture", label: "Strutture", aree: ["costruzioni", "industria", "legno", "metallo", "strutture", "scavi", "terra", "rurale", "officina"] },
  { id: "servizi", label: "Servizi", aree: ["condomini", "ponteggi", "noli", "trasporti", "subappalti", "pulizie", "igiene", "recupero", "bonifiche", "stabili", "urgenze", "studi", "tecnici"] },
] as const;

/** `intervento` vuoto = preventivo generale dell'area. */
export interface SceltaRecente { area: string; intervento: string }
const MASSIMO = 4;
const chiave = (azienda: string, utente: string) => `eic:preventivi-recenti:${azienda}:${utente}`;

// Comodità di questo dispositivo: se la memoria del browser è chiusa, il pop-up funziona senza.
export function leggiRecenti(azienda: string, utente: string): SceltaRecente[] {
  try {
    const dati: unknown = JSON.parse(localStorage.getItem(chiave(azienda, utente)) ?? "[]");
    return Array.isArray(dati)
      ? dati.filter((d): d is SceltaRecente => typeof d?.area === "string" && typeof d?.intervento === "string").slice(0, MASSIMO)
      : [];
  } catch { return []; }
}
export function ricordaScelta(azienda: string, utente: string, scelta: SceltaRecente) {
  try {
    const altre = leggiRecenti(azienda, utente).filter(r => r.area !== scelta.area || r.intervento !== scelta.intervento);
    localStorage.setItem(chiave(azienda, utente), JSON.stringify([scelta, ...altre].slice(0, MASSIMO)));
  } catch { /* memoria del browser non disponibile */ }
}
