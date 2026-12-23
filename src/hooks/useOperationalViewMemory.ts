import { useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";

/**
 * Remember this user's list choices across sessions in this company; explicit URLs win.
 *
 * `nonRipristinare` (26/11/2026): valori che si ricordano ma non si rimettono. Il cestino è il
 * caso: chi apre i documenti eliminati ci resta dentro, e da quel momento l'elenco si riapre
 * sempre lì — anche dopo un'uscita e un rientro, perché la memoria è della scheda del browser.
 * Impresa Vulcano ha segnalato «le fatture non ancora inviate a SDI non ci sono più» ed erano
 * tutte al loro posto: l'elenco si era riaperto sul Cestino.
 */
export function useOperationalViewMemory(
  namespace: string,
  fields: string[],
  options: {
    restoreView?: boolean;
    nonRipristinare?: Record<string, readonly string[]>;
    /**
     * Parametri che la pagina scrive insieme ai filtri ma che non si ricordano mai, qualunque
     * valore abbiano (01/12/2026): il «dove sono entrato adesso», non una scelta. Nello
     * Scadenzario è «Arretrato» col periodo da cui si è partiti: ricordarlo riaprirebbe
     * l'elenco dentro una deviazione, con i dati di una sessione di ieri. Diverso da
     * `nonRipristinare`, che guarda il valore.
     *
     * Non si salvano, ma contano ancora per decidere se l'indirizzo è già «suo»: chi arriva
     * da un grafico del cruscotto con «?mese=2026-11» deve vedere quel mese e nient'altro,
     * non il mese più i filtri che aveva in sessione — se no il numero del grafico e quello
     * dell'elenco non tornano.
     */
    nonRicordare?: readonly string[];
    /**
     * Filtri che restano anche chiudendo il browser (23/12/2026), oltre alle scelte di vista
     * che restano sempre. Senza, vivono solo nella scheda aperta. Non ci vanno ricerche e
     * date: riaprire l'elenco un mese dopo sul periodo di ieri lo farebbe sembrare vuoto.
     */
    ricordaSempre?: readonly string[];
  } = {},
) {
  const { user, effectiveCompany, viewAsUserId } = useAuth();
  const [params, setParams] = useSearchParams();
  const restored = useRef<string | null>(null);
  const key =
    user?.id && effectiveCompany?.id && !viewAsUserId
      ? `operational-view:${user.id}:${effectiveCompany.id}:${namespace}`
      : null;
  const restoreView = options.restoreView !== false;
  const fieldNames = fields.join("|");
  const vietati = JSON.stringify(options.nonRipristinare ?? {});
  const maiRicordati = (options.nonRicordare ?? []).join("|");
  const sempre = (options.ricordaSempre ?? []).join("|");
  useEffect(() => {
    if (!key) { restored.current = null; return; }
    const mai = new Set(maiRicordati ? maiRicordati.split("|") : []);
    const names = fieldNames.split("|");
    try {
      if (restored.current !== key) {
        restored.current = key;
        let saved = sessionStorage.getItem(key);
        if (saved === null) saved = localStorage.getItem(key);
        if (saved && !names.some((name) => params.has(name))) {
          const stored = new URLSearchParams(saved);
          const fuoriRipristino = JSON.parse(vietati) as Record<string, string[]>;
          for (const [nome, valori] of Object.entries(fuoriRipristino)) {
            const valore = stored.get(nome);
            if (valore !== null && valori.includes(valore)) stored.delete(nome);
          }
          if (names.some((name) => stored.has(name))) {
            setParams(
              (before) => {
                const next = new URLSearchParams(before);
                for (const name of names) {
                  if (mai.has(name)) continue;
                  if (!restoreView && (name === "vista" || name === "raggruppa" || name.endsWith("_vista"))) continue;
                  const value = stored.get(name);
                  if (value !== null) next.set(name, value);
                }
                return next;
              },
              { replace: true },
            );
            return;
          }
        }
      }
      const selected = new URLSearchParams();
      for (const name of names) {
        if (mai.has(name)) continue;
        const value = params.get(name);
        if (value !== null) selected.set(name, value);
      }
      sessionStorage.setItem(key, selected.toString());
      // Solo preferenze di vista. Ricerche, record e intervalli restano nella scheda.
      const durable = new URLSearchParams();
      for (const [name, value] of selected) {
        if (!sempre.split("|").includes(name) && !/(^|_)(vista|view|vistaPersonale|vistaRegia|di|visualizzazione|tab|sezione|gruppo|raggruppa|ordina|dir|per_pagina|stato|status|priorita|ambito|qualita|nascondi_completati)$/i.test(name)) continue;
        if (value.length <= 128) durable.set(name, value);
      }
      localStorage.setItem(key, durable.toString());
    } catch {
      /* List controls remain usable when browser storage is unavailable. */
    }
  }, [key, fieldNames, params, setParams, restoreView, vietati, maiRicordati, sempre]);
}
