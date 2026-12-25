/**
 * La password è giusta ma manca ancora il codice (app dei codici o email): finché è così non si entra.
 *
 * Con la password Supabase apre subito la sessione, e le pagine d'accesso mandavano dentro appena arrivava il ruolo,
 * portandosi via la richiesta del codice (25/12/2026). Qui si ricorda che la verifica è aperta:
 *  - chi accede chiama `apriVerifica()` PRIMA della password e `chiudiVerifica()` quando il codice è giusto o non serve;
 *  - le pagine d'accesso, ProtectedRoute e RoleBasedRedirect aspettano (`useVerificaInSospeso`);
 *  - ricaricando la pagina a metà si torna fuori (`verificaSuEvento`, da AuthContext).
 * Il ricordo sta accanto alla sessione, che vale su tutti i sottodomini: altrimenti a metà accesso basterebbe aprirne un altro.
 * È legato a quella sessione: chi poi entra con Google ne apre un'altra e non resta bloccato.
 *
 * È una barriera dell'app, non del server: le regole del database non sanno se il codice è stato chiesto.
 */
import { useSyncExternalStore } from "react";
import type { AuthChangeEvent } from "@supabase/supabase-js";
import { appuntoCondiviso } from "@/integrations/supabase/authStorage";
import { idAccessoDalToken } from "./accessoRevocato";

const CHIAVE = "eic_verifica_in_sospeso";
/** Oltre il tempo massimo di un accesso (25 s): dopo, un tentativo rimasto a metà non blocca nessuno. */
const TENTATIVO_MS = 60_000;

interface Verifica { sessione: string | null; da: number }

const ascoltatori = new Set<() => void>();

function leggi(): Verifica | null {
  const testo = appuntoCondiviso.leggi(CHIAVE);
  if (!testo) return null;
  try {
    const v = JSON.parse(testo) as Verifica;
    return v.sessione || Date.now() - v.da < TENTATIVO_MS ? v : null;
  } catch { return null; }
}

function scrivi(v: Verifica | null): void {
  if (v) appuntoCondiviso.scrivi(CHIAVE, JSON.stringify(v)); else appuntoCondiviso.togli(CHIAVE);
  ascoltatori.forEach((avvisa) => avvisa());
}

export function apriVerifica(): void { scrivi({ sessione: null, da: Date.now() }); }
export function chiudiVerifica(): void { if (appuntoCondiviso.leggi(CHIAVE)) scrivi(null); }
export function verificaInSospeso(): boolean { return leggi() !== null; }

/** Da AuthContext, a ogni evento. `true`: la sessione ritrovata non ha mai avuto il codice, va chiusa. */
export function verificaSuEvento(evento: AuthChangeEvent, token: string | undefined): boolean {
  const v = leggi();
  if (!v) { chiudiVerifica(); return false; }
  const sessione = idAccessoDalToken(token ?? null);
  if (evento === "SIGNED_IN" && !v.sessione && sessione) scrivi({ ...v, sessione });
  else if (evento === "SIGNED_IN" && v.sessione && sessione && sessione !== v.sessione) chiudiVerifica();
  else if (evento === "SIGNED_OUT" && v.sessione) chiudiVerifica();
  else if (evento === "INITIAL_SESSION" && token) {
    chiudiVerifica();
    return !!v.sessione && v.sessione === sessione;
  }
  return false;
}

function ascolta(avvisa: () => void): () => void {
  const altraScheda = (e: StorageEvent) => { if (e.key === CHIAVE || e.key === null) avvisa(); };
  ascoltatori.add(avvisa);
  window.addEventListener("storage", altraScheda);
  // Il cookie non avvisa le altre schede: si riguarda quando ci si torna.
  window.addEventListener("focus", avvisa);
  return () => { ascoltatori.delete(avvisa); window.removeEventListener("storage", altraScheda); window.removeEventListener("focus", avvisa); };
}

export function useVerificaInSospeso(): boolean {
  return useSyncExternalStore(ascolta, verificaInSospeso, () => false);
}
