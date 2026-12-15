import {AndamentoAI} from "./AndamentoAI";
import {useCompanyAiSpendStats} from "@/hooks/ai-provider";
import {giorniAI,importoAI,scaricaDatiAI,tassoAI} from "@/lib/agentMeasures";
import { useState, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Phone, Download, RefreshCw, MessageSquare, Bot, CreditCard, TrendingUp, Clock } from "lucide-react";
import {
  BarChart, Bar,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from "recharts";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

interface Analytics {
  chiamate: { totali: number; completate: number; durata_media_sec: number; tasso_risposta: number };
  chat: { totali: number; messaggi_totali: number; durata_media_sec: number };
  agenti: { tipo: string; count: number }[];
  crediti: { totale_consumato: number; transazioni: number };
  serie_chiamate: { data: string; count: number }[];
  serie_chat: { data: string; count: number }[];
}

const TIPO_LABELS: Record<string, string> = {
  vocale: "Vocale",
  chat: "Chat",
  whatsapp: "WhatsApp",
  campagna: "Campagna",
};

export function StatisticheTab({periodo,cambiaPeriodo,apriCrediti}:{periodo?:number;cambiaPeriodo?:(n:number)=>void;apriCrediti?:()=>void}={}) {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const queryClient = useQueryClient();
  const [locale, scegli] = useState(30);
  const giorni=String(periodo??locale);
  const setGiorni=(s:string)=>(cambiaPeriodo??scegli)(Number(s));
  const consumi=useCompanyAiSpendStats({days:Number(giorni)});

  // Realtime subscription: invalida le query stats ad ogni nuova conversazione
  useEffect(() => {
    if (!companyId) return;
    // Nome nuovo a ogni apertura: supabase-js restituisce il canale già esistente con lo
    // stesso nome e, se è ancora iscritto (riapertura veloce della scheda), `.on()` lancia
    // un errore che fa cadere la pagina. Stesso guasto corretto in useFinancialLive.
    let channel = supabase.channel(`ai-stats-realtime:${companyId}:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`);
    for (const table of ["ai_agent_conversations", "ai_conversations_v2", "ai_chat_sessions", "public_chat_sessions", "ai_credit_usage", "ai_credit_transactions", "ai_agents_v2"]) {
      channel = channel.on("postgres_changes", {
        event: "*", schema: "public", table, filter: `company_id=eq.${companyId}`,
      }, () => {
        queryClient.invalidateQueries({ queryKey: ["ai-analytics", companyId] });
        queryClient.invalidateQueries({ queryKey: ["ai-company-stats", companyId] });
      });
    }
    channel.subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [companyId, queryClient]);

  const { data: analytics, isLoading, isError, refetch, dataUpdatedAt, isFetching } = useQuery({
    queryKey: ["ai-analytics", companyId, giorni],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_ai_analytics" as never, {
        p_company_id: companyId!,
        p_giorni: parseInt(giorni),
      } as never);
      if (error) throw error;
      return data as unknown as Analytics;
    },
    staleTime: 60_000,
    refetchInterval: 60_000,
  });

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-24" />)}
        </div>
        <Skeleton className="h-[300px]" />
      </div>
    );
  }

  if (isError) {
    return <div role="alert" className="rounded-lg border p-4 space-y-2">
      <p>{t("Impossibile caricare le statistiche. I contatori non sono disponibili.")}</p>
      <Button variant="outline" onClick={() => refetch()}>{t("Riprova")}</Button>
    </div>;
  }
  if (!analytics) {
    return (
      <div className="py-12 text-center">
        <p className="text-muted-foreground">{t("Nessun dato disponibile")}</p>
      </div>
    );
  }

  const aggiornato=new Date(dataUpdatedAt);
  const serie=giorniAI(analytics.serie_chiamate,analytics.serie_chat,Number(giorni),aggiornato);
  const picco=serie.reduce((a,b)=>a.totale>=b.totale?a:b);
  const complete=analytics.chiamate.completate;
  const durata=Math.round(analytics.chiamate.durata_media_sec);
  const kpis = [
    { label: t("Chiamate"), value: analytics.chiamate.totali, icon: Phone, color: "text-blue-600", bg: "bg-blue-50 ring-1 ring-inset ring-blue-100" },
    { label: t("Completamento"), value: tassoAI(analytics.chiamate.completate,analytics.chiamate.totali), icon: TrendingUp, color: "text-blue-600", bg: "bg-blue-50 ring-1 ring-inset ring-blue-100" },
    { label: t("Chat"), value: analytics.chat.totali, icon: MessageSquare, color: "text-orange-600", bg: "bg-orange-50 ring-1 ring-inset ring-orange-100" },
    { label: t("Durata media chiamate"), value: analytics.chiamate.totali ? `${Math.floor(durata/60)} min ${durata%60} s` : "—", icon: Clock, color: "text-orange-600", bg: "bg-orange-50 ring-1 ring-inset ring-orange-100" },
    { label: t("Costo addebitato"), value: importoAI(analytics.crediti.totale_consumato), icon: CreditCard, color: "text-blue-600", bg: "bg-blue-50 ring-1 ring-inset ring-blue-100" },
    { label: t("Agenti attivi ora"), value: analytics.agenti.reduce((s, a) => s + a.count, 0), icon: Bot, color: "text-orange-600", bg: "bg-orange-50 ring-1 ring-inset ring-orange-100" },
  ];

  const agentiAttivi = analytics.agenti.map((a) => ({
    name: TIPO_LABELS[a.tipo] || a.tipo,
    value: a.count,
  }));

  const noEventData = (analytics.chiamate?.totali ?? 0) === 0 && (analytics.chat?.totali ?? 0) === 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-xl font-bold text-foreground">{t("Statistiche AI")}</h2>
        <span className="text-xs text-muted-foreground">{t("Aggiornato alle")} {aggiornato.toLocaleTimeString(intlCampo(),{hour:"2-digit",minute:"2-digit"})}</span>
        <Button size="sm" variant="outline" aria-label={t("Aggiorna statistiche")} disabled={isFetching} onClick={()=>{void refetch();void consumi.refetch();}}><RefreshCw className="size-4"/></Button>
        {!noEventData && <Button size="sm" variant="outline" onClick={()=>scaricaDatiAI("attivita-ai-"+giorni+"gg", [["Data","Chiamate","Chat","Totale"],...serie.map(r=>[r.data,r.telefonate,r.sessioni,r.totale])])}><Download className="size-4 mr-2"/>{t("CSV conversazioni")}</Button>}
        <Select value={giorni} onValueChange={setGiorni}>
          <SelectTrigger className="w-[165px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="7">{t("Ultimi 7 giorni")}</SelectItem>
            <SelectItem value="30">{t("Ultimi 30 giorni")}</SelectItem>
            <SelectItem value="90">{t("Ultimi 90 giorni")}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {apriCrediti && (consumi.isError ? <p role="alert">{t("Consumi aziendali non disponibili.")} <Button variant="link" onClick={()=>void consumi.refetch()}>{t("Riprova")}</Button></p> :
        consumi.data ? <AndamentoAI key={giorni} dati={consumi.data} giorni={Number(giorni)} apri={apriCrediti}/> : <Skeleton className="h-52"/>)}
      <h3 className="font-semibold">{t("Chiamate e chat degli agenti")}</h3>
      {noEventData ? <div className="rounded-xl border bg-card p-4 text-sm">
        <p>{t("Nessuna chiamata vocale o chat del sito e degli agenti nel periodo.")}</p>
        <p className="my-2 text-muted-foreground">{t("I bot e le elaborazioni di documenti possono generare operazioni anche senza chiamate o chat. Per i messaggi WhatsApp apri il singolo agente.")}</p>
        <div className="flex flex-wrap gap-3 text-xs">
          <span>{t("Costo agenti")} <b>{importoAI(analytics.crediti.totale_consumato)}</b></span>
          <span>{t("Agenti attivi ora")} <b>{agentiAttivi.reduce((n,r)=>n+r.value,0)}</b></span>
          {agentiAttivi.map(r=><span key={r.name}>{t(r.name)} · {r.value}</span>)}
        </div>
      </div> : <>
      <p className="text-xs text-muted-foreground">{t("Le chat includono il widget del sito. Per i messaggi WhatsApp consulta il numero collegato nella scheda dell’agente.")}</p>
      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-6 gap-3">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Card key={kpi.label}>
              <CardContent className="p-3 flex flex-wrap items-center gap-2">
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${kpi.bg}`}>
                  <Icon className={`h-4 w-4 ${kpi.color}`} />
                </div>
                <div>
                  <p className="text-lg font-bold text-foreground leading-tight">{kpi.value}</p>
                  <p className="text-[11px] text-muted-foreground">{kpi.label}</p>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        <Card className="min-w-0">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">{t("Chiamate e chat per giorno")}</CardTitle>
            <p className="text-xs text-muted-foreground">{serie[0].giorno} – {serie.at(-1)?.giorno} · {t("Ora italiana. Primo e ultimo giorno parziali.")}</p>
          </CardHeader>
          <CardContent>
            {!noEventData && <>
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={serie} margin={{left:-22,top:15}}>
                  <CartesianGrid vertical={false} strokeDasharray="3 3" className="stroke-border"/>
                  <XAxis dataKey="giorno" tick={{fontSize:11}} minTickGap={22}/>
                  <YAxis allowDecimals={false} tick={{fontSize:11}}/>
                  <Tooltip contentStyle={{backgroundColor:"hsl(var(--card))",borderRadius:8}}/>
                  <Legend/>
                  <Bar dataKey="telefonate" name={t("Chiamate")} fill="#2563eb" maxBarSize={28} radius={[3,3,0,0]}/>
                  <Bar dataKey="sessioni" name={t("Chat")} fill="#ea580c" maxBarSize={28} radius={[3,3,0,0]}/>
                </BarChart>
              </ResponsiveContainer>
              <p className="my-3 text-sm">{t("Giorno più attivo")} <b>{picco.giorno}</b> · {picco.telefonate} {t("chiamate")} · {picco.sessioni} {t("chat")}</p>
            </>}
            <details>
              <summary className="cursor-pointer text-sm font-medium text-primary">{t("Dettaglio giornaliero")}</summary>
              <div className="max-h-64 overflow-auto">
                <table className="w-full text-right text-sm tabular-nums">
                  <thead className="sticky top-0 bg-card"><tr>{["Data","Chiamate","Chat","Totale"].map(v=><th className="py-2" key={v}>{t(v)}</th>)}</tr></thead>
                  <tbody>{[...serie].reverse().map(r=><tr key={r.data} className="border-t"><td className="py-2">{r.giorno}</td><td>{r.telefonate}</td><td>{r.sessioni}</td><td>{r.totale}</td></tr>)}</tbody>
                </table>
              </div>
            </details>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">{t("Esiti e messaggi")}</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            {[[t("Chiamate completate"),complete],[t("Altre chiamate"),analytics.chiamate.totali-complete],[t("Messaggi nelle chat"),analytics.chat.messaggi_totali],[t("Messaggi per chat"),analytics.chat.totali?(analytics.chat.messaggi_totali/analytics.chat.totali).toLocaleString(intlCampo(),{maximumFractionDigits:1}):"—"]].map(([label,n])=><div key={label} className="flex justify-between gap-2"><span>{label}</span><b>{n}</b></div>)}
            <p className="text-xs text-muted-foreground">{t("Il completamento indica come si è conclusa la chiamata. Appuntamenti e vendite richiedono una verifica nel CRM.")}</p>
            <h3 className="border-t pt-4 font-semibold">{t("Agenti attivi ora")}</h3>
            {agentiAttivi.length===0 && <p>{t("Nessun agente attivo")}</p>}
            {agentiAttivi.map(a=><div key={a.name} className="flex justify-between"><span>{t(a.name)}</span><b>{a.value}</b></div>)}
          </CardContent>
        </Card>
      </div>
      </>}
    </div>
  );
}
