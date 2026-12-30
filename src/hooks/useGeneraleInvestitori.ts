// src/hooks/useGeneraleInvestitori.ts
// Fonti e investitori della commessa generale: letture, salvataggi e invio del rendiconto.
// I conti stanno in investitoriConti.ts; i numeri dell'operazione vengono dal piano
// economico (useGeneralePianoNumeri), con le stesse chiavi di cache.
import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { MOVIMENTO_PREVISTO, movimentoPrevisto, notaMovimento } from "@/lib/orders/generali/movimentiFonti";
import { loadCatalogPages } from "@/lib/listino/loadCatalogPages";
import type { RiepilogoGenerale } from "@/lib/orders/commesseGenerali";
import { useGeneralePianoNumeri } from "@/hooks/useGeneralePiano";
import { numeriPerInvestitori } from "@/lib/orders/generali/pianoConti";
import {
  calcolaInvestitori, numeriDalPiano,
  type FormaDebito, type Fonte, type Movimento, type PianoRimborso, type TipoFonte, type TipoMovimento,
} from "@/lib/orders/generali/investitoriConti";
import {
  COLONNE_FONTE, COLONNE_MOVIMENTO, COLONNE_RENDICONTO, contaVendite, leggiFonti, leggiMovimenti, leggiRendiconti,
  type RendicontoInviato, type VenditeUnita,
} from "@/lib/orders/generali/investitoriLettura";

// Tabelle nuove, non ancora nei tipi generati: cast localizzato.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export const chiaviInvestitori = {
  fonti: (generaleId: string | undefined) => ["generale-fonti", generaleId] as const,
  movimenti: (generaleId: string | undefined) => ["generale-fonti-movimenti", generaleId] as const,
  rendiconti: (generaleId: string | undefined) => ["generale-rendiconti", generaleId] as const,
  vendite: (generaleId: string | undefined) => ["generale-investitori-vendite", generaleId] as const,
};

/** Il messaggio del database se è scritto per chi usa l'app; altrimenti uno generico. */
export function messaggioInvestitori(e: unknown, cosa: string): string {
  const err = e as { code?: string; message?: string } | null;
  if (err?.code === "22023" || err?.code === "P0002") return err.message ?? `Non è stato possibile salvare ${cosa}.`;
  if (err?.code === "42501") return "Non hai il permesso di modificare gli investitori di questa commessa.";
  if (err?.code === "23514") return `Un valore di ${cosa} non è accettato: controlla importi, percentuali e date.`;
  if (e instanceof Error && !("code" in e)) return e.message;
  return `Non è stato possibile salvare ${cosa}. Riprova tra poco.`;
}

export function useFontiGenerale(generaleId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: chiaviInvestitori.fonti(generaleId),
    enabled: !!generaleId && enabled,
    staleTime: 30_000,
    queryFn: async (): Promise<Fonte[]> => {
      const data = await loadCatalogPages<Record<string, unknown> & { id: string }>((da, a) => db
        .from("generale_fonti")
        .select(COLONNE_FONTE)
        .eq("generale_id", generaleId!)
        .order("ordine", { ascending: true })
        .order("created_at", { ascending: true })
        .order("id")
        .range(da, a));
      return leggiFonti(data);
    },
  });
}

export function useMovimentiFonti(generaleId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: chiaviInvestitori.movimenti(generaleId),
    enabled: !!generaleId && enabled,
    staleTime: 30_000,
    queryFn: async (): Promise<Movimento[]> => {
      const data = await loadCatalogPages<Record<string, unknown> & { id: string }>((da, a) => db
        .from("generale_fonti_movimenti")
        .select(COLONNE_MOVIMENTO)
        .eq("generale_id", generaleId!)
        .order("data", { ascending: true })
        .order("id")
        .range(da, a));
      return leggiMovimenti(data);
    },
  });
}

export function useRendicontiInviati(generaleId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: chiaviInvestitori.rendiconti(generaleId),
    enabled: !!generaleId && enabled,
    staleTime: 30_000,
    queryFn: async (): Promise<RendicontoInviato[]> => {
      const data = await loadCatalogPages<Record<string, unknown> & { id: string }>((da, a) => db
        .from("generale_rendiconti")
        .select(COLONNE_RENDICONTO)
        .eq("generale_id", generaleId!)
        .order("created_at", { ascending: false })
        .order("id")
        .range(da, a));
      return leggiRendiconti(data);
    },
  });
}

/** Le unità per stato di vendita (modulo Unità e vendite). Tabella assente o non leggibile: null, senza errori. */
export function useVenditeGenerale(generaleId: string | undefined, figlieIds: string[], enabled = true) {
  const chiave = [...figlieIds].sort().join(",");
  return useQuery({
    queryKey: [...chiaviInvestitori.vendite(generaleId), chiave],
    enabled: !!generaleId && enabled && figlieIds.length > 0,
    staleTime: 5 * 60_000,
    meta: { silent: true },
    queryFn: async (): Promise<VenditeUnita | null> => {
      try {
        const { data, error } = await db.from("unita_immobiliari").select("order_id, stato_vendita, divisa_il").in("order_id", figlieIds).limit(2000);
        if (error) return null;
        return contaVendite(data, figlieIds);
      } catch {
        return null;
      }
    },
  });
}

const oggiIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/**
 * Tutto il modulo in una chiamata: fonti, movimenti, numeri del piano e conti.
 * Vuoto (e nessuna lettura) senza il permesso sui margini.
 */
export function useGeneraleInvestitori(riepilogo: RiepilogoGenerale | undefined, opzioni: { enabled?: boolean; versioneId?: string | null } = {}) {
  const generaleId = riepilogo?.generale.id;
  const attivo = (opzioni.enabled ?? true) && !!riepilogo?.permessi.margini;
  const fonti = useFontiGenerale(generaleId, attivo);
  const movimenti = useMovimentiFonti(generaleId, attivo);
  // Una versione del piano chiesta per nome (il rendiconto può stamparne una precedente).
  const piano = useGeneralePianoNumeri(riepilogo, { enabled: attivo, versioneId: opzioni.versioneId ?? null });
  const oggi = oggiIso();

  const numeriPiano = useMemo(() => (piano.piano && piano.piano.calendarioCompleto !== false ? numeriPerInvestitori(piano.piano) : null), [piano.piano]);
  const numeri = useMemo(
    () => (piano.piano && numeriPiano ? numeriDalPiano(numeriPiano, piano.piano.confronto.costi) : null),
    [piano.piano, numeriPiano],
  );
  const elencoFonti = Array.isArray(fonti.data) ? fonti.data : [];
  const elencoMovimenti = Array.isArray(movimenti.data) ? movimenti.data : [];
  const conti = useMemo(
    () => calcolaInvestitori({ fonti: elencoFonti, movimenti: elencoMovimenti, numeri, oggi }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fonti.data, movimenti.data, numeri, oggi],
  );

  return {
    fonti: elencoFonti,
    movimenti: elencoMovimenti,
    numeriPiano,
    numeri,
    conti,
    oggi,
    aggiornamentoControlli: fonti.isFetching || movimenti.isFetching || fonti.isPaused || movimenti.isPaused || piano.aggiornamentoControlli,
    controlloPiano: piano,
    verifichePiano: [
      ...(piano.riscontro?.dubbi ?? []).map(t => "Variante · verificare attribuzione di " + t),
      ...(piano.piano?.avvisiDate?.some(a => !a.startsWith("Verifica documenti")) ? ["Cassa · completare date dei pagamenti e delle rate"] : []),
      ...(piano.riscontro?.extra?.daCollegare ? ["Varianti · completare i collegamenti al piano"] : []),
    ],
    pianoVuoto: piano.vuoto,
    versioni: piano.versioni,
    versionePiano: piano.inVista,
    pianoInBozza: piano.inVista?.stato === "bozza",
    isLoading: fonti.isLoading || movimenti.isLoading || piano.isLoading,
    isError: fonti.isError || movimenti.isError,
    refetch: () => {
      void fonti.refetch();
      void movimenti.refetch();
    },
  };
}

// ── Salvataggi ─────────────────────────────────────────────────────────────

export interface FonteDaSalvare {
  assicurato?: boolean | null;
  garanzia?: string | null;
  scadenzaPolizza?: string | null;
  id?: string;
  tipo: TipoFonte;
  nome: string;
  soggetto: "persona" | "societa";
  clienteId: string | null;
  email: string | null;
  impegno: number;
  quotaUtilePct: number | null;
  tassoPct: number | null;
  dataInizio: string | null;
  scadenza: string | null;
  nota: string | null;
  forma: FormaDebito | null;
  speseIniziali: number;
  rimborso: PianoRimborso;
  ammortamentoDal: string | null;
}

const fontePerDb = (f: FonteDaSalvare) => ({
  tipo: f.tipo,
  assicurato: f.assicurato,
  garanzia: f.garanzia,
  scadenza_polizza: f.scadenzaPolizza,
  nome: f.nome.trim().slice(0, 200),
  soggetto: f.soggetto,
  cliente_id: f.clienteId,
  email: f.email?.trim() || null,
  impegno: Math.max(0, Math.round(f.impegno * 100) / 100),
  quota_utile_pct: f.quotaUtilePct,
  tasso_pct: f.tassoPct,
  data_inizio: f.dataInizio || null,
  scadenza: f.scadenza || null,
  nota: f.nota?.trim() || null,
  forma: f.forma,
  spese_iniziali: Math.max(0, Math.round(f.speseIniziali * 100) / 100),
  rimborso: f.rimborso,
  ammortamento_dal: f.ammortamentoDal || null,
});

function useInvalida(generaleId: string) {
  const qc = useQueryClient();
  return {
    fonti: () => qc.invalidateQueries({ queryKey: chiaviInvestitori.fonti(generaleId) }),
    movimenti: () => qc.invalidateQueries({ queryKey: chiaviInvestitori.movimenti(generaleId) }),
    rendiconti: () => qc.invalidateQueries({ queryKey: chiaviInvestitori.rendiconti(generaleId) }),
  };
}

export function useSalvaFonte(generaleId: string) {
  const invalida = useInvalida(generaleId);
  return useMutation({
    mutationFn: async (f: FonteDaSalvare) => {
      const riga = fontePerDb(f);
      if (f.id) {
        const { error } = await db.from("generale_fonti").update(riga).eq("generale_id", generaleId).eq("id", f.id).select("id").single();
        if (error) throw error;
        return f.id;
      }
      // company_id lo riscrive il trigger dalla generale; serve solo a passare il NOT NULL.
      const { data: g } = await db.from("commesse_generali").select("company_id").eq("order_id", generaleId).maybeSingle();
      const { data, error } = await db
        .from("generale_fonti")
        .insert({ ...riga, generale_id: generaleId, company_id: g?.company_id })
        .select("id")
        .single();
      if (error) throw error;
      return data.id as string;
    },
    onSuccess: () => void invalida.fonti(),
  });
}

export function useEliminaFonte(generaleId: string) {
  const invalida = useInvalida(generaleId);
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("generale_fonti").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      void invalida.fonti();
      void invalida.movimenti();
    },
  });
}

export interface MovimentoDaSalvare { id: string; fonteId: string; tipo: TipoMovimento; data: string; importo: number; nota: string | null; unitaId?: string | null }

export function useAggiungiMovimento(generaleId: string) {
  const invalida = useInvalida(generaleId);
  return useMutation({
    mutationFn: async (m: MovimentoDaSalvare) => {
      const { data: g, error: erroreGenerale } = await db.from("commesse_generali").select("company_id").eq("order_id", generaleId).single();
      if (erroreGenerale) throw erroreGenerale;
      const riga = {
        id: m.id,
        fonte_id: m.fonteId,
        generale_id: generaleId,
        company_id: g.company_id,
        tipo: m.tipo,
        data: m.data,
        importo: Math.round(m.importo * 100) / 100,
        nota: m.data > oggiIso() ? `${MOVIMENTO_PREVISTO} ${notaMovimento(m.nota)}`.trim() : m.nota?.trim() || null,
        unita_id: m.unitaId ?? null,
      };
      const tabella = "generale_fonti_movimenti";
      const { error } = await db.from(tabella).insert(riga);
      if (!error) return;
      if (error.code !== "23505") throw error;
      // Risposta persa o doppio clic. Un movimento già registrato non va mai sovrascritto.
      const { data: salvato, error: lettura } = await db.from(tabella)
        .select("id,company_id,generale_id,fonte_id,tipo,data,importo,nota,unita_id")
        .eq("company_id", g.company_id).eq("generale_id", generaleId).eq("id", m.id).maybeSingle();
      if (lettura) throw lettura;
      if (!salvato || Object.entries(riga).some(([k, v]) => salvato[k] !== v)) {
        await invalida.movimenti();
        throw new Error("Il movimento risulta già registrato con dati diversi. Controlla il registro prima di procedere.");
      }
    },
    onSuccess: () => void invalida.movimenti(),
  });
}

export function useEliminaMovimento(generaleId: string) {
  const invalida = useInvalida(generaleId);
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("generale_fonti_movimenti").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => void invalida.movimenti(),
  });
}

export type AzioneMovimentoPrevisto = "conferma" | "riprogramma";

export function useAggiornaMovimentoPrevisto(generaleId: string) {
  const invalida = useInvalida(generaleId);
  return useMutation({
    meta: { silent: true },
    mutationFn: async ({ movimento, data, azione }: { movimento: Movimento; data: string; azione: AzioneMovimentoPrevisto }) => {
      const oggi = oggiIso();
      const riprogramma = azione === "riprogramma";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || (riprogramma ? data < oggi : data > oggi)) {
        throw new Error(riprogramma ? "Scegli una nuova data a partire da oggi." : "Scegli la data effettiva, entro oggi.");
      }
      if (!movimentoPrevisto(movimento, oggi)) throw new Error("Il movimento risulta già effettuato.");
      if (riprogramma && data === movimento.data) throw new Error("Scegli una data diversa da quella già prevista.");
      let nota = movimento.nota;
      if (!riprogramma) nota = `${notaMovimento(nota)} Movimento confermato come effettuato il ${oggi}.`.trim();
      else if (!nota?.includes(MOVIMENTO_PREVISTO)) nota = `${MOVIMENTO_PREVISTO} ${notaMovimento(nota)}`.trim();
      const query = db.from("generale_fonti_movimenti").update({ data, nota })
        .eq("id", movimento.id).eq("generale_id", generaleId).eq("data", movimento.data);
      const { data: aggiornato, error } = await (movimento.nota === null ? query.is("nota", null) : query.eq("nota", movimento.nota))
        .select("id").maybeSingle();
      if (error) throw error;
      if (!aggiornato) throw new Error("Il movimento è cambiato. Aggiorna il registro e riprova.");
    },
    onSettled: () => invalida.movimenti(),
  });
}

export interface InvioRendiconto {
  fonteId: string;
  /** true = niente email: il PDF scaricato resta nello storico (stato «scaricato»). */
  archivia?: boolean;
  to: string;
  subject: string;
  message: string;
  filename: string;
  pdf: Blob;
  numeri: unknown;
}

async function base64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Manda il rendiconto all'investitore (edge function generale-rendiconto-invia) e aggiorna lo storico. */
export function useInviaRendiconto(generaleId: string) {
  const invalida = useInvalida(generaleId);
  return useMutation({
    mutationFn: async (r: InvioRendiconto) => {
      const { data, error } = await supabase.functions.invoke("generale-rendiconto-invia", {
        body: {
          fonte_id: r.fonteId,
          to: r.to,
          subject: r.subject,
          message: r.message,
          filename: r.filename,
          pdf_base64: await base64(r.pdf),
          numeri: r.numeri,
          archivia: r.archivia === true,
        },
      });
      if (error) {
        // Il messaggio scritto dalla funzione sta nel corpo della risposta.
        const ctx = (error as { context?: Response }).context;
        const corpo = ctx && typeof ctx.json === "function" ? await ctx.json().catch((): null => null) : null;
        throw new Error((corpo as { error?: string } | null)?.error ?? (r.archivia ? "Non salvato nello storico." : "Invio non riuscito. Riprova tra poco."));
      }
      return data as { id: string };
    },
    onSettled: () => void invalida.rendiconti(),
  });
}

/** Un link temporaneo per riaprire il PDF di un rendiconto; con `scarica`, il browser lo salva col suo nome. */
export async function linkPdfRendiconto(path: string, scarica: string | false = false): Promise<string> {
  const { data, error } = await supabase.storage.from("generale-rendiconti").createSignedUrl(path, 300, scarica ? { download: scarica } : undefined);
  if (error || !data?.signedUrl) throw error ?? new Error("PDF non trovato");
  return data.signedUrl;
}
