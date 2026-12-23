import { useCallback, useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { impostaGuardiaIndietro } from "@/lib/guardiaIndietro";
import { useBeforeUnload } from "./useBeforeUnload";

const bozzeAttive = new Set<symbol>();
/** Per la ricerca e i controlli che navigano senza usare un link. */
export function confermaNavigazioneImpostazioni() {
  return bozzeAttive.size === 0 || window.confirm("Ci sono modifiche non salvate. Uscire senza salvarle?");
}

/** Protegge ricaricamento e link interni; per cambi di scheda programmati usare confermaUscita. */
export function useSettingsDraftGuard(dirty: boolean) {
  useBeforeUnload(dirty);
  useEffect(() => {
    if (!dirty) return;
    const id = Symbol("settings-draft");
    bozzeAttive.add(id);
    return () => { bozzeAttive.delete(id); };
  }, [dirty]);
  const confermaUscita = useCallback(
    () => !dirty || window.confirm("Ci sono modifiche non salvate. Uscire senza salvarle?"),
    [dirty],
  );
  useEffect(() => {
    if (!dirty) return;
    const onClick = (event: MouseEvent) => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!target || target.target === "_blank" || target.hasAttribute("download")) return;
      const next = new URL(target.href, window.location.href);
      if (next.origin !== window.location.origin || (next.pathname === window.location.pathname && next.search === window.location.search)) return;
      if (!confermaUscita()) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [dirty, confermaUscita]);
  return confermaUscita;
}

const posizione = (stato: unknown) => {
  const idx = (stato as { idx?: unknown } | null)?.idx;
  return typeof idx === "number" ? idx : null;
};

/**
 * Tasto indietro (del browser, del telefono o dell'intestazione) con una bozza aperta: chiede prima di uscire.
 * Da usare una volta sola, nella pagina che contiene le bozze protette da useSettingsDraftGuard.
 */
export function useConfermaIndietro() {
  const { key, pathname, search } = useLocation();
  const qui = useRef({ indirizzo: "", indice: null as number | null });
  useEffect(() => {
    qui.current = { indirizzo: pathname + search, indice: posizione(window.history.state) };
  }, [key, pathname, search]);
  useEffect(() => {
    let confermato = false;
    /** Diverso da null mentre si torna alla pagina di partenza dopo un «Annulla». */
    let ritorno: number | null = null;
    // Si riprova finché si è davvero lì: con due «indietro» insieme il browser può scartare il primo ritorno.
    const riporta = (tentativi: number) => {
      const adesso = posizione(window.history.state);
      const { indice } = qui.current;
      if (indice === null || adesso === null || adesso === indice || tentativi === 0) {
        ritorno = null;
        return;
      }
      window.history.go(indice - adesso);
      ritorno = window.setTimeout(() => riporta(tentativi - 1), 300);
    };
    const indietro = (event: PopStateEvent) => {
      if (confermato) return;
      if (ritorno !== null) {
        // Il router non si è mai mosso: questi spostamenti non lo riguardano.
        event.stopImmediatePropagation();
        if (posizione(event.state) === qui.current.indice) {
          window.clearTimeout(ritorno);
          ritorno = null;
        }
        return;
      }
      if (bozzeAttive.size === 0 || window.location.pathname + window.location.search === qui.current.indirizzo) return;
      // Prima si ferma l'evento, poi si chiede: altrimenti il router smonta la bozza mentre la domanda è aperta.
      event.stopImmediatePropagation();
      if (confermaNavigazioneImpostazioni()) {
        confermato = true;
        window.dispatchEvent(new PopStateEvent("popstate", { state: event.state }));
        confermato = false;
      } else riporta(5);
    };
    const togli = impostaGuardiaIndietro(indietro);
    return () => {
      togli();
      if (ritorno !== null) window.clearTimeout(ritorno);
    };
  }, []);
}
