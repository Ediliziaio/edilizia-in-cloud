/**
 * Un agente in parole: dove risponde, cosa può fare da solo e cosa no (25/12/2026).
 * Solo lettura della configurazione salvata: elenco, scheda e conferma di attivazione dicono così la stessa cosa.
 */
import type { TipoAgente, UnifiedAgent } from "@/types/unifiedAgent.types";

/** Strumenti in chiamata con un'azione vera dietro: gli id sono quelli di tools_config.edilizia_tools. */
export const STRUMENTI_CHIAMATA: { id: string; label: string; descrizione: string }[] = [
  { id: "get_lead_info", label: "Riconosci il cliente", descrizione: "Sa chi sta chiamando: nome, lavori e preventivi aperti" },
  { id: "stato_consegna", label: "Stato consegna", descrizione: "Risponde a \"quando arriva la merce?\" con i dati della commessa" },
  { id: "stato_preventivo", label: "Stato preventivo", descrizione: "Dice se il preventivo è stato inviato, accettato o è scaduto" },
  { id: "create_appointment", label: "Fissa appuntamenti", descrizione: "Controlla l'agenda e prenota sopralluoghi negli slot liberi" },
  { id: "get_availability", label: "Disponibilità agenda", descrizione: "Propone gli orari liberi di una giornata" },
  { id: "crea_ticket", label: "Apri segnalazioni", descrizione: "Crea un ticket di assistenza col racconto del cliente" },
  { id: "assign_to_user", label: "Richiesta di richiamo", descrizione: "Lascia un'attività all'ufficio quando serve una persona vera" },
  { id: "search_products", label: "Cerca nel listino", descrizione: "Conferma se un prodotto o materiale è in catalogo" },
  { id: "passa_a_operatore", label: "Cerca un collega libero", descrizione: "Prima di passare la chiamata controlla chi è disponibile e gli fa comparire la scheda del cliente" },
];

export const CANALE_AGENTE: Record<TipoAgente, { tipo: string; dove: string }> = {
  vocale: { tipo: "Vocale", dove: "Risponde al telefono" },
  campagna: { tipo: "Campagna", dove: "Chiama i contatti di una campagna, su tua conferma" },
  whatsapp: { tipo: "WhatsApp", dove: "Risponde sul numero WhatsApp collegato" },
  // Nessun canale legge questi due tipi: le loro istruzioni le usa solo il passo AI delle automazioni.
  chat: { tipo: "Chat", dove: "Lavora dentro le automazioni: non è collegato a una chat" },
  interno: { tipo: "Interno", dove: "Lavora dentro le automazioni: non è collegato a una chat" },
};

type Config = {
  edilizia_tools?: Record<string, { enabled?: boolean }>;
  system_tools?: Record<string, boolean>;
  trasferimento?: { numero?: string };
  lead_whatsapp?: { calendario_id?: string; showroom?: unknown[] };
  operativo?: unknown;
};

const VOCE: [string, string][] = [
  ["get_lead_info", "riconoscere il cliente"],
  ["stato_consegna", "dire a che punto è una consegna"],
  ["stato_preventivo", "dire a che punto è un preventivo"],
  ["create_appointment", "fissare appuntamenti"],
  ["crea_ticket", "aprire segnalazioni"],
  ["assign_to_user", "prendere una richiesta di richiamo"],
  ["search_products", "cercare nel listino"],
];

export function cosaPuoFare(agente: Pick<UnifiedAgent, "tipo" | "tools_config">): { puo: string[]; nonPuo: string[] } {
  const cfg = (agente.tools_config ?? {}) as Config;
  const puo: string[] = [], nonPuo: string[] = [];
  const metti = (si: boolean, voce: string) => (si ? puo : nonPuo).push(voce);
  if (agente.tipo === "vocale" || agente.tipo === "campagna") {
    for (const [id, voce] of VOCE) metti(cfg.edilizia_tools?.[id]?.enabled === true, voce);
    metti(cfg.system_tools?.transfer_number === true, "passare la chiamata a una persona");
  } else if (agente.tipo === "whatsapp" && !cfg.operativo) {
    const lead = cfg.lead_whatsapp;
    puo.push("salvare le risposte del cliente", "passare la chat a una persona");
    metti(!!lead?.calendario_id, "fissare una telefonata");
    metti(!!lead?.showroom?.length, "fissare una visita in showroom");
  }
  return { puo, nonPuo };
}

/** Cosa manca per attivarlo: le stesse regole del salvataggio dello stato (useUnifiedAgents). */
export function mancaPerAttivare(a: UnifiedAgent): string[] {
  const manca: string[] = [];
  if (!a.nome?.trim()) manca.push("Nome mancante");
  if ((a.system_prompt?.trim().length ?? 0) < 20) manca.push("Istruzioni troppo brevi: scrivi come deve comportarsi");
  if ((a.tipo === "vocale" || a.tipo === "campagna") && !a.elevenlabs_agent_id && a.tools_config?.voice_provider !== "fish_audio") manca.push("Collegamento vocale mancante");
  return manca;
}
