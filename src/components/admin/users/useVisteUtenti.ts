import { useState } from "react";
import { readSavedCompanyViews, type SavedCompanyView } from "@/lib/admin/savedCompanyViews";

const CHIAVE = "users_saved_views";
const leggi = (): SavedCompanyView[] => { try { return readSavedCompanyViews(localStorage.getItem(CHIAVE)); } catch { return []; } };

/** Viste salvate della pagina Utenti: ricerca, filtri e ordine con un nome, in questo browser. */
export function useVisteUtenti() {
  const [viste, setViste] = useState(leggi);
  const scrivi = (nuove: SavedCompanyView[]) => {
    setViste(nuove);
    try { localStorage.setItem(CHIAVE, JSON.stringify(nuove)); } catch { /* memoria del browser non disponibile: vale fino alla ricarica */ }
  };
  return {
    viste,
    // Si rilegge prima di scrivere: una vista salvata da un'altra scheda non va persa.
    salva: (name: string, params: URLSearchParams) => scrivi([...leggi().filter((v) => v.name !== name), { name, params: params.toString() }]),
    elimina: (name: string) => scrivi(leggi().filter((v) => v.name !== name)),
  };
}
