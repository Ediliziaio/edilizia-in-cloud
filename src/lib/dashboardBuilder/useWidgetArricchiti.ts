/**
 * useWidgetArricchiti — quello che il valore di un widget da solo non dà.
 *
 * `resolve_dashboard` e l'anteprima dell'editor danno UN valore per widget. Qui si aggiunge:
 *  - il confronto col periodo prima o con l'anno prima (`compareTo`), solo per
 *    le metriche di flusso: per una fotografia a oggi il confronto non esiste;
 *  - i KPI calcolati (`formula`), i cui operandi passano uno per uno da
 *    `get_metric`, coi suoi permessi;
 *  - il periodo bloccato (`filter.lockPeriod`): il widget resta sul suo periodo
 *    anche quando chi guarda ne sceglie un altro per la dashboard.
 *
 * Quante richieste parte da qui (tappa 8):
 *  - le richieste uguali si fanno una volta sola, e la chiave è la stessa dell'anteprima
 *    dell'editor (`richiesteCondivise`): la formula che usa una metrica già a schermo non la rilegge;
 *  - niente parte finché il batch della dashboard non è arrivato: se il database ha già letto
 *    confronti e operandi nella stessa chiamata (`extra`), qui non parte niente;
 *  - il confronto di un widget in errore non si chiede, e nemmeno quello di una formula a cui
 *    manca un operando;
 *  - il periodo bloccato si rilegge solo se chi guarda ne ha scelto uno davvero diverso.
 */
import { useMemo } from "react";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { calcolaFormula } from "./formulaEngine";
import {
  chiaveRichiesta,
  opzioniRichiesta,
  pianiDelLayout,
  queryKeyRichiesta,
  senzaDoppioni,
  type EsitoRichiesta,
  type Piano,
  type Richiesta,
} from "./richiesteCondivise";
import type { DashboardLayout, ResolvedWidget, WidgetFilter } from "./types";

export { filtroEffettivo } from "./richiesteCondivise";

interface Args {
  layout: DashboardLayout | null | undefined;
  /** I widget già risolti (dal batch del database o dall'anteprima dell'editor). */
  resolved: Record<string, ResolvedWidget> | undefined;
  /** Il periodo scelto da chi guarda, sopra quello della dashboard. */
  overrideFilters?: WidgetFilter | null;
  enabled?: boolean;
}

/** Lo stato di una lettura, quanto basta per decidere e per sapere quando ricalcolare. */
const impronta = (esiti: Array<{ status: string; dataUpdatedAt: number; fetchStatus: string }>) =>
  esiti.map((e) => `${e.status}:${e.fetchStatus}:${e.dataUpdatedAt}`).join("|");

export function useWidgetArricchiti({ layout, resolved, overrideFilters, enabled = true }: Args): {
  widgets: Record<string, ResolvedWidget> | undefined;
  isFetching: boolean;
} {
  const client = useQueryClient();

  // Solo i widget a cui serve qualcosa in più del loro valore.
  const piani = useMemo<Piano[]>(
    () => pianiDelLayout(layout, overrideFilters).filter((p) => p.formula || p.rilettura || p.confronto),
    [layout, overrideFilters],
  );

  // Finché il batch non è arrivato non si sa cosa ha già letto il database: si aspetta.
  const pronto = enabled && resolved !== undefined;

  /**
   * I momenti di lettura dei widget a schermo. Una lettura arrivata col batch porta lo stesso
   * momento del batch: se combacia è ancora quella giusta e non si rilegge (la aggiorna il
   * prossimo batch); se non combacia (batch nuovo che non l'ha restituita, oppure siamo
   * nell'editor, dove il batch non c'è) si legge come una richiesta qualunque.
   */
  const momentiDelBatch = useMemo(() => {
    const momenti = new Set<string>();
    for (const w of Object.values(resolved ?? {})) {
      if (w?.status === "ok" && w.meta?.generated_at) momenti.add(w.meta.generated_at);
    }
    return momenti;
  }, [resolved]);
  const copertaDalBatch = (r: Richiesta): boolean => {
    const dato = client.getQueryData<EsitoRichiesta>(queryKeyRichiesta(r));
    return !!dato?.dalBatch && !!dato.meta?.generated_at && momentiDelBatch.has(dato.meta.generated_at);
  };

  // Primo giro: operandi delle formule e valori sul periodo bloccato.
  const richiesteBase = useMemo(
    () => senzaDoppioni(piani.flatMap((p) => [...(p.operandi ?? []), ...(p.rilettura ? [p.rilettura] : [])])),
    [piani],
  );
  const esitiBase = useQueries({
    queries: richiesteBase.map((r) => opzioniRichiesta(r, pronto && !copertaDalBatch(r))),
  });
  const leggiBase = (r: Richiesta) => esitiBase[richiesteBase.findIndex((x) => chiaveRichiesta(x) === chiaveRichiesta(r))];

  // Secondo giro: i confronti, solo dove il numero principale c'è (o sta arrivando).
  const improntaBase = impronta(esitiBase);
  const richiesteConfronto = useMemo(() => {
    const servono: Richiesta[] = [];
    for (const p of piani) {
      if (!p.confronto) continue;
      if (p.formula) {
        if (p.formula.errore || (p.operandi ?? []).some((r) => leggiBase(r)?.isError)) continue;
      } else if (p.rilettura) {
        if (leggiBase(p.rilettura)?.isError) continue;
      } else if (resolved?.[p.widget.id]?.status === "error") {
        continue;
      }
      servono.push(...p.confronto.richieste);
    }
    return senzaDoppioni(servono);
    // `esitiBase` cambia identità a ogni render: si segue lo stato delle singole richieste.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [piani, resolved, improntaBase]);
  const esitiConfronto = useQueries({
    queries: richiesteConfronto.map((r) => opzioniRichiesta(r, pronto && !copertaDalBatch(r))),
  });
  const improntaConfronto = impronta(esitiConfronto);

  const widgets = useMemo(() => {
    if (piani.length === 0) return resolved;
    const perChiave = new Map<string, (typeof esitiBase)[number]>();
    richiesteBase.forEach((r, i) => perChiave.set(chiaveRichiesta(r), esitiBase[i]));
    richiesteConfronto.forEach((r, i) => perChiave.set(chiaveRichiesta(r), esitiConfronto[i]));
    const leggi = (r: Richiesta) => perChiave.get(chiaveRichiesta(r));
    // Una lettura ferma in attesa del batch non ha ancora un esito: per il widget sta caricando.
    const inArrivo = (q: ReturnType<typeof leggi>) => !q || (!q.data && !q.error);
    const out: Record<string, ResolvedWidget> = { ...(resolved ?? {}) };

    for (const p of piani) {
      const id = p.widget.id;
      let base: ResolvedWidget | undefined = out[id];

      if (p.formula) {
        if (p.formula.errore) {
          out[id] = { status: "error", error: p.formula.errore };
          continue;
        }
        const letti = (p.operandi ?? []).map(leggi);
        const negato = letti.find((q) => q?.error);
        if (negato) {
          const codice = (negato.error as { code?: string } | null)?.code;
          out[id] = {
            status: "error",
            error: codice === "42501"
              ? "Non hai il permesso di vedere uno dei dati di questa formula."
              : "Non riesco a leggere uno dei dati di questa formula.",
          };
          continue;
        }
        if (letti.some(inArrivo)) { out[id] = { status: "skipped", reason: "loading" }; continue; }
        const valori: Record<string, number | null> = {};
        p.formula.metriche.forEach((m, i) => { valori[m] = letti[i]?.data?.value ?? null; });
        const valore = calcolaFormula(p.formula.albero, valori);
        base = {
          status: "ok",
          value: valore,
          breakdown: [],
          // Un dato letto ma vuoto è un importo che chi guarda non può vedere: il database gli altri vuoti li scrive zero.
          nonDisponibile: valore != null ? undefined
            : Object.values(valori).some((v) => v == null) ? "Importi non visibili con i tuoi permessi"
            : "Il calcolo non è possibile coi dati del periodo (divisione per zero o dato mancante).",
          meta: {
            metric_id: "formula", aggregation: "none", breakdown_dim: "none",
            period_from: letti[0]?.data?.meta.period_from ?? null,
            period_to: letti[0]?.data?.meta.period_to ?? null,
            generated_at: letti[0]?.data?.meta.generated_at ?? new Date().toISOString(),
          },
        };
      } else if (p.rilettura) {
        const q = leggi(p.rilettura);
        if (q?.data) base = { status: "ok", value: q.data.value, breakdown: q.data.breakdown, meta: q.data.meta };
        else if (q?.error) base = { status: "error", error: "Non riesco a leggere questo dato sul periodo bloccato.", metric: p.rilettura.metric };
        else base = { status: "skipped", reason: "loading" };
      }

      if (base?.status === "ok" && base.meta && p.confronto) {
        const letti = p.confronto.richieste.map(leggi);
        const intervallo = letti[0]?.data?.intervalloConfronto;
        if (intervallo && letti.every((q) => q?.data)) {
          let prima: number | null;
          if (p.formula) {
            const valori: Record<string, number | null> = {};
            p.formula.metriche.forEach((m, i) => { valori[m] = letti[i]?.data?.value ?? null; });
            prima = calcolaFormula(p.formula.albero, valori);
          } else {
            prima = letti[0]?.data?.value ?? null;
          }
          base = {
            ...base,
            meta: {
              ...base.meta,
              previous_value: prima,
              previous_from: intervallo.from,
              previous_to: intervallo.to,
            },
          };
        }
      }
      if (base) out[id] = base;
    }
    return out;
    // Gli esiti cambiano identità a ogni render: si segue lo stato delle singole richieste.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [piani, richiesteBase, richiesteConfronto, resolved, improntaBase, improntaConfronto]);

  return { widgets, isFetching: esitiBase.some((e) => e.isFetching) || esitiConfronto.some((e) => e.isFetching) };
}
