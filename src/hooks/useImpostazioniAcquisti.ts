import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { messaggioErrore } from "@/lib/messaggioErrore";

/**
 * Impostazioni → Acquisti e materiali (tabella company_acquisti_impostazioni,
 * migrazione 20281222180000). Senza riga valgono i predefiniti: validazione del
 * tecnico NON obbligatoria, 7 giorni di consegna, promemoria acceso.
 */
export interface ImpostazioniAcquisti {
  validazione_obbligatoria: boolean;
  giorni_consegna_predefiniti: number;
  promemoria_attivo: boolean;
  conferma_giorni_promemoria?: number;
  conferma_tolleranza_mm?: number;
}

export const IMPOSTAZIONI_ACQUISTI_PREDEFINITE: ImpostazioniAcquisti = {
  validazione_obbligatoria: false,
  giorni_consegna_predefiniti: 7,
  promemoria_attivo: true,
  conferma_giorni_promemoria: 3,
  conferma_tolleranza_mm: 5,
};

// La tabella è nuova e non è ancora nei tipi generati.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export const chiaveImpostazioniAcquisti = (companyId: string | undefined) => ["impostazioni-acquisti", companyId] as const;

export function useImpostazioniAcquisti() {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: chiaveImpostazioniAcquisti(companyId),
    enabled: !!companyId,
    staleTime: 60_000,
    queryFn: async (): Promise<ImpostazioniAcquisti> => {
      const { data, error } = await db
        .from("company_acquisti_impostazioni")
        .select("validazione_obbligatoria, giorni_consegna_predefiniti, promemoria_attivo, conferma_giorni_promemoria, conferma_tolleranza_mm")
        .eq("company_id", companyId)
        .maybeSingle();
      if (error) throw error;
      return { ...IMPOSTAZIONI_ACQUISTI_PREDEFINITE, ...(data ?? {}) };
    },
  });

  // Le funzioni SQL scrivono più campi insieme: chi salva manda solo quello che ha cambiato, il resto si prende
  // dai valori salvati nel momento in cui tocca a lui (uno alla volta, `scope`). Così due modifiche di fila non si
  // annullano, e un salvataggio fallito non viene riscritto di nascosto da quello dopo.
  const salva = useMutation({
    scope: { id: `acquisti-impostazioni-${companyId}` },
    mutationFn: async (cambi: Partial<ImpostazioniAcquisti>) => {
      const nuove: ImpostazioniAcquisti = {
        ...IMPOSTAZIONI_ACQUISTI_PREDEFINITE, ...qc.getQueryData<ImpostazioniAcquisti>(chiaveImpostazioniAcquisti(companyId)), ...cambi,
      };
      const { error } = await db.rpc("acquisti_impostazioni_salva", {
        p_company: companyId,
        p_validazione_obbligatoria: nuove.validazione_obbligatoria,
        p_giorni_consegna: nuove.giorni_consegna_predefiniti,
        p_promemoria: nuove.promemoria_attivo,
      });
      if (error) throw error;
      return nuove;
    },
    onSuccess: ({ validazione_obbligatoria, giorni_consegna_predefiniti, promemoria_attivo }) => {
      // Solo i tre campi scritti: quelli della conferma li salva l'altra funzione.
      qc.setQueryData(chiaveImpostazioniAcquisti(companyId), (prima: ImpostazioniAcquisti | undefined) => ({
        ...IMPOSTAZIONI_ACQUISTI_PREDEFINITE, ...prima, validazione_obbligatoria, giorni_consegna_predefiniti, promemoria_attivo,
      }));
      toast.success("Impostazioni degli acquisti salvate");
    },
    onError: (e: unknown) => {
      toast.error("Non riesco a salvare", { description: messaggioErrore(e) });
    },
  });

  const salvaConferma = useMutation({
    scope: { id: `acquisti-conferma-${companyId}` },
    mutationFn: async (cambi: { giorni?: number; tolleranza?: number }) => {
      const salvate = { ...IMPOSTAZIONI_ACQUISTI_PREDEFINITE, ...qc.getQueryData<ImpostazioniAcquisti>(chiaveImpostazioniAcquisti(companyId)) };
      const nuove = { giorni: salvate.conferma_giorni_promemoria ?? 3, tolleranza: salvate.conferma_tolleranza_mm ?? 5, ...cambi };
      const { error } = await db.rpc("acquisti_conferma_impostazioni_salva", {
        p_company: companyId, p_giorni: nuove.giorni, p_tolleranza: nuove.tolleranza,
      });
      if (error) throw new Error(error.message);
      return nuove;
    },
    onSuccess: (nuove) => {
      qc.setQueryData(chiaveImpostazioniAcquisti(companyId), (prima: ImpostazioniAcquisti | undefined) => ({
        ...IMPOSTAZIONI_ACQUISTI_PREDEFINITE, ...prima, conferma_giorni_promemoria: nuove.giorni, conferma_tolleranza_mm: nuove.tolleranza,
      }));
      toast.success("Impostazioni degli acquisti salvate");
    },
    onError: (e: unknown) => {
      toast.error("Non riesco a salvare", { description: messaggioErrore(e) });
    },
  });

  return {
    impostazioni: query.data ?? IMPOSTAZIONI_ACQUISTI_PREDEFINITE,
    isLoading: query.isLoading,
    isError: query.isError,
    refetch: query.refetch,
    salva,
    salvaConferma,
  };
}

/** Quanti dipendenti possono validare la distinta (l'amministratore può sempre). */
export function useQuantiValidatori() {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  return useQuery({
    queryKey: ["validatori-distinta", companyId],
    enabled: !!companyId,
    staleTime: 60_000,
    queryFn: async (): Promise<number | null> => {
      const { count, error } = await db
        .from("staff_permissions")
        .select("user_id", { count: "exact", head: true })
        .eq("company_id", companyId)
        .eq("can_validate_bom", true);
      return error ? null : (count ?? 0);
    },
  });
}

/**
 * Bolle dal telefono (12/11/2026, migrazione 20290313210000):
 *  · «ai_subito» (predefinito): la bolla fotografata va subito in lettura AI;
 *  · «solo_foto»: la bolla di chi non è ufficio resta «da leggere»; l'AI la avvia
 *    l'ufficio da «Documenti da registrare», o la compila a mano.
 * La regola la applica `ddt_documento_accoda`; il telefono la legge solo per
 * mostrare i testi giusti. Query a parte (con ripiego sul predefinito) così un
 * errore qui non spegne il resto delle impostazioni né la pagina del telefono.
 */
export type LetturaBolleTelefono = "ai_subito" | "solo_foto";

export const chiaveBolleTelefono = (companyId: string | null | undefined) => ["impostazioni-bolle-telefono", companyId] as const;

export function useLetturaBolleTelefono(companyId: string | null | undefined) {
  return useQuery({
    queryKey: chiaveBolleTelefono(companyId),
    enabled: !!companyId,
    staleTime: 60_000,
    queryFn: async (): Promise<LetturaBolleTelefono> => {
      const { data, error } = await db
        .from("company_acquisti_impostazioni")
        .select("bolle_telefono_lettura")
        .eq("company_id", companyId)
        .maybeSingle();
      if (error) return "ai_subito";
      return data?.bolle_telefono_lettura === "solo_foto" ? "solo_foto" : "ai_subito";
    },
  });
}

/**
 * La quadratura dello scadenzario: da quando suona, e se suona (30/11/2026,
 * migrazioni da 20290708400000 a 20290708600000).
 *
 * Uno scarto dello 0,7% su una distinta Ri.Ba. è arrotondamento, uno dell'8% è
 * un problema. Le due soglie vanno superate INSIEME sullo stesso addebito (la
 * percentuale sola grida sui piccoli, l'importo solo sui grandi), e
 * `quadratura_soglie` è l'unica fonte: la leggono questa pagina e il controllo
 * del canarino, così la pagina e l'email non dicono due cose diverse. A soglia
 * vuota vale quella di piattaforma.
 */
export interface SoglieQuadratura {
  attiva: boolean;
  /** Le soglie che valgono adesso (sue, oppure di piattaforma). */
  scarto_pct: number;
  scarto_euro: number;
  /** Ogni quante ore il promemoria, se non è sistemato (di piattaforma). */
  promemoria_ore: number;
  /** Quelle scritte da questa azienda: null = vale quella di piattaforma. */
  sua_pct: number | null;
  sua_euro: number | null;
}

export const chiaveSoglieQuadratura = (companyId: string | null | undefined) =>
  ["impostazioni-quadratura", companyId] as const;

export function useSoglieQuadratura(companyId: string | null | undefined) {
  return useQuery({
    queryKey: chiaveSoglieQuadratura(companyId),
    enabled: !!companyId,
    staleTime: 60_000,
    queryFn: async (): Promise<SoglieQuadratura> => {
      const { data, error } = await db.rpc("quadratura_soglie", { p_company_id: companyId });
      if (error) throw new Error(error.message);
      return data as SoglieQuadratura;
    },
  });
}

export function useSalvaSoglieQuadratura() {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const qc = useQueryClient();
  return useMutation({
    scope: { id: `acquisti-quadratura-${companyId}` },
    mutationFn: async (cambi: { attiva?: boolean; pct?: number | null; euro?: number | null }) => {
      const s = qc.getQueryData<SoglieQuadratura>(chiaveSoglieQuadratura(companyId));
      const nuove = { attiva: s?.attiva ?? true, pct: s?.sua_pct ?? null, euro: s?.sua_euro ?? null, ...cambi };
      const { data, error } = await db.rpc("quadratura_impostazioni_salva", {
        p_company: companyId,
        p_avvisi: nuove.attiva,
        p_scarto_pct: nuove.pct,
        p_scarto_euro: nuove.euro,
      });
      if (error) throw new Error(error.message);
      return data as SoglieQuadratura;
    },
    onSuccess: (soglie) => {
      qc.setQueryData(chiaveSoglieQuadratura(companyId), soglie);
      toast.success("Avvisi della quadratura salvati");
    },
    onError: (e: unknown) => {
      toast.error("Non riesco a salvare", { description: messaggioErrore(e) });
    },
  });
}

/**
 * Bolla e fattura che non tornano (L5, 07/12/2026): sotto quali scarti una differenza è
 * arrotondamento, e dopo quanti giorni una bolla senza fattura diventa «mai fatturata».
 * `discordanze_soglie` le restituisce già risolte (sue → piattaforma → 2% / 5 € / 60 giorni).
 */
export interface SoglieDiscordanze {
  scarto_pct: number;
  scarto_euro: number;
  attesa_giorni: number;
  /** Quelle scritte da questa azienda: null = vale quella di piattaforma. */
  sua_pct: number | null;
  sua_euro: number | null;
  sue_giorni: number | null;
}

export const chiaveSoglieDiscordanze = (companyId: string | null | undefined) =>
  ["impostazioni-discordanze", companyId] as const;

export function useSoglieDiscordanze(companyId: string | null | undefined) {
  return useQuery({
    queryKey: chiaveSoglieDiscordanze(companyId),
    enabled: !!companyId,
    staleTime: 60_000,
    queryFn: async (): Promise<SoglieDiscordanze> => {
      const { data, error } = await db.rpc("discordanze_soglie", { p_company: companyId });
      if (error) throw new Error(error.message);
      return data as SoglieDiscordanze;
    },
  });
}

export function useSalvaSoglieDiscordanze() {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const qc = useQueryClient();
  return useMutation({
    scope: { id: `acquisti-discordanze-${companyId}` },
    // La funzione scrive tutte e tre: null riporta quella di piattaforma.
    mutationFn: async (cambi: { pct?: number | null; euro?: number | null; giorni?: number | null }) => {
      const s = qc.getQueryData<SoglieDiscordanze>(chiaveSoglieDiscordanze(companyId));
      const nuove = { pct: s?.sua_pct ?? null, euro: s?.sua_euro ?? null, giorni: s?.sue_giorni ?? null, ...cambi };
      const { data, error } = await db.rpc("discordanze_impostazioni_salva", {
        p_company: companyId,
        p_scarto_pct: nuove.pct,
        p_scarto_euro: nuove.euro,
        p_attesa_giorni: nuove.giorni,
      });
      if (error) throw new Error(error.message);
      return data as SoglieDiscordanze;
    },
    onSuccess: (soglie) => {
      qc.setQueryData(chiaveSoglieDiscordanze(companyId), soglie);
      void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === "ddt-ricezione" && (q.queryKey[1] === "discordanze" || q.queryKey[1] === "non-fatturate") });
      toast.success("Soglie dei controlli bolla e fattura salvate");
    },
    onError: (e: unknown) => {
      toast.error("Non riesco a salvare", { description: messaggioErrore(e) });
    },
  });
}

export function useSalvaLetturaBolleTelefono() {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (modo: LetturaBolleTelefono) => {
      const { error } = await db.rpc("acquisti_bolle_telefono_salva", { p_company: companyId, p_modo: modo });
      if (error) throw new Error(error.message);
      return modo;
    },
    onSuccess: (modo) => {
      qc.setQueryData(chiaveBolleTelefono(companyId), modo);
      toast.success("Impostazioni degli acquisti salvate");
    },
    onError: (e: unknown) => {
      toast.error("Non riesco a salvare", { description: messaggioErrore(e) });
    },
  });
}

/**
 * Le fatture ricevute non ancora registrate a costo entrano nello scadenzario?
 * (30/11/2026, migrazioni 20290714100000 e 20290714100200.)
 *
 * Su chi registra i costi è esattamente quello che serve: una fattura arrivata
 * si vede subito, anche senza scadenza. Su chi NON li registra «senza costo»
 * non vuol dire «non pagata», e l'archivio importato da Fatture in Cloud
 * diventerebbe debito aperto: su Best Infissi 6.770 fatture per 8.045.554 €,
 * sei milioni dei quali di anni chiusi. Per questo nasce spento.
 */
export const chiaveFattureNelloScadenzario = (companyId: string | null | undefined) =>
  ["impostazioni-fatture-scadenzario", companyId] as const;

export function useFattureNelloScadenzario(companyId: string | null | undefined) {
  return useQuery({
    queryKey: chiaveFattureNelloScadenzario(companyId),
    enabled: !!companyId,
    staleTime: 60_000,
    queryFn: async (): Promise<boolean> => {
      const { data, error } = await db.rpc("scadenzario_fatture_non_registrate_stato", { p_company: companyId });
      if (error) throw new Error(error.message);
      return data === true;
    },
  });
}

export function useSalvaFattureNelloScadenzario() {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (attivo: boolean) => {
      const { error } = await db.rpc("scadenzario_fatture_impostazione_salva", {
        p_company: companyId, p_attivo: attivo,
      });
      if (error) throw new Error(error.message);
      return attivo;
    },
    onSuccess: (attivo) => {
      qc.setQueryData(chiaveFattureNelloScadenzario(companyId), attivo);
      qc.invalidateQueries({ queryKey: ["scadenzario"] });
      toast.success(attivo
        ? "Le fatture non registrate entrano nello scadenzario"
        : "Le fatture non registrate restano fuori dallo scadenzario");
    },
    onError: (e: unknown) => {
      toast.error("Non riesco a salvare", { description: messaggioErrore(e) });
    },
  });
}
