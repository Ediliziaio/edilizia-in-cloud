import { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";

/** Le lezioni viste restano su questo dispositivo: le guide sono di tutti, non sono un corso dell'azienda. */
const chiaveViste = (utente: string) => `eic-manuale-viste:${utente}`;
const chiaveCorso = (utente: string) => `eic-manuale-corso:${utente}`;

function leggi(utente: string): string[] {
  try { return JSON.parse(localStorage.getItem(chiaveViste(utente)) ?? "[]"); } catch { return []; }
}
function scrivi(chiave: string, valore: string) {
  try { localStorage.setItem(chiave, valore); } catch { /* memoria piena o spenta */ }
}

export function useLezioniViste() {
  const utente = useAuth().user?.id ?? "";
  const [viste, imposta] = useState(() => new Set(leggi(utente)));
  const [ultimoCorso, ricorda] = useState(() => { try { return localStorage.getItem(chiaveCorso(utente)) ?? ""; } catch { return ""; } });
  function vista(id: string) {
    const nuove = new Set(viste).add(id);
    imposta(nuove);
    scrivi(chiaveViste(utente), JSON.stringify([...nuove]));
  }
  /** Il corso aperto per ultimo: è quello che si propone di riprendere. */
  function segnaCorso(id: string) {
    ricorda(id);
    scrivi(chiaveCorso(utente), id);
  }
  return { viste, vista, ultimoCorso, segnaCorso };
}
