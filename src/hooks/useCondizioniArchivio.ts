/**
 * L'archivio delle condizioni contrattuali: lettura e scrittura (07/11/2026).
 *
 * Le clausole sono i mattoni, i modelli i muri. Un modello ha un ambito (a chi va il documento) e, per
 * ambito, uno solo può essere il predefinito: è quello che il sistema pesca da solo.
 *
 * Ogni salvataggio di un modello alza la versione e ne conserva la fotografia: lo fa il database, non qui.
 * Finché le tabelle non esistono (migrazioni 20281219100000 e 20281219110000) la lettura non rompe niente
 * e la sezione resta vuota.
 */
import { dimenticaArchivioLetto } from "@/lib/condizioni/archivioNelModello";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { leggiCondizioniPreventivo } from "@/lib/condizioni/letturaPreventivo";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import type { AmbitoCondizioni, Clausola, ModelloCondizioni } from "@/lib/condizioni/archivio";

// Le tabelle non sono nei tipi generati finché non si rigenerano: si passa dal client non tipizzato.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export interface ClausolaArchivio {
  id: string;
  company_id: string;
  categoria: string | null;
  titolo: string;
  testo: string;
  vessatoria: boolean;
  attiva: boolean;
  ordine: number;
}

/** Le tabelle non ci sono ancora: è diverso da «non riesco a leggerle adesso». */
const tabellaMancante = (e: { code?: string } | null): boolean => !!e && ["42P01", "PGRST205"].includes(String(e.code));
const funzioneMancante = (e: { code?: string } | null): boolean => !!e && ["PGRST202", "42883"].includes(String(e.code));

const CHIAVE_CLAUSOLE = (azienda: string | undefined) => ["condizioni-clausole", azienda] as const;
const CHIAVE_MODELLI = (azienda: string | undefined) => ["condizioni-modelli", azienda] as const;

/** `abilitato`: chi lo mostra solo dentro una finestra lo chiede quando la finestra serve. */
export function useCondizioniArchivio(abilitato = true) {
  const { effectiveCompany } = useAuth();
  const azienda = effectiveCompany?.id;
  const qc = useQueryClient();
  const aggiorna = (): void => {
    void qc.invalidateQueries({ queryKey: CHIAVE_CLAUSOLE(azienda) });
    void qc.invalidateQueries({ queryKey: CHIAVE_MODELLI(azienda) });
    void qc.invalidateQueries({ queryKey: ["condizioni-documento", azienda] });
    void qc.invalidateQueries({ queryKey: ["condizioni-versioni"] });
    void qc.invalidateQueries({ queryKey: ["condizioni-usi", azienda] });
    void qc.invalidateQueries({ queryKey: ["contratto-sub-archivio", azienda] });
    // Il PDF dei preventivi aperti rilegge l'archivio al prossimo giro, senza aspettare il minuto.
    dimenticaArchivioLetto();
  };
  const errore = (e: unknown): void => { toast.error(e instanceof Error && e.message ? e.message : "Non salvato: riprova."); };

  const clausole = useQuery({
    queryKey: CHIAVE_CLAUSOLE(azienda),
    enabled: !!azienda && abilitato,
    staleTime: 60_000,
    retry: false,
    queryFn: async (): Promise<{ disponibile: boolean; righe: ClausolaArchivio[] }> => {
      const { data, error } = await db.from("condizioni_clausole")
        .select("id, company_id, categoria, titolo, testo, vessatoria, attiva, ordine")
        .eq("company_id", azienda).order("ordine").order("titolo").limit(1000);
      if (tabellaMancante(error)) return { disponibile: false, righe: [] };
      if (error) throw new Error(error.message);
      return { disponibile: true, righe: (data ?? []) as ClausolaArchivio[] };
    },
  });

  const modelli = useQuery({
    queryKey: CHIAVE_MODELLI(azienda),
    enabled: !!azienda && abilitato,
    staleTime: 60_000,
    retry: false,
    queryFn: async (): Promise<{ disponibile: boolean; righe: ModelloCondizioni[] }> => {
      const { data, error } = await db.from("condizioni_modelli")
        .select("id, nome, ambito, predefinito, attivo, versione, clausole, note")
        .eq("company_id", azienda).order("ambito").order("nome").limit(500);
      if (tabellaMancante(error)) return { disponibile: false, righe: [] };
      if (error) throw new Error(error.message);
      if (data?.length) return { disponibile: true, righe: data as ModelloCondizioni[] };
      // Zero righe può voler dire «non hai il permesso sull'archivio»: chi fa preventivi legge almeno i suoi.
      const perPreventivi = await leggiCondizioniPreventivo(azienda!).catch((): null => null);
      return { disponibile: true, righe: perPreventivi?.modelli ?? [] };
    },
  });

  const salvaClausola = useMutation({
    mutationFn: async (c: Partial<ClausolaArchivio> & { titolo: string; testo: string }) => {
      const riga = { company_id: azienda, categoria: c.categoria ?? null, titolo: c.titolo.trim(), testo: c.testo,
        vessatoria: !!c.vessatoria, attiva: c.attiva ?? true, ordine: c.ordine ?? 0 };
      const { error } = c.id
        ? await db.from("condizioni_clausole").update({ ...riga, updated_at: new Date().toISOString() }).eq("id", c.id)
        : await db.from("condizioni_clausole").insert(riga);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => { toast.success("Clausola salvata"); aggiorna(); },
    onError: errore,
  });

  /** Le clausole di base, tutte in un colpo: un avviso solo, non sette. */
  const clausoleDiPartenza = useMutation({
    mutationFn: async (righe: ReadonlyArray<{ titolo: string; testo: string; vessatoria?: boolean; categoria?: string }>) => {
      const { error } = await db.from("condizioni_clausole").insert(righe.map((c, i) => ({
        company_id: azienda, categoria: c.categoria ?? null, titolo: c.titolo, testo: c.testo,
        vessatoria: !!c.vessatoria, attiva: true, ordine: i,
      })));
      if (error) throw new Error(error.message);
    },
    onSuccess: () => { toast.success("Clausole di base aggiunte: rileggile e adattale"); aggiorna(); },
    onError: errore,
  });

  const eliminaClausola = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("condizioni_clausole").delete().eq("id", id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => { toast.success("Clausola eliminata"); aggiorna(); },
    onError: errore,
  });

  const salvaModello = useMutation({
    mutationFn: async (m: { id?: string; nome: string; ambito: AmbitoCondizioni; clausole: Clausola[]; predefinito?: boolean; note?: string | null; versioneAttesa?: number | null }) => {
      // Una transazione sola nel database: prima erano due scritture, e se la seconda falliva l'azienda restava
      // senza predefinito.
      const { data, error } = await db.rpc("condizioni_salva_modello", {
        p_company: azienda, p_id: m.id ?? null, p_nome: m.nome.trim(), p_ambito: m.ambito, p_clausole: m.clausole,
        p_predefinito: !!m.predefinito, p_note: m.note ?? null, p_versione_attesa: m.versioneAttesa ?? null,
      });
      if (funzioneMancante(error)) throw new Error("Il salvataggio si sta aggiornando: riprova tra qualche minuto.");
      if (error) throw Object.assign(new Error(error.message), { code: error.code });
      // Restituisce il modello salvato: chi lo crea da un preventivatore lo associa subito.
      return data as { id: string; nome: string; versione: number };
    },
    onSuccess: () => { toast.success("Modello salvato"); aggiorna(); },
    // Il conflitto con un collega lo racconta l'editor, che sa cosa proporre.
    onError: (e: unknown) => { if ((e as { code?: string }).code === "EC409") aggiorna(); else errore(e); },
  });

  const eliminaModello = useMutation({
    mutationFn: async (id: string) => {
      // Non si cancella: si archivia, così i documenti che lo citano continuano a raccontarsi.
      const { error } = await db.from("condizioni_modelli").update({ attivo: false, predefinito: false }).eq("id", id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => { toast.success("Modello archiviato"); aggiorna(); },
    onError: errore,
  });

  const riattivaModello = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("condizioni_modelli").update({ attivo: true }).eq("id", id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => { toast.success("Modello ripristinato"); aggiorna(); },
    onError: errore,
  });

  return {
    /** La lettura è fallita (rete, permessi): non vuol dire che l'archivio sia vuoto. */
    errore: clausole.isError || modelli.isError,
    riattivaModello,
    disponibile: clausole.data?.disponibile !== false && modelli.data?.disponibile !== false,
    inCaricamento: clausole.isLoading || modelli.isLoading,
    clausole: clausole.data?.righe ?? [],
    modelli: modelli.data?.righe ?? [],
    riprova: () => Promise.all([clausole.refetch(), modelli.refetch()]),
    salvaClausola, clausoleDiPartenza, eliminaClausola, salvaModello, eliminaModello,
  };
}
