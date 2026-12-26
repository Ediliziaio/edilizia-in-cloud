import { useNativeEmailAction } from "@/hooks/useNativeEmailAction";
/**
 * Le email che l'azienda ha spedito a una scheda: contatto o cliente.
 *
 * Il registro vero degli invii è `email_delivery_log` — il preventivo mandato a
 * firmare, la fattura, il promemoria dell'appuntamento, le email di una sequenza —
 * ed è chiuso al browser: si passa da `scheda_email_inviate`, che filtra per azienda,
 * controlla il permesso e aggancia per indirizzo (il registro non porta né il
 * contatto né il cliente).
 *
 * Ogni riga torna solo a chi ha il permesso della sua area: la fattura a chi ha
 * Fatturazione, il preventivo a chi ha Preventivi (anche se l'ha mandato un collega),
 * e il titolare le vede tutte. Il filtro è nel database, non qui.
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface InvioEmailScheda {
  id: string;
  inviata_il: string;
  destinatario: string | null;
  oggetto: string | null;
  stato: string | null;
  consegnata_il: string | null;
  aperta_il: string | null;
  errore: string | null;
  allegati: string[] | null;
  tipo_invio: string | null;
  /** Fatturazione, Preventivi, Commesse, Marketing, Appuntamenti, Assistenza. */
  area: string | null;
  /** Che cosa apre la riga: 'documento' | 'fattura_importata' | 'preventivo' | 'commessa'. */
  collegamento: string | null;
  collegamento_id: string | null;
  /** Da quale casella è uscita (no-reply delle notifiche, indirizzo dell'azienda…). */
  mittente: string | null;
}

export function useInviiEmailScheda(
  tipo: "contatto" | "cliente",
  id: string | null | undefined,
  attivo = true,
) {
  const canRead = useNativeEmailAction("email_documenti.3");
  const query = useQuery({
    queryKey: ["scheda-email-inviate", tipo, id],
    enabled: canRead && attivo && !!id,
    staleTime: 60_000,
    queryFn: async (): Promise<InvioEmailScheda[]> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any).rpc("scheda_email_inviate", {
        p_tipo: tipo,
        p_id: id,
        p_limite: 50,
      });
      // Fail-soft: se la funzione non c'è ancora o il permesso manca, la timeline
      // mostra tutto il resto invece di andare in errore.
      if (error) return [];
      return (data ?? []) as InvioEmailScheda[];
    },
  });
  return { ...query, data: canRead ? query.data : undefined };
}
