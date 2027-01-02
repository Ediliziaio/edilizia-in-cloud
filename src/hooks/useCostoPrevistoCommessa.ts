import { mancaBudgetOre } from "@/lib/orders/laborEconomics";
import { tariffePersonaleVisibili } from "@/lib/authorization/consultazioniAccess";
import { usePermissions } from "@/hooks/usePermissions";
import { usePrevisionaleCantiereLocale } from "@/hooks/usePrevisionaleCantiereLocale";
import { useSottofasi } from "@/hooks/useSottofasi";
import { chiavePrevisto, destinazionePrevisto, riepilogaPrevisioni } from "@/lib/orders/previsionaleSalvato";
import { righeDistinta } from "@/lib/orders/distintaLavorazioni";
import { useMemo } from "react";
import { useOrderWorkPhases } from "@/hooks/useOrderWorkPhases";
import { useVociPrevisteFasi } from "@/hooks/useVociPrevisteFasi";
import { economiaFasi } from "@/lib/orders/economiaFasi";

/**
 * Il costo previsto di tutta la commessa con lo STESSO calcolo della scheda
 * Lavorazioni (economiaFasi), e con le stesse query, quindi la stessa cache:
 * le lavorazioni più quello che non sta in nessuna fase. Solo il previsto: il
 * consuntivo della commessa lo dà v_ordine_marginalita.
 */
export function useCostoPrevistoCommessa(orderId: string, abilitato: boolean) {
  // Qui servono solo i numeri: gli elenchi di operai e squadre li chiede la scheda Lavorazioni, dove si scelgono.
  const { phases, materials, allAssignments, isLoading, isError, materialiInCaricamento, erroreMateriali } = useOrderWorkPhases(abilitato ? orderId : undefined, false, false, false);
  const voci = useVociPrevisteFasi(orderId, abilitato);
  const perm = usePermissions();
  const leggi = abilitato && tariffePersonaleVisibili(perm) && perm.canViewEmployees;
  const piano = usePrevisionaleCantiereLocale(orderId, leggi);
  const conPiani = leggi && piano.archivio.piani.length > 0;
  const sotto = useSottofasi(conPiani ? orderId : undefined);
  const lavoro = useMemo(() => {
    if (!conPiani) return {};
    const albero = [
      ...phases.map(p => ({ id: p.id, nome: p.name, faseId: p.id })),
      ...righeDistinta(phases, sotto.perFase, voci.data ?? []).map(r => ({
        id: r.key, nome: r.descrizione, faseId: r.faseId, sottofaseId: r.sottofaseId, voceId: r.voceId,
      })),
    ];
    const valide = new Map(albero.flatMap(a => {
      const d = destinazionePrevisto(a);
      return d ? [[chiavePrevisto(d), d.faseId] as const] : [];
    }));
    const piani = piano.archivio.piani.filter(p => valide.get(chiavePrevisto(p.ambito)) === p.ambito.faseId);
    return {
      pianiManodopera: riepilogaPrevisioni(piani).fasi,
      nomiPiano: new Map(piani.flatMap(p => p.operai.map(o => [o.id,o.nome] as const))),
      ambitiPianificati: new Set(piani.map(p => chiavePrevisto(p.ambito))),
    };
  }, [conPiani, phases, sotto.perFase, voci.data, piano.archivio.piani]);
  const economia = useMemo(
    () => economiaFasi({ fasi: phases, righe: materials, assegnazioni: allAssignments, vociPreviste: voci.data, ...lavoro }),
    [phases, materials, allAssignments, voci.data, lavoro],
  );
  const lavorazioniSenzaPrevisto = useMemo(
    // Anche quelle col previsto parziale: voci senza costo e lavoro non assegnato (17/11/2026).
    () => [...economia.perFase.values()].filter((f) => f.costoPrevisto <= 0 || f.costoIncompleto).length,
    [economia],
  );
  // Una riga per lavorazione: il controllo di affidabilità del conto dice quali non hanno un previsto.
  const perLavorazione = useMemo(() => phases.map((p) => {
    const e = economia.perFase.get(p.id);
    return { id: p.id, nome: p.name, costoPrevisto: e?.costoPrevisto ?? 0, costoIncompleto: !!e?.costoIncompleto, venduto: e?.venduto ?? null };
  }), [phases, economia]);
  // Per macro-voce (materiali, persone, ditte): il conto economico della commessa le confronta col consuntivo.
  const previsto = useMemo(() => ({
    materiali: economia.totaleFasi.previsto.materiali + economia.senzaFase.previsto.materiali,
    manodopera: economia.totaleFasi.previsto.manodopera + economia.senzaFase.previsto.manodopera,
    ditte: economia.totaleFasi.previsto.ditte + economia.senzaFase.previsto.ditte,
  }), [economia]);
  return {
    // La somma aggregata ignora i NULL quando almeno un operaio ha il budget.
    // Contare le righe solo con accesso al dettaglio, escludendo i piani già valorizzati.
    senzaBudgetPersonale: leggi ? allAssignments.filter(a => mancaBudgetOre(a, lavoro.pianiManodopera)).length : undefined,
    riconciliaPaghe: leggi && !!perm.isAdmin,
    pianiManodopera: lavoro.pianiManodopera,
    nomiPiano: lavoro.nomiPiano,
    fonti: { phases, materials, allAssignments, vociPreviste: voci.data },
    previsto,
    costo: economia.totaleFasi.costoPrevisto + economia.senzaFase.costoPrevisto,
    senzaFaseIncompleto: economia.senzaFase.costoIncompleto,
    lavorazioni: phases.length,
    lavorazioniSenzaPrevisto,
    perLavorazione,
    isLoading: isLoading || materialiInCaricamento || voci.isLoading || piano.carica || (conPiani && sotto.isLoading),
    isError: isError || erroreMateriali || voci.isError || !!piano.errore || (conPiani && sotto.isError),
  };
}
