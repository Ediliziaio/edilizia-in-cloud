/**
 * «Questa settimana» e «Saldo netto atteso» dello Scadenzario (28/11/2026). Stessa fonte dei riquadri
 * del periodo (`scadenzario_fonti`, righe non annullate, residuo = importo - pagato), stessi filtri
 * di fornitore/cantiere/modalità/ricerca: i numeri tornano con riquadri ed elenco.
 * NON includono le rate di commessa non ancora fatturate, che stanno solo nel Previsionale.
 */
import { useQuery, useQueryClient, keepPreviousData, type QueryClient } from "@tanstack/react-query";
import { calcolaRiepilogo, chiaveRiepilogo, filtriPeriodo, leggi } from "./riepilogoPeriodoScadenzario";
import { domenicaDi } from "./incassiSettimanali";
import { oggiIso } from "./collegamentiFinanza";
import type { ScadenzarioFilters } from "@/hooks/useScadenzario";
import type { RiepilogoPeriodo, Somma } from "./riepilogoPeriodoTipi";

/** `oggi`: quante di queste scadono proprio oggi (il pulsante «Oggi» del telefono). */
export interface SettimanaScadenzario { incassare: Somma; pagare: Somma; troncato: boolean; oggi: number }

const arrotonda = (n: number) => Math.round(n * 100) / 100;

/** Saldo netto atteso del periodo: ancora da incassare meno ancora da pagare, sulle righe dei riquadri. */
export const saldoNettoAtteso = (r: Pick<RiepilogoPeriodo, "entrate" | "uscite">): number | null =>
  r.entrate.aperto.importo === null || r.uscite.aperto.importo === null ? null : arrotonda(r.entrate.aperto.importo - r.uscite.aperto.importo);

/** Filtri della settimana in corso: da oggi a domenica, solo aperte, senza «senza data». */
export function filtriSettimana(f: ScadenzarioFilters, oggi = oggiIso()): ScadenzarioFilters {
  return { ...filtriPeriodo(f), dateFrom: oggi, dateTo: domenicaDi(oggi), includiSenzaData: false, soloAperte: true, annoGrafico: null };
}

export async function caricaSettimana(companyId: string, filtri: ScadenzarioFilters, oggi = oggiIso(), client?: QueryClient): Promise<SettimanaScadenzario> {
  const { righe, troncato } = await leggi(companyId, filtriSettimana(filtri, oggi), client);
  const r = calcolaRiepilogo(righe, { oggi });
  const diOggi = calcolaRiepilogo(righe.filter((x) => x.due_date?.slice(0, 10) === oggi), { oggi });
  return { incassare: r.entrate.aperto, pagare: r.uscite.aperto, troncato, oggi: diOggi.entrate.aperto.n + diOggi.uscite.aperto.n };
}

export function useSettimanaScadenzario(companyId: string | undefined, filtri: ScadenzarioFilters, abilitato: boolean) {
  const oggi = oggiIso();
  const client = useQueryClient();
  return useQuery<SettimanaScadenzario>({
    queryKey: [...chiaveRiepilogo(companyId, filtriSettimana(filtri, oggi)), "settimana", oggi],
    queryFn: () => caricaSettimana(companyId!, filtri, oggi, client),
    enabled: !!companyId && abilitato && !filtri.attendi,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
}
