/**
 * L'interruttore della registrazione automatica delle fatture ricevute, e la sua anteprima
 * (docs/automazioni-acquisti.md, lotto 7 del 30/11/2026).
 *
 * È un interruttore a parte da quello del collegamento automatico: collegare due documenti è
 * una cosa, far nascere una riga di costo in contabilità è un'altra, e il titolare la accende
 * dopo aver guardato l'anteprima.
 *
 * Lettura dal server (`azienda_registrazione_automatica`): spento se manca la riga o se la
 * lettura fallisce — nel dubbio non si registra niente. Scrittura su
 * `company_governance_settings.registrazione_automatica_fatture`, che la policy `cgs_write`
 * riserva all'amministratore dell'azienda.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import type { UltimoEsito } from "@/components/settings/automazioni/registroAutomatismi";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { ESITO_NON_LETTO, esito, senzaPermesso } from "@/components/settings/automazioni/esito";
import { messaggioErrore } from "@/lib/messaggioErrore";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

const chiave = (companyId: string | undefined) => ["registrazione-automatica", companyId] as const;
const chiaveAnteprima = (companyId: string | undefined) => ["registrazione-anteprima", companyId] as const;

/** Un motivo per cui alcune fatture non passerebbero il controllo, col loro peso. */
export interface MotivoNo {
  motivo: string;
  fatture: number;
  importo: number;
}

/** Una fattura che passerebbe, con la frase che spiega perché. */
export interface EsempioCerta {
  fattura_id: string;
  numero: string | null;
  data: string | null;
  cedente: string | null;
  imponibile: number | null;
  motivo: string | null;
}

export interface AnteprimaRegistrazione {
  interruttore_acceso: boolean;
  guardate: number;
  passerebbero: number;
  importo_passerebbero: number;
  restano_a_mano: number;
  non_guardate: number;
  motivi_no: MotivoNo[];
  esempi_certe: EsempioCerta[];
}

export function useRegistrazioneAutomatica(companyId: string | undefined) {
  return useQuery({
    queryKey: chiave(companyId),
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<boolean> => {
      if (!companyId) return false;
      const { data, error } = await db.rpc("azienda_registrazione_automatica", { p_company: companyId });
      // Chi legge `data` senza valore lo tratta come spento; la pagina delle impostazioni dice che non lo sa.
      if (error) throw error;
      return data === true;
    },
  });
}

export function useSalvaRegistrazioneAutomatica(companyId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (acceso: boolean) => {
      if (!companyId) throw new Error("Azienda non disponibile");
      const { error } = await db
        .from("company_governance_settings")
        .upsert(
          { company_id: companyId, registrazione_automatica_fatture: acceso, updated_at: new Date().toISOString() },
          { onConflict: "company_id" },
        );
      if (error) throw error;
    },
    onSuccess: (_d, acceso) => {
      toast.success(
        acceso
          ? "Registrazione automatica accesa: solo le fatture dove non c'è niente da decidere"
          : "Registrazione automatica spenta: le fatture le registri tu",
      );
      void qc.invalidateQueries({ queryKey: chiave(companyId) });
      void qc.invalidateQueries({ queryKey: chiaveAnteprima(companyId) });
    },
    onError: (e) => toast.error("Impostazione non salvata", { description: messaggioErrore(e) }),
  });
}

/**
 * L'anteprima: quante fatture non registrate passerebbero il controllo, e per le altre il motivo
 * del no. Non scrive niente, e non dipende dall'interruttore: si guarda prima di accenderlo.
 * `null` se la lettura fallisce (permesso, rete): la pagina lo dice e non inventa numeri.
 */
export function useAnteprimaRegistrazione(companyId: string | undefined, attiva = true) {
  return useQuery({
    queryKey: chiaveAnteprima(companyId),
    enabled: !!companyId && attiva,
    staleTime: 2 * 60 * 1000,
    queryFn: async (): Promise<AnteprimaRegistrazione | null> => {
      if (!companyId) return null;
      const { data, error } = await db.rpc("fatture_registrazione_anteprima", { p_company: companyId, p_limite: 3000 });
      if (senzaPermesso(error)) return null;
      if (error) throw error;
      return (data as AnteprimaRegistrazione | null) ?? null;
    },
  });
}

/** Il giro a lotti: registra le certe adesso (serve a recuperare le dimenticate). */
export function useRegistraLeCerte(companyId: string | undefined) {
  const qc = useQueryClient();
  const t = useT();
  return useMutation({
    mutationFn: async (limite: number) => {
      if (!companyId) throw new Error("Azienda non disponibile");
      const { data, error } = await db.rpc("fatture_registra_automatiche", { p_company: companyId, p_limite: limite });
      if (error) throw error;
      const righe = (data ?? []) as Array<{ esito: string }>;
      return { registrate: righe.filter((r) => r.esito === "registrata").length, guardate: righe.length };
    },
    onSuccess: ({ registrate, guardate }) => {
      toast.success(
        registrate === 0 ? t("Nessuna fattura era pronta da registrare da sola") : t("Fatture registrate: {n} su {guardate} guardate", { n: registrate, guardate }),
      );
      void qc.invalidateQueries({ queryKey: chiaveAnteprima(companyId) });
      for (const k of ["cosa-ha-fatto", "ultima-registrazione-automatica", "ultimo-collegamento", "acquisti-da-fare"])
        void qc.invalidateQueries({ queryKey: [k, companyId] });
      void qc.invalidateQueries({ queryKey: ["fatture-ricevute"] });
      void qc.invalidateQueries({ queryKey: ["misura-acquisti", companyId] });
    },
    onError: (e) => toast.error(t("Giro non eseguito"), { description: messaggioErrore(e) }),
  });
}

/** Disfa la registrazione di una fattura: cancella il costo e annulla la traccia, col motivo. */
export function useDisfaRegistrazione(companyId: string | undefined) {
  const qc = useQueryClient();
  const t = useT();
  return useMutation({
    mutationFn: async ({ fatturaId, motivo }: { fatturaId: string; motivo: string }) => {
      const { data, error } = await db.rpc("fattura_registrazione_disfa", { p_fattura: fatturaId, p_motivo: motivo });
      if (error) throw error;
      return data as { esito: string };
    },
    onSuccess: (r) => {
      toast.success(
        r?.esito === "disfatta" ? t("Registrazione disfatta: la fattura è tornata da registrare") : t("Questa fattura non aveva un costo registrato"),
      );
      // Il costo non c'è più: la sua lettura si toglie dalla memoria prima di aggiornare. Rileggerla
      // risponde «Costo non disponibile» e usciva un avviso di errore dopo un «Disfa» riuscito.
      qc.removeQueries({ queryKey: ["pagamento-costo"] });
      qc.removeQueries({ queryKey: ["pagamento-costo-banca"] });
      void qc.invalidateQueries({ queryKey: ["fattura-ricevuta-riepilogo"] });
      void qc.invalidateQueries({ queryKey: ["fatture-ricevute"] });
      void qc.invalidateQueries({ queryKey: chiaveAnteprima(companyId) });
      for (const k of ["cosa-ha-fatto", "ultima-registrazione-automatica", "ultimo-collegamento", "acquisti-da-fare"])
        void qc.invalidateQueries({ queryKey: [k, companyId] });
    },
    onError: (e) => toast.error(t("Registrazione non disfatta"), { description: messaggioErrore(e) }),
  });
}

/**
 * L'ultimo esito per la riga delle impostazioni: quante passerebbero (se è spenta) oppure
 * l'ultima registrazione fatta da sola (se è accesa).
 */
export function testoUltimaRegistrazione(
  acceso: boolean,
  anteprima: AnteprimaRegistrazione | null | undefined,
  ultima: { updated_at: string; stato: string } | null,
): UltimoEsito | null {
  if (!acceso) {
    if (!anteprima) return null;
    const { guardate, passerebbero: n } = anteprima;
    if (guardate === 0) return esito("neutro", null, "Non ci sono fatture da registrare");
    if (n === 0) return esito("neutro", null, "Nessuna delle {guardate} fatture da registrare passerebbe il controllo: guarda i motivi", { guardate });
    return esito("attenzione", null, "{n} delle {guardate} fatture da registrare passerebbero il controllo", { n, guardate });
  }
  if (!ultima) return esito("neutro", null, "Accesa, nessuna fattura registrata da sola per ora");
  if (ultima.stato === "annullato" || ultima.stato === "rifiutato")
    return esito("neutro", ultima.updated_at, "Ultima registrazione automatica disfatta da una persona");
  return esito("ok", ultima.updated_at, "Ultima fattura registrata da sola");
}

export function useUltimaRegistrazioneAutomatica(companyId: string): UltimoEsito | null | undefined {
  const { data: acceso = false, isError } = useRegistrazioneAutomatica(companyId);
  const { data: anteprima, isError: anteprimaNonLetta } = useAnteprimaRegistrazione(companyId, !acceso);
  const { data, isError: nonLetta } = useQuery({
    queryKey: ["ultima-registrazione-automatica", companyId, acceso],
    enabled: !!companyId && acceso,
    staleTime: 60 * 1000,
    queryFn: async () => {
      const { data: r, error } = await db
        .from("acquisti_collegamenti")
        .select("stato, updated_at")
        .eq("company_id", companyId)
        .eq("regola", "registrazione_automatica")
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (senzaPermesso(error)) return null;
      if (error) throw error;
      return (r as { stato: string; updated_at: string } | null) ?? null;
    },
  });
  // Senza sapere se è accesa, non si racconta un esito da spenta.
  if (isError) return ESITO_NON_LETTO;
  if (!acceso && !anteprima && anteprimaNonLetta) return ESITO_NON_LETTO;
  if (acceso && nonLetta && data === undefined) return ESITO_NON_LETTO;
  return testoUltimaRegistrazione(acceso, anteprima, data ?? null);
}
