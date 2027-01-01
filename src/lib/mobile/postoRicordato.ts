import { useEffect } from "react";

/**
 * Un pezzo che compare solo dopo una risposta del server spinge giù la pagina mentre la si sta già toccando.
 * Qui si ricorda, telefono per telefono, se l'ultima volta c'era: se sì gli si tiene il posto da subito.
 * Si salva solo un sì o un no, mai il contenuto. `presente` è `undefined` finché non si sa.
 */
export function usePostoRicordato(chiave: string, presente: boolean | undefined): boolean {
  const nome = `posto:${chiave}`;
  useEffect(() => {
    if (presente === undefined) return;
    try {
      if (presente) localStorage.setItem(nome, "1");
      else localStorage.removeItem(nome);
    } catch { /* memoria spenta: la pagina si sposta come prima */ }
  }, [nome, presente]);
  if (presente !== undefined) return presente;
  try { return localStorage.getItem(nome) === "1"; } catch { return false; }
}
