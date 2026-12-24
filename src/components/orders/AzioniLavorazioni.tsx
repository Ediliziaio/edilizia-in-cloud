import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

const FooterLavorazioni = createContext<HTMLDivElement | null>(null);
const TestataLavorazioni = createContext<HTMLDivElement | null>(null);

/** Dove «Organizza il lavoro» mette i pulsanti della sezione aperta: in fondo quello che salva, in testata gli altri. */
export function FooterLavorazioniProvider({ value, testata = null, children }: { value: HTMLDivElement | null; testata?: HTMLDivElement | null; children: ReactNode }) {
  return <TestataLavorazioni.Provider value={testata}><FooterLavorazioni.Provider value={value}>{children}</FooterLavorazioni.Provider></TestataLavorazioni.Provider>;
}

export function AzioniLavorazioni({ children }: { children: ReactNode }) {
  const footer = useContext(FooterLavorazioni);
  return footer ? createPortal(children, footer) : children;
}

export function AzioniTestata({ children }: { children: ReactNode }) {
  const testata = useContext(TestataLavorazioni);
  return testata ? createPortal(children, testata) : children;
}
