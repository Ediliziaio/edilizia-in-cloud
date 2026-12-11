import { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";

type Vista = "tabella" | "tabellone" | "incassi";
const valida = (v: string | null): v is Vista => v === "tabella" || v === "tabellone" || v === "incassi";
const leggi = (chiave: string): Vista => {
  try { const v = localStorage.getItem(chiave); if (valida(v)) return v; } catch { /* Storage non disponibile. */ }
  return "tabellone";
};

/** Preferenza di visualizzazione isolata per persona e azienda, come le colonne. */
export function useVistaUnita(richiesta: string | null) {
  const { effectiveCompany, user } = useAuth();
  const chiave = `vista-unita:${effectiveCompany?.id ?? "nessuna"}:${user?.id ?? "sessione"}`;
  const [salvata, setSalvata] = useState(() => ({ chiave, vista: leggi(chiave) }));
  const preferita = salvata.chiave === chiave ? salvata.vista : leggi(chiave);
  return {
    vista: valida(richiesta) ? richiesta : preferita,
    salva: (vista: Vista) => {
      setSalvata({ chiave, vista });
      try { localStorage.setItem(chiave, vista); } catch { /* La scelta resta valida in questa sessione. */ }
    },
  };
}
