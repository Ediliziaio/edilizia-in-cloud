import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import type { HrProfilo } from "@/types/hr";
import { toast } from "sonner";
import { messaggioErroreProfilo } from "@/lib/hr/erroreProfilo";

export function useCreateHrProfilo() {
  const companyId = useEffectiveCompanyId();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: Partial<HrProfilo> & { wa_iniziale?: string }) => {
      if (!companyId) throw new Error("companyId required");

      const { data: creato, error } = await supabase
        .from("hr_profili")
        .insert({
          company_id: companyId,
          nome: data.nome || "",
          cognome: data.cognome || "",
          tipo_contratto: data.tipo_contratto || null,
          orario_tipo: data.orario_tipo || null,
          ore_settimanali: data.ore_settimanali ?? null,
          ore_giornaliere: data.ore_giornaliere ?? null,
          giorni_lavorativi: data.giorni_lavorativi ?? [],
          attivo: data.attivo ?? true,
          mansione: data.mansione,
          mansione_id: data.mansione_id ?? null,
          reparto: data.reparto,
          responsabile_id: data.responsabile_id || null,
          sede_id: data.sede_id || null,
          codice_fiscale: data.codice_fiscale,
          data_nascita: data.data_nascita,
          email: data.email,
          telefono: data.telefono,
          ...(data.wa_iniziale ? { wa_iniziale: data.wa_iniziale } : {}),
          data_assunzione: data.data_assunzione,
          data_cessazione: data.data_cessazione,
          ccnl: data.ccnl || null,
          livello_ccnl: data.livello_ccnl,
          matricola: data.matricola,
          colore_avatar: data.colore_avatar || "#0EA5E9",
          pausa_pranzo_inizio: data.pausa_pranzo_inizio || null,
          pausa_pranzo_fine: data.pausa_pranzo_fine || null,
          pausa_pranzo_minuti: data.pausa_pranzo_minuti ?? null,
          ferie_anno_giorni: data.ferie_anno_giorni ?? null,
          ferie_residue: data.ferie_residue ?? null,
          permessi_anno_ore: data.permessi_anno_ore ?? null,
          permessi_residui_ore: data.permessi_residui_ore ?? null,
          rol_anno_ore: data.rol_anno_ore ?? null,
          rol_residuo_ore: data.rol_residuo_ore ?? null,
          badge_id: data.badge_id,
          note_interne: data.note_interne,
          contatto_emergenza_nome: data.contatto_emergenza_nome,
          contatto_emergenza_telefono: data.contatto_emergenza_telefono,
          luogo_nascita: data.luogo_nascita,
          nazionalita: data.nazionalita || null,
          /* Questi campi il modulo li chiede, e fino al 29/10/2026 la creazione
             li buttava via in silenzio: chi compilava residenza, IBAN, sesso o
             recapiti privati vedeva il profilo nascere senza. Si ritrovavano
             solo riaprendo la scheda e riscrivendoli (li' l'update li salva). */
          sesso: data.sesso,
          stato_civile: data.stato_civile,
          indirizzo: data.indirizzo,
          citta_residenza: data.citta_residenza,
          cap_residenza: data.cap_residenza,
          // Vuota finché la colonna non è nel database: un valore assente non viene spedito.
          provincia_residenza: data.provincia_residenza,
          telefono_privato: data.telefono_privato,
          email_privata: data.email_privata,
          iban: data.iban,
          orario_inizio: data.orario_inizio,
          orario_fine: data.orario_fine,
          pin_timbratura: data.pin_timbratura,
          // Operaio di cantiere: il database gli crea anche la scheda del costo.
          lavora_in_cantiere: data.lavora_in_cantiere ?? false,
          // Scelti in creazione, andavano persi: la persona nasceva sempre con i valori di partenza (22/12/2026).
          timbra_dall_app: data.timbra_dall_app ?? true,
          vede_telefono_clienti: data.vede_telefono_clienti ?? false,
          responsabilita: data.responsabilita ?? [],
        } as any)
        .select("id")
        .single();

      if (error) throw error;
      // L'id serve a chi collega il profilo appena nato (es. candidato assunto).
      return (creato as { id: string }).id;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["wa-rubrica", companyId] });
      queryClient.invalidateQueries({ queryKey: ["hr-organigramma"] });
      queryClient.invalidateQueries({ queryKey: ["hr-profili-all"] });
      queryClient.invalidateQueries({ queryKey: ["stati-app-operai"] });
      queryClient.invalidateQueries({ queryKey: ["hr-sedi-persone"] });
      toast.success("Profilo HR creato con successo");
    },
    onError: (err: any) => {
      toast.error("Errore creazione profilo: " + messaggioErroreProfilo(err));
    },
  });
}
