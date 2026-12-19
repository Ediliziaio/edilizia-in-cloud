import {buildFishSimulation,FISH_SCENARIOS,fishScenarioRequirements} from "../../supabase/functions/_shared/fishSimulation";
import {enabledFishTools} from "../../supabase/functions/_shared/fishAgentConfig";
import type {UnifiedAgent} from "@/types/unifiedAgent.types";

export const settori = {
  "Fotovoltaico":"Consumi annui indicativi, tipo di copertura, disponibilità del tetto e interesse per l’accumulo",
  "Serramenti":"Numero di aperture, materiale desiderato, misure indicative e tipo di sostituzione",
  "Ristrutturazioni":"Superficie indicativa, ambienti interessati, lavori desiderati e periodo previsto",
  "Rifacimento tetti":"Superficie, copertura, infiltrazioni e accessibilità del fabbricato",
  "Divani e arredamento":"Misure disponibili, composizione, tessuto e preferenza per una visita solo se esiste un punto vendita",
  "Impiantistica":"Tipo di impianto, stato attuale, potenza nota e intervento desiderato",
  "Assistenza":"Tipo di problema, urgenza, commessa di riferimento e fascia per essere ricontattati"
};

export function istruzioniSettore(settore:keyof typeof settori,obiettivo:string) {
  return [
    "Qualificazione · "+settore, obiettivo.trim(),
    "Chiedi un dato alla volta, solo se non è già noto. "+settori[settore]+".",
    "Verifica il comune e la zona coperta. Non promettere disponibilità, preventivi o interventi senza conferma dal gestionale.",
    "Se trovi più clienti o opportunità compatibili, chiedi una verifica al team senza crearne altri. Rispetta il rifiuto di ulteriori contatti.",
    "Prima di registrare una richiesta riepiloga e chiedi conferma. Se lo strumento manca o fallisce, spiega che serve una verifica dell’ufficio."
  ].filter(Boolean).join("\n");
}

const nomi:Record<string,string>={
  aggiorna_opportunita:"Aggiornamento opportunità", richiesta_richiamo:"Richiesta di richiamo",info_cliente:"Riconoscimento cliente",
  stato_consegna:"Stato commessa",disponibilita:"Disponibilità agenda",fissa_appuntamento:"Prenotazione",
  passa_a_operatore:"Passaggio a operatore",crea_ticket:"Apertura ticket",non_richiamare:"Blocco richiami",
  memoria_pratica:"Storico cliente",aggiorna_ticket:"Aggiornamento ticket"
};

export function verificaScenari(agent:Pick<UnifiedAgent,"tools_config">) {
  const strumenti=enabledFishTools(agent);
  const cfg=agent.tools_config as {fish?:{calendar_id?:string;routing?:string};trasferimento?:{numero?:string}}|null;
  const numero=cfg?.trasferimento?.numero?.trim();
  const binding={
    fish_agent_id:"demo-local",tool_ids:Object.fromEntries(strumenti.map(s=>[s,"demo-"+s])),
    transfer_destinations:numero?[{label:"Operatore",phone_number:"+390000000002"}]:[]
  };
  return FISH_SCENARIOS.map(({id,label})=>{
    const richiesti=fishScenarioRequirements(id);
    const mancanti=richiesti.filter(s=>!strumenti.includes(s)).map(s=>nomi[s]||s.replaceAll("_"," "));
    if(richiesti.some(s=>["disponibilita","fissa_appuntamento"].includes(s)) && !cfg?.fish?.calendar_id) mancanti.push("Calendario");
    if(id==="handoff" && !numero) mancanti.push("Destinazione per il trasferimento diretto");
    if(!mancanti.length) {
      try {
        const {simulation}=buildFishSimulation(agent,binding,id);
        const mock=simulation.tool_mocks;
        if(mock.strategy!=="all" || mock.real_tools.length || mock.fallback!=="error") mancanti.push("Isolamento della prova");
      } catch { mancanti.push("Controlla la configurazione del flusso"); }
    }
    return {id,label,mancanti};
  });
}
