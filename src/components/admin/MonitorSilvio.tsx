import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { supabase } from "@/integrations/supabase/client";
import { riepilogoAI } from "@/lib/silvio/statisticheSupporto";

export function MonitorSilvio() {
  const { user, role } = useAuth();
  const { isLoading, permissions } = useSuperAdminPermissions();
  const visibile = !!user && !isLoading && permissions.can_view_platform_stats;
  const assistenza = visibile && permissions.can_manage_tickets && permissions.support_tickets;
  const ai = useQuery({
    queryKey: ["silvio-monitor-ai", user?.id, role],
    enabled: visibile,
    staleTime: 60_000,
    queryFn: async () => {
      const da = new Date(Date.now() - 86400000).toISOString();
      const { data, error, count } = await supabase.from("ai_router_usage_log")
        .select("status,cost_usd", { count: "exact" })
        .gte("created_at", da).order("created_at", { ascending: false }).limit(500);
      if (error || !data || count == null) throw new Error("Statistiche AI non disponibili");
      return { ...riepilogoAI(data), totale: count };
    },
  });
  const ticket = useQuery({
    queryKey: ["silvio-monitor-assistenza", user?.id, role],
    enabled: assistenza,
    staleTime: 60_000,
    queryFn: async () => {
      const { count, error } = await supabase.from("platform_support_threads")
        .select("id", { count: "exact", head: true }).in("status", ["open","pending"]);
      if (error || count == null) throw new Error("Conteggio non disponibile");
      return count;
    },
  });
  if (!visibile) return null;
  const d = ai.data;
  return <section aria-label="Monitoraggio AI e assistenza" className="space-y-3 rounded-xl border bg-card p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold">Richieste AI nelle ultime 24 ore</h2>
      <button type="button" className="min-h-11 rounded-lg border px-3 text-sm" disabled={ai.isFetching || (assistenza && ticket.isFetching)}
        onClick={() => { void ai.refetch(); if (assistenza) void ticket.refetch(); }}>Aggiorna dati</button>
    </div>
    {ai.isError ? <p role="alert">Dati AI non disponibili. Riprova con Aggiorna dati.</p> : d ? <>
      <dl className="grid gap-3 sm:grid-cols-3">
        <div><dt>Richieste totali</dt><dd className="text-xl font-semibold">{d.totale}</dd></div>
        <div><dt>Esiti diversi da successo</dt><dd className="text-xl font-semibold">{d.anomalie}</dd></div>
        <div><dt>Costo registrato</dt><dd className="text-xl font-semibold">{d.costo.toLocaleString("it-IT", {style:"currency",currency:"USD",maximumFractionDigits:4})}</dd></div>
      </dl>
      {d.totale > d.richieste && <p className="text-sm">Esiti e costo calcolati sulle ultime {d.richieste} richieste visibili.</p>}
      {d.mancanti > 0 && <p>Costo non disponibile per {d.mancanti} richieste.</p>}
    </> : <p role="status">Calcolo delle statistiche…</p>}
    {assistenza && <Link className="inline-block py-2 underline" to="/admin/cs?tab=assistenza">
      Richieste di assistenza aperte o in attesa · {ticket.isError ? "dato non disponibile" : ticket.data ?? "…"}
    </Link>}
    <details className="text-sm">
      <summary className="cursor-pointer py-2">Estensione Chrome per il team</summary>
      <p>Scarica e decomprimi il pacchetto. In chrome://extensions attiva la modalità sviluppatore e scegli Carica estensione non pacchettizzata. Seleziona la cartella estratta.</p>
      <a className="inline-block py-2 underline" href="/downloads/EIC-Silvio-Chrome-0.5.0.zip" download>Scarica Silvio per Chrome · 0.5.0</a>
    </details>
  </section>;
}
