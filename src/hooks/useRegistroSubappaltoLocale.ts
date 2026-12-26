import { useEffect, useMemo, useRef } from "react";
import { chiaveAffidamenti } from "@/lib/subappaltatori/affidamentiCommessa";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getCachedTokens } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { withClientTimeout } from "@/lib/query-timeout";
import { registroVuoto, type ArchivioSubappalto, type OperazioneSubappalto, type RegistroSubappalto } from "@/lib/subappaltatori/richiesteDaLavorazioni";

type RispostaRpc = { data: ArchivioSubappalto | null; error: { message: string; code: string } | null };
type RpcRegistro = (
  funzione: "registro_subappalto", parametri: { p_azienda: string; p_commessa: string; p_operazione: OperazioneSubappalto | null },
) => PromiseLike<RispostaRpc>;

class ErroreArchivio extends Error {
  constructor(readonly stato: number, messaggio: string) { super(messaggio); }
}

function registroNelBrowser(chiave: string) {
  try {
    const originale = window.localStorage.getItem(chiave);
    if (!originale) return null;
    const registro = JSON.parse(originale) as RegistroSubappalto;
    return Array.isArray(registro?.richieste) && Array.isArray(registro?.interne) ? { originale, registro } : null;
  } catch {
    return null;
  }
}

// Una sola sottoscrizione per commessa anche con più finestre aperte.
// Il segnale non contiene dati di lavoro. Le letture passano sempre per RPC e RLS.
type Canale = ReturnType<typeof supabase.channel>;
const canali = new Map<string, {
  channel: Canale;
  connesso: boolean;
  ascoltatori: Set<() => void>;
}>();

export function useRegistroSubappaltoLocale(companyId: string, orderId: string, userId: string | undefined) {
  const disponibile = !!userId;
  const demoIsolata = import.meta.env.DEV && import.meta.env.VITE_CANTIERE_ISOLATO === "true";
  const chiave = ["registro-subappalto-locale", companyId, orderId, userId] as const;
  const chiavePrecedente = `eic:subappalto:v1:${userId}:${companyId}:${orderId}`;
  const qc = useQueryClient();

  const versione = useRef<number | undefined>(undefined);
  const topic = `subappalto:${companyId}:${orderId}`;

  useEffect(() => {
    versione.current = undefined;
    if (!disponibile || !companyId || !orderId || demoIsolata || typeof supabase.channel !== "function") return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ricevi = () => {
      if (timer !== undefined) return;
      timer = setTimeout(() => {
        timer = undefined;
        void qc.invalidateQueries({queryKey: ["registro-subappalto-locale", companyId, orderId, userId]});
        void qc.invalidateQueries({queryKey: ["affida-contratto-commessa", companyId, orderId]});
        void qc.invalidateQueries({queryKey: chiaveAffidamenti(orderId)});
      }, 180);
    };
    let gruppo = canali.get(topic);
    if (!gruppo) {
      const channel = supabase.channel(topic);
      const entry = {channel, connesso:false, ascoltatori:new Set<typeof ricevi>()};
      gruppo = entry;
      canali.set(topic, entry);
      const refresh = () => entry.ascoltatori.forEach(fn => fn());
      channel.on("broadcast", {event:"aggiornato"}, refresh)
        .on("postgres_changes", {event:"*", schema:"public", table:"contratti_subappalto", filter:`order_id=eq.${orderId}`}, refresh)
        .on("postgres_changes", {event:"*", schema:"public", table:"subappalto_segnali", filter:`ordine=eq.${orderId}`}, refresh)
        .subscribe(status => {
          entry.connesso = status === "SUBSCRIBED";
          refresh();
        });
    }
    gruppo.ascoltatori.add(ricevi);
    return () => {
      clearTimeout(timer);
      gruppo.ascoltatori.delete(ricevi);
      if (!gruppo.ascoltatori.size) {
        canali.delete(topic);
        void supabase.removeChannel(gruppo.channel);
      }
    };
  }, [topic, companyId, orderId, userId, disponibile, demoIsolata, qc]);

  async function richiesta(op?: OperazioneSubappalto): Promise<ArchivioSubappalto> {
    if (!demoIsolata) {
      const rpcRegistro = supabase.rpc.bind(supabase) as unknown as RpcRegistro;
      const { data, error } = await withClientTimeout(Promise.resolve(rpcRegistro("registro_subappalto", {
        p_azienda: companyId, p_commessa: orderId, p_operazione: op ?? null,
      })), "Archivio subappalto", 15_000);
      if (error || !data) throw new ErroreArchivio((error?.code === "PT409" || error?.code === "40001") ? 409 : 503, error?.message ?? "Archivio di subappalto non disponibile.");
      return data;
    }
    let token = getCachedTokens().accessToken;
    if (!token) {
      const { data } = await withClientTimeout(supabase.auth.getSession(), "Sessione subappalto", 5000);
      token = data.session?.access_token ?? null;
    }
    if (!token) throw new Error("Accedi per leggere l’archivio della commessa.");
    const parametri = new URLSearchParams({ azienda: companyId, commessa: orderId });
    const risposta = await fetch(`/api/locale/registro-subappalto?${parametri}`, {
      cache: "no-store", method: op ? "POST" : "GET",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(30_000),
      body: op ? JSON.stringify(op) : undefined,
    });
    if (!risposta.headers.get("content-type")?.includes("application/json")) {
      throw new Error("Archivio di subappalto non disponibile sul server locale.");
    }
    const dati = await risposta.json();
    if (!risposta.ok) throw new ErroreArchivio(risposta.status, dati.errore ?? "Archivio di subappalto non disponibile.");
    return dati as ArchivioSubappalto;
  }

  const query = useQuery({
    queryKey: chiave, enabled: disponibile, retry: false, staleTime: 5000,
    refetchInterval: () => canali.get(topic)?.connesso ? 30000 : 5000,
    refetchOnWindowFocus: "always", meta: { volatile: true },
    structuralSharing: (precedente: ArchivioSubappalto | undefined, nuova: ArchivioSubappalto) =>
      precedente && precedente.versione > nuova.versione ? precedente : nuova,
    queryFn: async () => {
      const attuale = await richiesta();
      const precedente = demoIsolata ? registroNelBrowser(chiavePrecedente) : null;
      if (!precedente) return attuale;
      const daImportare = precedente.registro.richieste.length || precedente.registro.interne.length;
      const archivio = daImportare ? await richiesta({ tipo: "importa", registro: precedente.registro }) : attuale;
      try {
        if (window.localStorage.getItem(chiavePrecedente) === precedente.originale) window.localStorage.removeItem(chiavePrecedente);
      } catch { /* L'importazione resta ripetibile per ID. */ }
      return archivio;
    },
  });

  useEffect(() => {
    const corrente = query.data?.versione;
    if (corrente === undefined) return;
    if (versione.current !== undefined && corrente !== versione.current) {
      void qc.invalidateQueries({queryKey: ["affida-contratto-commessa", companyId, orderId]});
      void qc.invalidateQueries({queryKey: chiaveAffidamenti(orderId)});
    }
    versione.current = corrente;
  }, [query.data?.versione, companyId, orderId, qc]);

  const modifica = useMutation({
    mutationFn: richiesta,
    onSuccess: (dati) => {
      const gruppo = canali.get(topic);
      if (gruppo?.connesso) void gruppo.channel.send({type:"broadcast", event:"aggiornato", payload:{}}).catch((): void => { /* recupero con la lettura periodica */ });
      qc.setQueryData<ArchivioSubappalto>(chiave, (precedente) =>
      precedente && precedente.versione > dati.versione ? precedente : dati);
    },
    onError: (e) => { if (e instanceof ErroreArchivio && e.stato === 409) void qc.invalidateQueries({ queryKey: chiave }); },
  });
  // Una richiesta annullata non conta più da nessuna parte: né attese, né confronto, né stato delle voci.
  const registro = useMemo<RegistroSubappalto>(() => query.data
    ? { ...query.data, richieste: query.data.richieste.filter((r) => !r.annullataIl) } : registroVuoto, [query.data]);
  const annullate = useMemo(() => (query.data?.richieste ?? []).filter((r) => r.annullataIl), [query.data]);
  return {
    disponibile, registro, annullate, annullabili: query.data?.annullabili === true,
    carica: disponibile && query.isPending, errore: disponibile ? query.error : null,
    riprova: query.refetch, aggiorna: modifica.mutateAsync, salvaInCorso: modifica.isPending,
  };
}
