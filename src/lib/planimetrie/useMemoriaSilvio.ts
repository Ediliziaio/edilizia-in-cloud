import { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { correzionePertinente, correzioniRecenti, eSpecialista, specialistiPerRichiesta,
  type Correzione, type Specialista } from "../../../shared/planimetrie/coordinamentoSilvio.ts";

function leggi(chiave: string) {
  try { return chiave ? localStorage.getItem(chiave) : null; } catch { return null; }
}

export function useMemoriaSilvio(azienda?: string | null, pianta?: string) {
  const { user } = useAuth();
  const chiave = azienda && user?.id && pianta ? JSON.stringify(["silvio-verifica",azienda,user.id,pianta]) : "";
  const chiaveCorrezioni = chiave && chiave + ":correzione";
  const [temporaneo,setTemporaneo] = useState<{chiave:string; agente?:Specialista} | null>(null);
  const letta = temporaneo?.chiave === chiave ? temporaneo.agente : leggi(chiave);
  const richiamo = eSpecialista(letta) ? letta : undefined;
  function modificaRichiamo(agente?: Specialista) {
    if (!chiave) return;
    setTemporaneo({chiave,agente});
    try {
      if (agente) localStorage.setItem(chiave,agente);
      else localStorage.removeItem(chiave);
    } catch { /* La preferenza vale nella sessione. */ }
  }
  function registraCorrezione(correzione?: Correzione) {
    if (!chiaveCorrezioni || !correzione) return;
    const recenti = correzioniRecenti(leggi(chiaveCorrezioni));
    try { localStorage.setItem(chiaveCorrezioni,JSON.stringify([...new Set([correzione,...recenti])])); }
    catch { /* La verifica corrente funziona anche senza archivio locale. */ }
  }
  function precedentePer(testo: string) {
    return correzionePertinente(correzioniRecenti(leggi(chiaveCorrezioni)),specialistiPerRichiesta(testo,richiamo));
  }
  return {disponibile:!!chiave,richiamo,modificaRichiamo,registraCorrezione,precedentePer};
}
