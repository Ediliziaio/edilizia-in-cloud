import { useDateUscitePiano } from "./useDateUscitePiano";
import { scriviRiparto } from "@/lib/orders/generali/salvaRiparto";
// src/hooks/useGeneralePiano.ts
// Il piano economico della commessa generale: versioni, voci, reale (abbinato alle voci
// in SQL), unità e fotografie; i salvataggi. I conti stanno in pianoConti.ts.
import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { ambitoConsentito } from "@/lib/commesse/ambitoDocumento";
import { ATTACHMENTS_BUCKET } from "@/components/orders/filePreviewUtils";
import { controllaBudget, DA_STIMARE, fonteImportazione } from "@/lib/orders/generali/budgetCompletezza";
import { chiaveVoceBusinessPlan } from "@/lib/orders/generali/businessPlanImport";
import type { OrigineBusinessPlan } from "@/components/orders/generali/piano/ImportaBusinessPlan";
import { allPaymentRows } from "./useSupplierPayments";
import { eImmobiliare, operazioneChiusa, type RiepilogoGenerale } from "@/lib/orders/commesseGenerali";
import type { CategoriaPiano, TipoVoce, VoceNuova } from "@/lib/orders/generali/pianoCategorie";
import { useCriterioRipartizione } from "@/hooks/useCommesseGenerali";
import { useVariantiGenerale } from "@/hooks/useGeneraleVarianti";
import { moduliDelModello } from "@/lib/orders/generali/moduli";
import { extraFuoriPiano, riconciliaExtra } from "@/lib/orders/generali/collegamentiVarianti";
import { calcolaPianoEconomico, type DatiUnita, type PagamentoRiga, type PianoCalcolato, type Scenario, type VocePiano } from "@/lib/orders/generali/pianoConti";
import { chiaveIvaPiano } from "./useIvaPiano";
import {
  dataDaMese, leggiFotografie, leggiPagamenti, leggiReale, leggiScadenzeIncasso, leggiUnita, leggiVersioni, leggiVoci,
  type FatturaConScadenza, type FotografiaPiano, type RataIncassoPiano, type RealePiano, type VersionePiano,
} from "@/lib/orders/generali/pianoLettura";

// Tabelle e RPC del piano non sono ancora nei tipi generati: cast localizzato.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export const chiaviPiano = {
  versioni: (generaleId: string | undefined) => ["generale-piano-versioni", generaleId] as const,
  voci: (versioneId: string | null | undefined) => ["generale-piano-voci", versioneId] as const,
  reale: (generaleId: string | undefined, versioneId: string | null | undefined) => ["generale-piano-reale", generaleId, versioneId] as const,
  realeTutti: (generaleId: string | undefined) => ["generale-piano-reale", generaleId] as const,
  pagato: (generaleId: string | undefined) => ["generale-piano-pagato", generaleId] as const,
  iva: chiaveIvaPiano,
  unita: (generaleId: string | undefined) => ["generale-piano-unita", generaleId] as const,
  fotografie: (generaleId: string | undefined) => ["generale-piano-fotografie", generaleId] as const,
};

const COLONNE_VOCE = "id, tipo, categoria, descrizione, importo, mese, durata_mesi, figlia_id, categorie_costo, a_finire, nota, ordine, origine_id, stato_voce, aliquota_iva";

/** Il messaggio del database se è scritto per chi usa l'app; altrimenti uno generico. */
export function messaggioPiano(e: unknown, cosa: string): string {
  const err = e as { code?: string; message?: string } | null;
  if (err?.code === "42501" || err?.code === "22023" || err?.code === "P0002" || err?.code === "23514") {
    // Un vincolo di tabella ha un nome tecnico: meglio dire cosa non va.
    if (err.message?.includes("violates check constraint")) return `Un valore di ${cosa} non è accettato: controlla importi, mesi e durata.`;
    return err.message ?? `Non è stato possibile salvare ${cosa}.`;
  }
  if (e instanceof Error && !("code" in e)) return e.message;
  return `Non è stato possibile salvare ${cosa}. Riprova tra poco.`;
}

export function useVersioniPiano(generaleId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: chiaviPiano.versioni(generaleId),
    enabled: !!generaleId && enabled,
    staleTime: 30_000,
    queryFn: async (): Promise<VersionePiano[]> => {
      const { data, error } = await db
        .from("generale_piano_versioni")
        .select("*") // Compatibile anche con le versioni senza criteri_residui.
        .eq("generale_id", generaleId!)
        .order("numero", { ascending: false });
      if (error) throw error;
      return leggiVersioni(data);
    },
  });
}

export function useVociPiano(versioneId: string | null | undefined) {
  return useQuery({
    queryKey: chiaviPiano.voci(versioneId),
    enabled: !!versioneId,
    staleTime: 30_000,
    queryFn: async (): Promise<VocePiano[]> => {
      const data = await allPaymentRows((from, to) => db
        .from("generale_piano_voci")
        .select(COLONNE_VOCE)
        .eq("versione_id", versioneId!)
        .order("ordine", { ascending: true })
        .order("created_at", { ascending: true })
        .order("id").range(from, to));
      return leggiVoci(data);
    },
  });
}

/** Il reale della generale e delle figlie, riga per riga, con la voce della versione che lo raccoglie. */
export function useRealePiano(generaleId: string | undefined, versioneId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: chiaviPiano.reale(generaleId, versioneId ?? null),
    enabled: !!generaleId && enabled,
    staleTime: 60_000,
    queryFn: async (): Promise<RealePiano> => {
      const { data, error } = await db.rpc("commessa_generale_piano_reale", { p_generale_id: generaleId, p_versione_id: versioneId ?? null });
      if (error) throw error;
      return leggiReale(data);
    },
  });
}

/**
 * Quanto è pagato (costi) o incassato (ricavi) di ogni riga del reale. Se la lettura non riesce
 * il piano resta in piedi col solo fatturato: le colonne del pagato mostrano «—».
 */
export function usePagatoPiano(generaleId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: chiaviPiano.pagato(generaleId),
    enabled: !!generaleId && enabled,
    staleTime: 60_000,
    meta: { silent: true },
    queryFn: async (): Promise<PagamentoRiga[]> => {
      const { data, error } = await db.rpc("commessa_generale_piano_pagato", { p_generale_id: generaleId });
      if (error) throw error;
      return leggiPagamenti(data);
    },
  });
}

function useScadenzeIncassoPiano(companyId: string | undefined, reale: RealePiano | undefined, enabled: boolean) {
  const ids = useMemo(() => {
    const fatture = new Map<string, number>();
    for (const r of reale?.righe ?? []) {
      if (r.tipo === "ricavo" && r.fonte === "fattura" && r.rifId) fatture.set(r.rifId, (fatture.get(r.rifId) ?? 0) + r.importo);
    }
    for (const i of reale?.incassi ?? []) {
      const importo = fatture.get(i.fatturaId);
      if (importo !== undefined) fatture.set(i.fatturaId, importo - i.importo);
    }
    return [...fatture].filter(([, importo]) => importo >= 0.005).map(([id]) => id).sort();
  }, [reale]);
  return useQuery({
    queryKey: ["generale-piano-scadenze-incasso", companyId, ids],
    enabled: !!companyId && enabled && reale?.permessi.importi === true && ids.length > 0,
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const fatture: FatturaConScadenza[] = [];
      const rate: RataIncassoPiano[] = [];
      for (let i = 0; i < ids.length; i += 80) {
        const gruppo = ids.slice(i, i + 80);
        const [documenti, scadenze] = await Promise.all([
          allPaymentRows<FatturaConScadenza>((a, b) => db.from("invoices")
            .select("id,due_date").eq("company_id", companyId).is("deleted_at", null)
            .in("id", gruppo).order("id").range(a, b).abortSignal(signal)),
          allPaymentRows<RataIncassoPiano>((a, b) => db.from("scadenze")
            .select("invoice_id,due_date,amount,paid_amount,status,rata_numero")
            .eq("company_id", companyId).eq("direction", "entrata")
            .in("invoice_id", gruppo).order("id").range(a, b).abortSignal(signal)),
        ]);
        fatture.push(...documenti);
        rate.push(...scadenze);
      }
      return leggiScadenzeIncasso(fatture, rate);
    },
  });
}

/** Legge solo le figlie della generale. Un errore non equivale a superfici assenti. */
export function useUnitaGenerale(generaleId: string | undefined, figlieIds: string[], enabled = true, conPrezzi = false) {
  const companyId = useAuth().effectiveCompany?.id;
  const chiave = [...figlieIds].sort().join(",");
  return useQuery({
    queryKey: [...chiaviPiano.unita(generaleId), chiave, companyId, conPrezzi],
    enabled: !!companyId && !!generaleId && enabled && figlieIds.length > 0,
    staleTime: 5 * 60_000,
    meta: { silent: true },
    queryFn: async (): Promise<Map<string, DatiUnita> | null> => {
      const mappa = new Map<string, DatiUnita>();
      const ids = [...new Set(figlieIds)];
      for (let i = 0; i < ids.length; i += 100) {
        const blocco = ids.slice(i, i + 100);
        const { data, error } = await db.from("unita_immobiliari")
          .select("order_id,mq_commerciali,millesimi,stato_vendita,rogito_previsto,movimenti:unita_movimenti!unita_movimenti_unita_id_fkey(id)" +
            (conPrezzi ? ",prezzo_listino,prezzo_trattato,prezzo_rogito" : ""))
          .eq("company_id", companyId).in("order_id", blocco);
        if (error) throw error;
        for (const [id, riga] of leggiUnita(data)) if (blocco.includes(id)) mappa.set(id, riga);
      }
      return mappa.size ? mappa : null;
    },
  });
}

export function useFotografieGenerale(generaleId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: chiaviPiano.fotografie(generaleId),
    enabled: !!generaleId && enabled,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<FotografiaPiano[]> => {
      const { data, error } = await db
        .from("generale_fotografie")
        .select("mese, updated_at, versione_numero, versione_stato, ricavi_previsti, costi_previsti, ricavi_reali, costi_reali, ricavi_stima, costi_stima, capitale_massimo_previsto, capitale_investito, origine")
        .eq("generale_id", generaleId!)
        .order("mese", { ascending: true })
        .limit(240);
      if (error) throw error;
      return leggiFotografie(data);
    },
  });
}

/** Quale versione si guarda: quella chiesta, altrimenti `preferenza` (la bozza per lavorarci, l'approvata per i numeri ufficiali). */
export function scegliVersione(
  versioni: VersionePiano[],
  richiesta: string | null | undefined,
  preferenza: "bozza" | "approvata" = "approvata",
): { inVista: VersionePiano | null; approvata: VersionePiano | null; bozza: VersionePiano | null } {
  const approvata = versioni.find((v) => v.stato === "approvata") ?? null;
  const bozza = versioni.find((v) => v.stato === "bozza") ?? null;
  const chiesta = richiesta ? versioni.find((v) => v.id === richiesta) ?? null : null;
  const inVista = chiesta ?? (preferenza === "bozza" ? bozza ?? approvata : approvata ?? bozza) ?? versioni[0] ?? null;
  return { inVista, approvata, bozza };
}

export interface OpzioniNumeri {
  /** La versione da guardare; senza, quella di `preferenza`. */
  versioneId?: string | null;
  preferenza?: "bozza" | "approvata";
  scenario?: Scenario | null;
  enabled?: boolean;
}

/**
 * Tutti i numeri del piano di una generale: la scheda, il riquadro in Panoramica e il modulo
 * investitori leggono da qui (stesse chiavi di cache: aprire la scheda dopo la Panoramica è immediato).
 * `piano` è null finché manca qualcosa o se chi guarda non vede i margini.
 */
export function useGeneralePianoNumeri(riepilogo: RiepilogoGenerale | undefined, opzioni: OpzioniNumeri = {}) {
  const { effectiveCompany } = useAuth();
  const generaleId = riepilogo?.generale.id;
  const attivo = (opzioni.enabled ?? true) && !!riepilogo?.permessi.margini;
  const versioni = useVersioniPiano(generaleId, attivo);
  // Il riquadro vive nella Panoramica: qualunque cosa arrivi, non deve farla cadere.
  const elenco = Array.isArray(versioni.data) ? versioni.data : [];
  const scelta = scegliVersione(elenco, opzioni.versioneId, opzioni.preferenza);
  const inVista = scelta.inVista;
  const confrontaCon = scelta.approvata && inVista && scelta.approvata.id !== inVista.id ? scelta.approvata : inVista?.stato === "approvata" ? inVista : null;
  const voci = useVociPiano(inVista?.id);
  const approvate = useVociPiano(confrontaCon && confrontaCon.id !== inVista?.id ? confrontaCon.id : null);
  const reale = useRealePiano(generaleId, inVista?.id ?? null, attivo && versioni.isSuccess);
  const pagato = usePagatoPiano(generaleId, attivo && versioni.isSuccess);
  const sviluppo = riepilogo?.generale.modello === "sviluppo" && !!riepilogo.permessi.costi && !!reale.data?.permessi?.costi;
  const date = useDateUscitePiano(effectiveCompany?.id, reale.data?.righe ?? [], attivo && sviluppo);
  const scadenze = useScadenzeIncassoPiano(effectiveCompany?.id, reale.data, attivo);
  const vive = useMemo(() => (riepilogo?.figlie ?? []).filter(f => !f.divisa), [riepilogo]);
  const figlieIds = useMemo(() => vive.map(f => f.id), [vive]);
  const unita = useUnitaGenerale(generaleId, figlieIds, attivo, !!riepilogo?.permessi.importi && eImmobiliare(riepilogo.generale.modello));
  const criterio = useCriterioRipartizione(generaleId);
  // Le varianti degli acquirenti contano dove ci sono unità (sviluppo, compravendita).
  const conUnita = !!riepilogo && moduliDelModello(riepilogo.generale.modello).includes("unita");
  const varianti = useVariantiGenerale(generaleId, attivo && conUnita);

  const riscontro = useMemo(() => sviluppo && conUnita && reale.data?.permessi?.importi
    ? riconciliaExtra(varianti.data, voci.data ?? [], reale.data.righe ?? []) : null,
    [sviluppo, conUnita, varianti.data, voci.data, reale.data]);
  const datiInAttesa = (conUnita && varianti.isLoading) || unita.isLoading || approvate.isLoading || criterio.isLoading;
  const datiInErrore = (conUnita && varianti.isError) || unita.isError || approvate.isError || criterio.isError;
  const piano: PianoCalcolato | null = useMemo(() => {
    if (datiInAttesa || datiInErrore || !riepilogo || !inVista || !Array.isArray(voci.data) || !reale.data || !Array.isArray(reale.data.righe)) return null;
    const approvateVoci = confrontaCon?.id === inVista.id ? voci.data : approvate.data ?? null;
    return calcolaPianoEconomico({
      oggi: reale.data.oggi,
      generaleId: riepilogo.generale.id,
      voci: voci.data,
      approvate: approvateVoci,
      righe: riscontro?.righe ?? reale.data.righe,
      pagamenti: Array.isArray(pagato.data) ? pagato.data : null,
      incassi: reale.data.incassi,
      scadenzeIncasso: scadenze.data,
      dateUscite: sviluppo ? date.data ?? { movimenti: new Map(), scadenze: new Map() } : undefined,
      erroreDate: sviluppo && (pagato.isError || scadenze.isError || scadenze.isLoading || (date.richieste && (!date.data || date.isError))),
      immobiliare: conUnita,
      figlie: vive.map((f) => ({ id: f.id, nome: f.codice ? `${f.codice} · ${f.nome}` : f.nome, importo: f.importo })),
      unita: unita.data ?? null,
      criterio: criterio.data?.criterio ?? "auto",
      scenario: opzioni.scenario ?? null,
      varianti: conUnita ? (riscontro ? riscontro.extra : extraFuoriPiano(varianti.data, voci.data)) : null,
      anomalieVarianti: riscontro?.dubbi,
      chiusa: operazioneChiusa(riepilogo),
    });
  }, [riscontro, sviluppo, date.data, date.richieste, date.isError, scadenze.isError, scadenze.isLoading, pagato.isError, vive, datiInAttesa, datiInErrore, riepilogo, inVista, confrontaCon, voci.data, approvate.data, reale.data, pagato.data, scadenze.data, unita.data, criterio.data, opzioni.scenario, conUnita, varianti.data]);

  return {
    salvaRiparto: async (criteri: NonNullable<VersionePiano["criteri"]>) => {
      if (!inVista?.criteri || inVista.stato !== "bozza" || !generaleId) throw new Error("Bozza non disponibile.");
      await scriviRiparto(db, effectiveCompany?.id, generaleId, inVista.id, inVista.criteri, criteri);
      const ultimo = await versioni.refetch();
      if (ultimo.isError) throw new Error("Riparto scritto. Ricarica per aggiornare la tabella.");
    },
    riscontro,
    varianti: conUnita ? varianti.data : null,
    versioni: elenco,
    ...scelta,
    voci: Array.isArray(voci.data) ? voci.data : [],
    reale: reale.data ?? null,
    unita: unita.data ?? null,
    aggiornamentoControlli: [versioni,voci,approvate,reale,pagato,date,scadenze,unita,criterio,varianti].some(q=>q.isFetching || q.isPaused),
    pagatoCaricamento: pagato.isLoading,
    pagatoErrore: pagato.isError,
    scadenzeCaricamento: scadenze.isLoading || date.isLoading || pagato.isLoading,
    scadenzeErrore: scadenze.isError || date.isError || pagato.isError,
    rileggiScadenze: () => {
      if (scadenze.isError) void scadenze.refetch();
      if (date.isError) void date.refetch();
      if (pagato.isError) void pagato.refetch();
    },
    piano,
    /** Non c'è ancora nessuna versione: il prossimo passo è creare il piano. */
    vuoto: versioni.isSuccess && elenco.length === 0,
    isLoading: versioni.isLoading || (!!inVista && (datiInAttesa || voci.isLoading || reale.isLoading)),
    isError: versioni.isError || voci.isError || reale.isError || (!!inVista && datiInErrore),
    refetch: () => {
      void versioni.refetch();
      void voci.refetch();
      void reale.refetch();
      void pagato.refetch();
      if (varianti.isError) void varianti.refetch();
      if (unita.isError) void unita.refetch();
      if (approvate.isError) void approvate.refetch();
      if (criterio.isError) void criterio.refetch();
    },
  };
}

// ── Salvataggi ─────────────────────────────────────────────────────────────

function useInvalidaPiano(generaleId: string) {
  const qc = useQueryClient();
  return {
    versioni: () => qc.invalidateQueries({ queryKey: chiaviPiano.versioni(generaleId) }),
    voci: (versioneId: string | null) => qc.invalidateQueries({ queryKey: chiaviPiano.voci(versioneId) }),
    reale: () => {
      void qc.invalidateQueries({ queryKey: chiaviPiano.pagato(generaleId) });
      void qc.invalidateQueries({ queryKey: chiaviPiano.iva(generaleId) });
      return qc.invalidateQueries({ queryKey: chiaviPiano.realeTutti(generaleId) });
    },
    fotografie: () => qc.invalidateQueries({ queryKey: chiaviPiano.fotografie(generaleId) }),
  };
}

export const vocePerDb = (v: VoceNuova, ordine: number, figliaId: string | null = null) => ({
  tipo: v.tipo,
  categoria: v.categoria,
  descrizione: v.descrizione.slice(0, 300),
  ...(v.aliquotaIva == null ? {} : { aliquota_iva: v.aliquotaIva }),
  importo: Math.max(0, Math.round(v.importo * 100) / 100),
  mese: dataDaMese(v.mese),
  durata_mesi: Math.min(120, Math.max(1, Math.round(v.durataMesi))),
  figlia_id: figliaId,
  ordine,
  ...(v.nota ? { nota: v.nota } : {}),
});

/** Il backend precedente ignora nota nelle voci iniziali: completa i segnaposto
 * solo sulle nuove righe ancora a zero. Non altera revisioni con note o importi. */
export async function annotaStimeDiPartenza(versioneId: string, voci: VoceNuova[], client = db) {
  const ordini = voci.flatMap((v, i) => v.nota?.includes(DA_STIMARE) ? [(i + 1) * 10] : []);
  if (!ordini.length) return;
  const { error } = await client.from("generale_piano_voci").update({ nota: DA_STIMARE })
    .eq("versione_id", versioneId).in("ordine", ordini).eq("importo", 0).is("nota", null);
  if (error) throw error;
}

/** La prima versione (con le voci di partenza) o una nuova revisione dell'approvato. Restituisce l'id della bozza. */
export function useNuovaVersionePiano(generaleId: string) {
  const invalida = useInvalidaPiano(generaleId);
  return useMutation({
    mutationFn: async (vociDiPartenza: VoceNuova[] | null): Promise<string> => {
      const { data, error } = await db.rpc("generale_piano_nuova_versione", {
        p_generale_id: generaleId,
        p_voci: vociDiPartenza ? vociDiPartenza.map((v, i) => vocePerDb(v, (i + 1) * 10)) : null,
      });
      if (error) throw error;
      if (typeof data !== "string") throw new Error("La versione del piano non risulta creata. Ricarica la pagina.");
      if (vociDiPartenza) await annotaStimeDiPartenza(data, vociDiPartenza);
      return data;
    },
    onSuccess: () => {
      void invalida.versioni();
    },
    onError: () => { void invalida.versioni(); },
  });
}

export function useApprovaPiano(generaleId: string) {
  const invalida = useInvalidaPiano(generaleId);
  return useMutation({
    meta: { silent: true },
    mutationFn: async (v: { versioneId: string; nota: string | null }) => {
      // Read again at confirmation: another tab may have changed the draft since it was displayed.
      const righe = await allPaymentRows((a, b) => db.from("generale_piano_voci").select(COLONNE_VOCE).eq("versione_id", v.versioneId).order("id").range(a, b));
      const controllo = controllaBudget(leggiVoci(righe));
      if (!controllo.completo) throw new Error(`Budget incompleto. ${controllo.problemi.join(" ")}`);
      const { error } = await db.rpc("generale_piano_approva", { p_versione_id: v.versioneId, p_nota: v.nota });
      if (error) throw error;
    },
    onSuccess: () => {
      void invalida.versioni();
    },
  });
}

/** Butta via la bozza (l'approvato resta com'è). */
export function useEliminaBozzaPiano(generaleId: string) {
  const invalida = useInvalidaPiano(generaleId);
  return useMutation({
    mutationFn: async (versioneId: string) => {
      const { error, count } = await db
        .from("generale_piano_versioni")
        .delete({ count: "exact" })
        .eq("id", versioneId)
        .eq("stato", "bozza");
      if (error) throw error;
      if (count === 0) throw new Error("La bozza non si può eliminare: forse è già stata approvata.");
    },
    onSuccess: () => {
      void invalida.versioni();
    },
  });
}

export type ModificaVoce = Partial<{
  tipo: TipoVoce;
  categoria: CategoriaPiano;
  descrizione: string;
  importo: number;
  mese: string | null;
  durataMesi: number;
  figliaId: string | null;
  categorieCosto: string[];
  aFinire: number | null;
  nota: string | null;
  /** Provvisoria / definitiva / non indicato: si cambia anche sull'approvato, come l'a finire. */
  stato: "provvisoria" | "definitiva" | null;
  /** Aliquota IVA in percento, null = non indicata: anche questa si cambia sull'approvato. */
  aliquotaIva: number | null;
}>;

const CAMPI_DB: Record<keyof ModificaVoce, string> = {
  tipo: "tipo",
  categoria: "categoria",
  descrizione: "descrizione",
  importo: "importo",
  mese: "mese",
  durataMesi: "durata_mesi",
  figliaId: "figlia_id",
  categorieCosto: "categorie_costo",
  aFinire: "a_finire",
  nota: "nota",
  stato: "stato_voce",
  aliquotaIva: "aliquota_iva",
};
/** I campi che cambiano quale voce raccoglie il reale: dopo, il reale si rilegge. */
const CAMPI_ABBINAMENTO: (keyof ModificaVoce)[] = ["tipo", "categoria", "figliaId", "categorieCosto"];

/** Salva una cella. Si vede subito (aggiornamento ottimista) e torna indietro se il database dice di no. */
export function useModificaVoce(generaleId: string, versioneId: string | null) {
  const qc = useQueryClient();
  const invalida = useInvalidaPiano(generaleId);
  return useMutation({
    mutationFn: async ({ id, modifica, notaOriginale }: { id: string; modifica: ModificaVoce; attendiConferma?: boolean; notaOriginale?: string | null }) => {
      if (!versioneId) throw new Error("Seleziona una versione del piano.");
      const riga: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(modifica) as [keyof ModificaVoce, unknown][]) {
        riga[CAMPI_DB[k]] = k === "mese" ? dataDaMese(v as string | null) : v;
      }
      if (modifica.importo !== undefined) {
        const { data: attuale, error } = await db.from("generale_piano_voci").select("nota").eq("versione_id", versioneId).eq("id", id).single();
        if (error) throw error;
        if (attuale?.nota?.includes(DA_STIMARE)) riga.nota = String(attuale.nota).replaceAll(DA_STIMARE, "").trim() + " Stima confermata manualmente.";
      }
      let richiesta = db.from("generale_piano_voci").update(riga).eq("versione_id", versioneId).eq("id", id);
      if (notaOriginale !== undefined) richiesta = notaOriginale === null
        ? richiesta.is("nota", null) : richiesta.eq("nota", notaOriginale);
      const { error } = await richiesta.select("id").single();
      if (error) throw error;
    },
    onMutate: async ({ id, modifica, attendiConferma }) => {
      // Lo spostamento tra categorie smonterebbe la finestra prima della risposta.
      if (attendiConferma) return;
      const chiave = chiaviPiano.voci(versioneId);
      await qc.cancelQueries({ queryKey: chiave });
      const prima = qc.getQueryData<VocePiano[]>(chiave);
      qc.setQueryData<VocePiano[]>(chiave, (voci) => voci?.map((v) => (v.id === id ? { ...v, ...modifica } : v)));
      return { prima };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prima) qc.setQueryData(chiaviPiano.voci(versioneId), ctx.prima);
    },
    onSettled: (_d, _e, { modifica }) => {
      void invalida.voci(versioneId);
      if (CAMPI_ABBINAMENTO.some((k) => k in modifica)) void invalida.reale();
    },
  });
}

type VociDaImportare = (VoceNuova & { figliaId?: string | null; nota?: string; aggiungiGiaPresente?: true })[];

async function inserisciVociPiano(qc: ReturnType<typeof useQueryClient>, versioneId: string, nuove: VociDaImportare): Promise<string[]> {
  const esistenti = qc.getQueryData<VocePiano[]>(chiaviPiano.voci(versioneId)) ?? [];
  const ultimo = esistenti.reduce((m, v) => Math.max(m, v.ordine), 0);
  const righe = nuove.map((v, i) => ({ versione_id: versioneId, ...vocePerDb(v, ultimo + (i + 1) * 10, v.figliaId ?? null), ...(v.nota ? { nota: v.nota.slice(0, 2000) } : {}) }));
  const { data, error } = await db.from("generale_piano_voci").insert(righe).select("id");
  if (error) throw error;
  return ((data ?? []) as { id: string }[]).map((r) => r.id);
}

/** Previewing a workbook creates no database rows. A draft is created only after confirming its detail. */
export function useImportaBusinessPlanPiano(generaleId: string, versioneId: string | null) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const permessi = usePermissions();
  const invalida = useInvalidaPiano(generaleId);
  return useMutation({
    meta: { silent: true },
    mutationFn: async (richiesta: VociDaImportare | { voci: VociDaImportare; origine?: OrigineBusinessPlan }) => {
      const { voci, origine } = Array.isArray(richiesta) ? { voci: richiesta, origine: undefined } : richiesta;
      if (!voci.length || voci.length > 300) throw new Error("Seleziona da 1 a 300 voci.");
      if (voci.some(v => !Number.isFinite(v.importo) || v.importo < 0 || !v.descrizione.trim())) throw new Error("Controlla descrizioni e importi prima di importare.");
      let destinazione = versioneId;
      if (!destinazione) {
        const { data, error } = await db.rpc("generale_piano_nuova_versione", { p_generale_id: generaleId, p_voci: [] });
        if (error) throw error;
        if (typeof data !== "string") throw new Error("La bozza non risulta creata. Ricarica il piano.");
        destinazione = data;
      }
      const attuali = await allPaymentRows<Pick<VocePiano, "tipo" | "descrizione" | "nota">>((a, b) =>
        db.from("generale_piano_voci").select("tipo,descrizione,nota").eq("versione_id", destinazione).order("id").range(a, b));
      const fonti = new Set((attuali ?? []).map((v: { nota: string | null }) => fonteImportazione(v.nota)).filter(Boolean));
      if (voci.some(v => { const fonte = fonteImportazione(v.nota ?? null); return fonte && fonti.has(fonte); })) throw new Error("Questo file e scenario sono già stati importati nella versione. Apri una revisione per confrontare un nuovo piano.");
      const chiaviAttuali = new Set(attuali.map(chiaveVoceBusinessPlan));
      const giaPresenti = voci.filter(v => !v.aggiungiGiaPresente && chiaviAttuali.has(chiaveVoceBusinessPlan(v)));
      if (giaPresenti.length) throw new Error(`La bozza contiene già «${giaPresenti[0].descrizione}». Riapri l’anteprima per confrontare la voce.`);
      if (origine) {
        if (!user?.id || !/^[a-f0-9]{64}$/.test(origine.hash)) throw new Error("Sessione o impronta del file non valida. Ricarica il business plan.");
        const estensione = origine.file.name.split(".").pop()?.toLowerCase();
        const tipi: Record<string,string> = { xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };
        if (!estensione || !tipi[estensione]) throw new Error("Formato originale non supportato.");
        const mime = tipi[estensione];
        // Lo storage accetta un file nuovo solo sotto orders/<commessa>/: con la commessa come prima
        // cartella (fino al 24/12/2026) lo rifiutava a tutti. Gli originali di allora restano validi.
        const cartella = `${generaleId}/business-plan/${destinazione}/${origine.hash}.${estensione}`;
        const percorso = `orders/${cartella}`;
        const { data: allegato, error: e2 } = await db.from("order_attachments").select("id").eq("order_id", generaleId).in("file_url", [percorso, cartella]).limit(1).maybeSingle();
        if (e2) throw e2;
        if (!allegato) {
          const { error: carica } = await supabase.storage.from(ATTACHMENTS_BUCKET).upload(percorso, origine.file, { contentType: mime });
          if (carica && String(carica.message).toLowerCase().indexOf("already exists") < 0) throw carica;
          // Riservato di proposito: dentro c'è anche il margine, e un ambito «margini» non esiste.
          // Chi non amministra ma lavora sul piano (vede i margini) lo archivia in «costi».
          const { error: registra } = await db.from("order_attachments").insert({ order_id: generaleId, file_name: origine.file.name, file_url: percorso, file_size: origine.file.size, file_type: mime, uploaded_by: user.id, visible_to_customer: false, access_scope: ambitoConsentito("riservato", permessi) });
          if (registra) throw new Error("Non riesco ad archiviare l'originale: nessuna voce importata. Riprova.", { cause: registra });
        }
      }
      const ids = await inserisciVociPiano(qc, destinazione, voci);
      return { versioneId: destinazione, ids };
    },
    onSuccess: ({ versioneId: id }) => {
      void invalida.versioni();
      void invalida.voci(id);
      void invalida.reale();
      void qc.invalidateQueries({ queryKey: ["order-attachments", generaleId] });
    },
    // If the draft was created but insertion failed, expose that recoverable draft on the next read.
    onError: () => { void invalida.versioni(); },
  });
}

/** Aggiunge voci in fondo alla versione (una nuova, o le righe incollate da Excel). */
export function useAggiungiVoci(generaleId: string, versioneId: string | null) {
  const qc = useQueryClient();
  const invalida = useInvalidaPiano(generaleId);
  return useMutation({
    mutationFn: async (nuove: VociDaImportare): Promise<string[]> => {
      if (!versioneId) throw new Error("Nessuna bozza aperta.");
      return inserisciVociPiano(qc, versioneId, nuove);
    },
    onSuccess: () => {
      void invalida.voci(versioneId);
      void invalida.reale();
    },
  });
}

/**
 * Il calendario rapido (lib/orders/generali/calendarioPiano): mese e durata a molte voci insieme.
 * Una richiesta per ogni coppia mese/durata — una per gruppo, una decina in tutto — non una per
 * voce. Se una parte non va (la versione nel frattempo approvata) lo si dice con i numeri: le
 * voci già scritte restano giuste, e rifarlo riscrive solo quelle che mancano.
 */
export function useCalendarioPiano(generaleId: string, versioneId: string | null) {
  const invalida = useInvalidaPiano(generaleId);
  return useMutation({
    mutationFn: async (modifiche: { id: string; mese: string; durataMesi: number }[]): Promise<number> => {
      if (!versioneId) throw new Error("Nessuna bozza aperta.");
      const gruppi = new Map<string, string[]>();
      for (const m of modifiche) {
        const k = `${m.mese}|${m.durataMesi}`;
        gruppi.set(k, [...(gruppi.get(k) ?? []), m.id]);
      }
      let fatte = 0;
      for (const [k, ids] of gruppi) {
        const [mese, durata] = k.split("|");
        for (let i = 0; i < ids.length; i += 200) {
          const { data, error } = await db
            .from("generale_piano_voci")
            .update({ mese: dataDaMese(mese), durata_mesi: Number(durata) })
            .eq("versione_id", versioneId)
            .in("id", ids.slice(i, i + 200))
            .select("id");
          if (error) throw error;
          fatte += (data ?? []).length;
        }
      }
      if (fatte < modifiche.length) {
        throw new Error(`Mesi messi a ${fatte} voci su ${modifiche.length}. Se la versione è stata approvata nel frattempo, apri una revisione.`);
      }
      return fatte;
    },
    onSettled: () => {
      void invalida.voci(versioneId);
      void invalida.reale();
      void invalida.versioni();
    },
  });
}

export function useEliminaVoce(generaleId: string, versioneId: string | null) {
  const invalida = useInvalidaPiano(generaleId);
  return useMutation({
    mutationFn: async (id: string) => {
      if (!versioneId) throw new Error("Seleziona una versione del piano.");
      const { error, count } = await db.from("generale_piano_voci").delete({ count: "exact" }).eq("versione_id", versioneId).eq("id", id);
      if (error) throw error;
      if (count === 0) throw new Error("La voce non si può eliminare: la versione è approvata.");
    },
    onSuccess: () => {
      void invalida.voci(versioneId);
      void invalida.reale();
    },
  });
}

/** Rifà la fotografia del mese in corso con i numeri di adesso. */
export function useFotografaOra(generaleId: string) {
  const invalida = useInvalidaPiano(generaleId);
  return useMutation({
    mutationFn: async () => {
      const { error } = await db.rpc("generale_piano_fotografa_ora", { p_generale_id: generaleId });
      if (error) throw error;
    },
    onSuccess: () => {
      void invalida.fotografie();
    },
  });
}

export function useCollegaVendite(generaleId: string, versioneId: string) {
  const invalida = useInvalidaPiano(generaleId);
  return useMutation({
    retry: false,
    mutationFn: async (righe: import("@/lib/orders/generali/collegaVendite").LinkVendita[]) => {
      const { error, data } = await db.rpc("generale_collega_vendite", {
        p_generale: generaleId, p_versione: versioneId, p_righe: righe,
      });
      if (error || data !== righe.length) throw error ?? new Error("Conferma non ricevuta");
    },
    onSettled: async () => {
      await Promise.all([invalida.voci(versioneId), invalida.reale(), invalida.versioni()]);
    },
  });
}
