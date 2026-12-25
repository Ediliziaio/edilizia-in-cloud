import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { leggiFiltri, type FiltriDirectory, type OrdineUtenti } from "@/lib/admin/userDirectory";

type Modifica = Partial<Pick<FiltriDirectory, "vista" | "azienda" | "ruolo" | "gruppo">> & { q?: string };

/**
 * Lo stato della directory sta nell'indirizzo: ricarica, indietro/avanti e link
 * diretto ritrovano tutto. La forma funzionale di setSearchParams non accoda, quindi
 * ogni modifica parte da `ultimi`: due cambi ravvicinati si sommano.
 */
export function useDirectoryUrl() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const filtri = leggiFiltri(params);

  const ultimi = useRef(params);
  const chiusura = useRef(false);
  useLayoutEffect(() => {
    ultimi.current = params;
    chiusura.current = false;
  }, [params, location.key]);

  const [bozza, setStatoBozza] = useState(filtri.q);
  // Il ref segue il campo subito, così un clic immediato legge il testo appena scritto.
  const bozzaRef = useRef(filtri.q);
  const setBozza = useCallback((testo: string) => {
    bozzaRef.current = testo;
    setStatoBozza(testo);
  }, []);
  const qScritta = useRef(filtri.q);

  const scrivi = useCallback((cambia: (p: URLSearchParams) => void, opzioni: { replace?: boolean; state?: unknown } = {}) => {
    const next = new URLSearchParams(ultimi.current);
    cambia(next);
    if (next.toString() === ultimi.current.toString()) return;
    ultimi.current = next;
    qScritta.current = leggiFiltri(next).q;
    setParams(next, opzioni);
  }, [setParams]);

  const scriviRicerca = useCallback(() => {
    const q = bozzaRef.current.trim();
    if (q === leggiFiltri(ultimi.current).q) return;
    scrivi((p) => {
      if (q) p.set("q", q); else p.delete("q");
      p.delete("pagina");
    }, { replace: true, state: location.state });
  }, [scrivi, location.state]);

  // Un q cambiato da fuori (indietro, avanti, link) aggiorna il campo.
  useEffect(() => {
    if (filtri.q === qScritta.current) return;
    qScritta.current = filtri.q;
    setBozza(filtri.q);
  }, [filtri.q, setBozza]);

  const inAttesa = bozza.trim() !== filtri.q;
  useEffect(() => {
    if (!inAttesa) return;
    const timer = setTimeout(scriviRicerca, 350);
    return () => clearTimeout(timer);
  }, [bozza, inAttesa, scriviRicerca]);

  /** Cambio di filtro o vista: si riparte da pagina 1 senza perdere il testo appena scritto. */
  const cambiaFiltri = (modifica: Modifica) => {
    if (modifica.q !== undefined) setBozza(modifica.q);
    const q = bozzaRef.current.trim();
    scrivi((p) => {
      const valori = { ...modifica, q };
      for (const [chiave, valore] of Object.entries(valori)) {
        if (!valore || valore === "tutti") p.delete(chiave); else p.set(chiave, valore);
      }
      if (modifica.azienda) p.delete("gruppo");
      if (modifica.gruppo) p.delete("azienda");
      p.delete("pagina");
    });
  };

  const azzera = () => cambiaFiltri({ q: "", vista: "tutti", azienda: "", ruolo: "", gruppo: "" });

  /** Cosa si sta guardando: filtri e ordine, senza la pagina né la scheda aperta. */
  const scelte = new URLSearchParams(params);
  scelte.delete("pagina");
  scelte.delete("utente");

  const apriVista = (vista: URLSearchParams) => {
    setBozza(leggiFiltri(vista).q);
    scrivi((p) => {
      for (const chiave of [...p.keys()]) p.delete(chiave);
      vista.forEach((valore, chiave) => p.set(chiave, valore));
    });
  };

  const vaiAPagina = (pagina: number) => scrivi((p) => {
    if (pagina > 1) p.set("pagina", String(pagina)); else p.delete("pagina");
  });

  /** Primo clic: verso naturale della colonna. Secondo clic: si gira. Si riparte da pagina 1. */
  const ordina = (campo: OrdineUtenti) => scrivi((p) => {
    const ora = leggiFiltri(p);
    const naturale = campo === "accesso" ? "desc" : "asc";
    const verso = ora.ordine === campo ? (ora.verso === "asc" ? "desc" : "asc") : naturale;
    if (campo === "accesso") p.delete("ordine"); else p.set("ordine", campo);
    if (verso === naturale) p.delete("verso"); else p.set("verso", verso);
    p.delete("pagina");
  });

  const apriScheda = (id: string) => {
    if (ultimi.current.get("utente") === id) return;
    scriviRicerca();
    scrivi((p) => p.set("utente", id), { state: { schedaUtente: true } });
  };

  const chiudiScheda = () => {
    if (chiusura.current) return;
    chiusura.current = true;
    // Aperta da qui: si torna indietro. Da link diretto: si toglie solo il parametro.
    if ((location.state as { schedaUtente?: boolean } | null)?.schedaUtente) navigate(-1);
    else scrivi((p) => p.delete("utente"), { replace: true });
  };

  return { filtri, scelte, apriVista, bozza, setBozza, inAttesa, cambiaFiltri, azzera, vaiAPagina, ordina, apriScheda, chiudiScheda };
}
