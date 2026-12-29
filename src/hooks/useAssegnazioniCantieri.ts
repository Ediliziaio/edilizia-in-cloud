import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { chiaviOperai } from "@/hooks/useOperai";
import { funzioneMancante } from "@/lib/programmazione/disponibilita";
import { validaIncarico, type ElencoCantieri, type FiltriCantieri, type RichiestaIncarichi, type AnteprimaIncarichi } from "@/lib/programmazione/assegnazioni";

// The migration is local until released. Its RPC contract is kept separate from generated production types.
type RichiestaRpc = PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }> & { setHeader: (name: string, value: string) => RichiestaRpc; abortSignal: (signal: AbortSignal) => RichiestaRpc };
type ClientIncarichi = { rpc: (nome: string, args: Record<string, unknown>) => RichiestaRpc };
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
export async function leggiCantieri(companyId: string, filtri: FiltriCantieri, offset: number, signal?: AbortSignal, limite = PAGINA_CANTIERI): Promise<ElencoCantieri> {
  signal?.throwIfAborted();
  const request = db.rpc("programmazione_cantieri_elenco", { p_company_id: companyId, p_filtri: filtri, p_offset: offset, p_limit: limite }).setHeader("x-azienda-scheda", companyId);
  const { data, error } = await (signal ? request.abortSignal(signal) : request);
  signal?.throwIfAborted();
  if (error) throw error;
  if (!elencoCantieriValido(data)) throw new Error("Elenco cantieri non valido. Riprova.");
  return data;
}
/** Tutti i cantieri aperti, a blocchi da 200 (il tetto del server): serve a chi arriva da un altro elenco con le sue righe scelte. */
export async function leggiTuttiICantieri(companyId: string, filtri: FiltriCantieri, signal?: AbortSignal): Promise<ElencoCantieri> {
  const blocco = 200;
  const primo = await leggiCantieri(companyId, filtri, 0, signal, blocco);
  const tutti = new Map(primo.cantieri.map(c => [c.id, c]));
  for (let offset = blocco; offset < primo.totale; offset += blocco) {
    for (const c of (await leggiCantieri(companyId, filtri, offset, signal, blocco)).cantieri) tutti.set(c.id, c);
  }
  if (tutti.size !== primo.totale) throw new Error("L’elenco dei cantieri è cambiato mentre lo leggevo. Riprova.");
  return { ...primo, cantieri: [...tutti.values()] };
}
/** `leggi = false`: servono solo le operazioni, l'elenco lo ha già chi chiama. */
export function useAssegnazioniCantieri(filtri: FiltriCantieri, pagina: number, leggi = true) {
  const companyId = useEffectiveCompanyId();
  const qc = useQueryClient();
  const auth = useAuth();
  const permissions = usePermissions();
  const identityPending = !auth.user?.id || !companyId || permissions.isLoading;
  const allowed = !!companyId && auth.effectiveCompany?.id === companyId && !!permissions.canViewOrders;
  const enabled = !identityPending && !permissions.loadError && allowed;
  const authority = [auth.user?.id, auth.viewAsUserId, auth.viewAsRole, auth.role, JSON.stringify(permissions)];
  const elenco = useQuery({
    queryKey: ["programmazione-incarichi", companyId, ...authority, filtri, pagina],
    enabled: enabled && leggi,
    queryFn: ({ signal }) => leggiCantieri(companyId!, filtri, pagina * PAGINA_CANTIERI, signal),
    staleTime: 0, gcTime: 0, retry: false, refetchOnMount: "always", refetchOnWindowFocus: "always",
    refetchInterval: 60_000, refetchIntervalInBackground: false,
  });
  const esegui = useMutation({
    retry: false,
    mutationFn: async ({ richiesta, versione }: { richiesta: RichiestaIncarichi; versione?: string }) => {
      if (!enabled || !permissions.canEditOrders || permissions.solaLettura) throw new Error("Non puoi modificare gli incarichi di questa azienda.");
      const errore = validaIncarico(richiesta); if (errore) throw new Error(errore);
      const { data, error } = await db.rpc("programmazione_incarichi_operazione", {
        p_company_id: companyId, p_operazione: richiesta.operazione, p_cantieri: richiesta.cantieri,
        p_persone: richiesta.persone, p_squadre: richiesta.squadre, p_ruolo: richiesta.ruolo,
        p_dal: richiesta.dal, p_al: richiesta.al, p_fino_chiusura: richiesta.fino_chiusura,
        p_ruolo_precedente: richiesta.ruolo_precedente ?? null,
        p_persona_sostitutiva: richiesta.persona_sostitutiva ?? null,
        p_notifica: richiesta.notifica === true,
        p_anteprima: versione === undefined, p_versione: versione ?? null,
      }).setHeader("x-azienda-scheda", companyId!);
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
  const accessError = !identityPending && (!allowed || permissions.loadError)
    ? new Error("Non puoi consultare gli incarichi di questa azienda.") : null;
  const verified = enabled && !elenco.isFetching && !elenco.isError && elenco.isSuccess;
  return { companyId, elenco: {
    ...elenco,
    data: verified ? elenco.data : undefined as ElencoCantieri | undefined,
    isError: !!accessError || elenco.isError,
    error: accessError ?? elenco.error,
    refetch: async () => { if (enabled && !elenco.isFetching) return elenco.refetch(); },
  }, esegui };

}
