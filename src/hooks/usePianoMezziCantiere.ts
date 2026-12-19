import { loadCatalogPages } from "@/lib/listino/loadCatalogPages";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "./useEffectiveCompanyId";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import type { PianoMezzo, CostoPianoMezzo, SalvataggioPianoMezzo } from "@/lib/mezzi/pianoCantiere";
// Nuove tabelle: tipi locali fino alla rigenerazione del client generale.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
export function usePianoMezziCantiere(
  orderId: string,
  enabled: boolean,
  costi: boolean,
) {
  const companyId = useEffectiveCompanyId();
  const { user } = useAuth();
  const qc = useQueryClient();
  const key = ["mezzi-piani-cantiere", companyId, orderId, user?.id];
  const piani = useQuery({
    queryKey: key,
    enabled: enabled && !!companyId,
    queryFn: async (): Promise<PianoMezzo[]> => {
      return loadCatalogPages<PianoMezzo>((from, to) =>
        db
          .from("mezzi_piani_cantiere")
          .select("*")
          .eq("company_id", companyId)
          .eq("order_id", orderId)
          .order("dal")
          .order("id")
          .range(from, to),
      );
    },
  });
  const prezzi = useQuery({
    queryKey: [
      ...key,
      "costi",
      costi,
      (piani.data ?? [])
        .map((p) => p.id)
        .sort()
        .join(","),
    ],
    enabled: enabled && costi && !!piani.data?.length,
    queryFn: async (): Promise<Record<string, CostoPianoMezzo>> => {
      const data = await loadCatalogPages<
        CostoPianoMezzo & { piano_id: string; id: string }
      >((from, to) =>
        db
          .from("mezzi_piani_costi")
          .select("*,id:piano_id,piano:mezzi_piani_cantiere!inner(order_id)")
          .eq("company_id", companyId)
          .eq("piano.order_id", orderId)
          .order("piano_id")
          .range(from, to),
      );
      return Object.fromEntries(
        data.map((c: CostoPianoMezzo & { piano_id: string; id: string }) => [
          c.piano_id,
          c,
        ]),
      );
    },
  });
  const salva = useMutation({
    mutationFn: async (input: SalvataggioPianoMezzo) => {
      const { error } = await db.rpc(input.sottofase_id !== undefined ? "salva_mezzo_sottofase" : "salva_piano_mezzo_operativo", {
        p_dati: { ...input, order_id: orderId },
      });
      if (error) throw error;
    },
    onSuccess: (_data, input) => {
      void qc.invalidateQueries({
        queryKey: ["mezzi-piani-cantiere", companyId, orderId],
      });
      if (input.nuovo_noleggio || input.arrivato_oggi) void qc.invalidateQueries({ queryKey: ["mezzi"] });
      if (input.arrivato_oggi) void qc.invalidateQueries({ queryKey: ["commessa-mezzi-lavoro", orderId] });
      toast.success(input.arrivato_oggi ? "Arrivo registrato" : "Pianificazione salvata");
    },
    onError: (e: { message?: string; code?: string }) =>
      toast.error(e.code === "PGRST202" ? "Per salvare la pianificazione serve l’aggiornamento del database." : e.message || "Impossibile salvare la pianificazione"),
  });
  const chiudiRientro = useMutation({
    mutationFn: async (input: { pianoId?: string; allocazioneId?: string; quantita?: number; quantitaPresente?: number }) => {
      const parametri = { p_piano: input.pianoId ?? null, p_allocazione: input.allocazioneId ?? null };
      const { error } = input.quantita != null
        ? await db.rpc("registra_rientro_piano_mezzo", { ...parametri, p_quantita: input.quantita, p_presente: input.quantitaPresente })
        : await db.rpc("rientra_piano_mezzo", parametri);
      if (error) throw error;
    },
    onSuccess: (_data, input) => {
      void qc.invalidateQueries({ queryKey: ["mezzi"] });
      void qc.invalidateQueries({ queryKey: ["mezzi-piani-cantiere", companyId, orderId] });
      void qc.invalidateQueries({ queryKey: ["commessa-mezzi-lavoro", orderId] });
      toast.success(input.quantita != null && input.quantita !== input.quantitaPresente ? "Rientro parziale registrato"
        : input.pianoId ? "Rientro registrato e prenotazione conclusa" : "Rientro registrato");
    },
    onError: (e: { message?: string; code?: string }) => toast.error(
      e.code === "PGRST202" ? "Il rientro della prenotazione richiede l’aggiornamento del servizio. Nessuna modifica eseguita."
        : e.message || "Rientro non registrato: nessuna modifica eseguita",
    ),
  });
  return { piani, prezzi, salva, chiudiRientro, utentePiano: user?.id };
}
