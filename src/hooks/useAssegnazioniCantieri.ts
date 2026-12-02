import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { chiaviOperai } from "@/hooks/useOperai";
import { funzioneMancante } from "@/lib/programmazione/disponibilita";
import { validaIncarico, type ElencoCantieri, type FiltriCantieri, type RichiestaIncarichi, type AnteprimaIncarichi } from "@/lib/programmazione/assegnazioni";

// The migration is local until released. Its RPC contract is kept separate from generated production types.
type ClientIncarichi = { rpc: (nome: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }> };
const db = supabase as unknown as ClientIncarichi;
export const PAGINA_CANTIERI = 50;
const record = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const conteggio = (x: unknown): x is number => typeof x === "number" && Number.isSafeInteger(x) && x >= 0;
const testoOpzionale = (x: unknown) => x === null || typeof x === "string";
export function elencoCantieriValido(data: unknown): data is ElencoCantieri {
  if (!record(data) || !Array.isArray(data.cantieri) || !conteggio(data.totale) || !record(data.indicatori)) return false;
  if (!["aperti", "senza_personale", "senza_responsabile", "senza_programmazione"].every(k => conteggio((data.indicatori as Record<string, unknown>)[k]))) return false;
  if (!Array.isArray(data.persone) || !data.persone.every(p => record(p) && typeof p.id === "string" && typeof p.nome === "string" && typeof p.cognome === "string" && typeof p.attivo === "boolean" && testoOpzionale(p.user_id))) return false;
  if (!Array.isArray(data.squadre) || !data.squadre.every(s => record(s) && typeof s.id === "string" && typeof s.nome === "string" && Array.isArray(s.componenti) && s.componenti.every(x => typeof x === "string"))) return false;
  if (!Array.isArray(data.ruoli) || !data.ruoli.every(r => record(r) && typeof r.id === "string" && typeof r.nome === "string")) return false;
  return data.cantieri.every(c => record(c) && typeof c.id === "string" && typeof c.aperta === "boolean"
    && ["codice", "cliente", "descrizione", "indirizzo", "stato", "fine_prevista", "prossima_attivita", "ultimo_rapportino"].every(k => testoOpzionale(c[k]))
    && (c.avanzamento === null || (typeof c.avanzamento === "number" && Number.isFinite(c.avanzamento)))
    && Array.isArray(c.incarichi) && c.incarichi.every(i => record(i) && typeof i.id === "string" && typeof i.nome === "string" && typeof i.ruolo === "string" && testoOpzionale(i.dal) && testoOpzionale(i.al) && typeof i.fino_chiusura === "boolean"));
}
export function erroreIncarichi(e: unknown): string {
  if (funzioneMancante(e)) return "Le assegnazioni centralizzate richiedono l’aggiornamento del database. Nessuna modifica è stata eseguita.";
  const err = e as { code?: string; message?: string } | null;
  if (err?.code === "PT409") return "Le assegnazioni sono cambiate nel frattempo. Aggiorna l’anteprima prima di confermare.";
  return err?.message || "Non riesco a completare l’operazione. Riprova.";
}
export async function leggiCantieri(companyId: string, filtri: FiltriCantieri, offset: number): Promise<ElencoCantieri> {
  const { data, error } = await db.rpc("programmazione_cantieri_elenco", { p_company_id: companyId, p_filtri: filtri, p_offset: offset, p_limit: PAGINA_CANTIERI });
  if (error) throw error;
  if (!elencoCantieriValido(data)) throw new Error("Elenco cantieri non valido. Riprova.");
  return data;
}
export function useAssegnazioniCantieri(filtri: FiltriCantieri, pagina: number) {
  const companyId = useEffectiveCompanyId();
  const qc = useQueryClient();
  const elenco = useQuery({
    queryKey: ["programmazione-incarichi", companyId, filtri, pagina],
    enabled: !!companyId,
    queryFn: () => leggiCantieri(companyId!, filtri, pagina * PAGINA_CANTIERI),
    staleTime: 30_000, retry: false,
  });
  const esegui = useMutation({
    retry: false,
    mutationFn: async ({ richiesta, versione }: { richiesta: RichiestaIncarichi; versione?: string }) => {
      if (!companyId) throw new Error("Seleziona un’azienda.");
      const errore = validaIncarico(richiesta); if (errore) throw new Error(errore);
      const { data, error } = await db.rpc("programmazione_incarichi_operazione", {
        p_company_id: companyId, p_operazione: richiesta.operazione, p_cantieri: richiesta.cantieri,
        p_persone: richiesta.persone, p_squadre: richiesta.squadre, p_ruolo: richiesta.ruolo,
        p_dal: richiesta.dal, p_al: richiesta.al, p_fino_chiusura: richiesta.fino_chiusura,
        p_ruolo_precedente: richiesta.ruolo_precedente ?? null,
        p_persona_sostitutiva: richiesta.persona_sostitutiva ?? null,
        p_notifica: richiesta.notifica === true,
        p_anteprima: versione === undefined, p_versione: versione ?? null,
      });
      if (error) throw error;
      const esito = data as AnteprimaIncarichi | null;
      if (!esito || typeof esito.versione !== "string" || !esito.versione || esito.applicata !== (versione !== undefined) || ![esito.cantieri, esito.persone, esito.squadre, esito.modifiche, esito.gia_presenti, esito.senza_account].every(conteggio)) throw new Error("Riepilogo non valido. Aggiorna l’anteprima.");
      if (versione && !esito.applicata) throw new Error("L’operazione non è stata confermata. Aggiorna l’anteprima.");
      return esito;
    },
    onSuccess: async esito => {
      if (!esito.applicata) return;
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["programmazione-incarichi", companyId] }),
        qc.invalidateQueries({ queryKey: ["campo-assignments"] }),
        qc.invalidateQueries({ queryKey: chiaviOperai.tutti }),
        qc.invalidateQueries({ queryKey: ["order-campo-assignments"] }),
        qc.invalidateQueries({ queryKey: ["programmazione"] }),
      ]);
    },
  });
  return { companyId, elenco, esegui };
}
