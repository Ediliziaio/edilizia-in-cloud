import { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";

/** Le lezioni viste restano su questo dispositivo: le guide sono di tutti, non sono un corso dell'azienda. */
const chiaveViste = (utente: string) => `eic-manuale-viste:${utente}`;
const chiaveCorso = (utente: string) => `eic-manuale-corso:${utente}`;

function leggi(utente: string): string[] {
  try { const ids: unknown = JSON.parse(localStorage.getItem(chiaveViste(utente)) ?? "[]"); return Array.isArray(ids) ? ids.filter(x => typeof x === "string") : []; } catch { return []; }
}
function scrivi(chiave: string, valore: string) {
  try { localStorage.setItem(chiave, valore); } catch { /* memoria piena o spenta */ }
}

export function useLezioniViste() {
  const utente = useAuth().user?.id ?? "";
  function carica() {
    let ultimoCorso = "";
    try { ultimoCorso = localStorage.getItem(chiaveCorso(utente)) ?? ""; } catch { /* memoria spenta */ }
    return { utente, viste: new Set(leggi(utente)), ultimoCorso };
  }
  const [stato, aggiorna] = useState(carica);
  const corrente = stato.utente === utente ? stato : carica();
  if (corrente !== stato) aggiorna(corrente);
  const { viste, ultimoCorso } = corrente;
  function vista(id: string) {
    if (!utente) return;
    const nuove = new Set(viste).add(id);
    aggiorna(s => ({ ...s, viste: nuove }));
    scrivi(chiaveViste(utente), JSON.stringify([...nuove]));
  }
  function segnaCorso(id: string) {
    if (!utente) return;
    aggiorna(s => ({ ...s, ultimoCorso: id }));
    scrivi(chiaveCorso(utente), id);
  }
  return { viste, vista, ultimoCorso, segnaCorso };
}
