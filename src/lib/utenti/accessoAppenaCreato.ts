import { useSyncExternalStore } from "react";

/**
 * Le credenziali dell'utente appena creato, finché chi le ha create non chiude la finestra.
 *
 * Un utente nuovo cambia gli accessi dell'azienda, e `CommercialAccessBoundary` ricrea la pagina: è voluto. La
 * password però si vede una volta sola, e se sta nello stato della finestra se ne va con lei. Qui sopravvive alla
 * ricreazione. Resta solo in memoria: mai nel browser salvato, e la vede solo la stessa persona nella stessa azienda.
 */
export interface AccessoAppenaCreato<Ruolo extends string = string> {
  chiave: string;
  nome: string;
  cognome: string;
  email: string;
  ruolo: Ruolo;
  password: string;
}

let corrente: AccessoAppenaCreato | null = null;
const ascoltatori = new Set<() => void>();
const avvisa = () => ascoltatori.forEach((ascoltatore) => ascoltatore());

export function ricordaAccesso(accesso: AccessoAppenaCreato) {
  corrente = accesso;
  avvisa();
}

export function dimenticaAccesso() {
  if (!corrente) return;
  corrente = null;
  avvisa();
}

const ascolta = (ascoltatore: () => void) => {
  ascoltatori.add(ascoltatore);
  return () => { ascoltatori.delete(ascoltatore); };
};

export function useAccessoAppenaCreato(chiave: string): AccessoAppenaCreato | null {
  const accesso = useSyncExternalStore(ascolta, () => corrente, (): null => null);
  return accesso?.chiave === chiave ? accesso : null;
}
