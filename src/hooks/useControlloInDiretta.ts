/**
 * Rapportini e Rendiconti si aggiornano da soli (28/12/2026): un documento che arriva dal telefono, o che un collega
 * approva, corregge o riapre, entra ed esce dall'elenco senza ricaricare. Un ascolto solo per azienda: ogni scrittura su
 * rapportini e rendiconti tocca la riga della commessa in `commessa_campo_sync`, e quella è già pubblicata.
 */
import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { createCommessaRefresh } from "@/lib/orders/createCommessaRefresh";
import { logger } from "@/utils/logger";

let numero = 0;

/** `pausa`: durante un lotto ogni approvazione è una scrittura nostra; si rilegge una volta sola, alla fine. */
export function useControlloInDiretta(companyId: string | null | undefined, pausa = false) {
  const qc = useQueryClient();
  const fermo = useRef(pausa);
  useEffect(() => { fermo.current = pausa; }, [pausa]);
  useEffect(() => {
    if (!companyId) return;
    const refresh = createCommessaRefresh(async () => {
      if (fermo.current) return;
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["commesse-rapportini", companyId] }),
        qc.invalidateQueries({ queryKey: ["rendiconti-azienda", companyId] }),
      ]);
    });
    let canale: ReturnType<typeof supabase.channel> | undefined;
    let iscritto = false;
    try {
      canale = supabase.channel(`controllo-documenti-${companyId}-${++numero}`);
      canale.on("postgres_changes", { event: "*", schema: "public", table: "commessa_campo_sync", filter: `company_id=eq.${companyId}` }, () => refresh.request())
        .subscribe((stato, errore) => {
          // Dopo una caduta della linea si recupera quello che è passato nel frattempo.
          if (stato === "SUBSCRIBED") { if (iscritto) refresh.request(); iscritto = true; }
          if (errore) logger.warn("Aggiornamento in diretta dei documenti non disponibile", { stato });
        });
    } catch (errore) {
      logger.warn("Aggiornamento in diretta dei documenti non disponibile", { errore });
    }
    return () => { refresh.dispose(); if (canale) void supabase.removeChannel(canale); };
  }, [qc, companyId]);
}
