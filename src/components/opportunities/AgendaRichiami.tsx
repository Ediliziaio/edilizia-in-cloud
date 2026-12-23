import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { PhoneOutgoing } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { oraRoma } from "./regolePopup";

type Richiamo = {
  id: string;
  title: string;
  opportunity_id: string;
  callback_at: string;
  callback_moves: number;
  completed_at: string | null;
  status: string;
};
function durata(min: number | null) {
  if (min == null) return "—";
  if (min < 1) return "< 1 min";
  const n = Math.round(min);
  return n < 60 ? n + " min" : Math.floor(n / 60) + " h " + n % 60 + " min";
}

/** Un pulsante nella barra della pagina, col numero dei richiami da fare; il resto in un pop-up al centro
 *  (23/12/2026: prima occupava una riga intera sotto la barra). */
export function AgendaRichiami(
  { giorno, apri, className, classeTesto }: { giorno?: string; apri?: (id: string) => void; className?: string; classeTesto?: string },
) {
  const { effectiveCompany, user, viewAsUserId, role } = useAuth();
  const perm = usePermissions();
  const company = effectiveCompany?.id;
  const [open, toggle] = useState(false);
  const [tab, select] = useState("Tutti");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const [oggi] = oraRoma(now);
  const data = giorno || oggi;
  const allowed = !!company && !!user && !viewAsUserId &&
    (perm.isAdmin ||
      (perm.canViewMarketingActivities && perm.canViewMarketingOpportunities));
  const query = useQuery({
    queryKey: ["tasks", "richiami", company, user?.id, data],
    enabled: allowed,
    // Da chiuso serve solo il numero sul pulsante: si rilegge ogni 5 minuti.
    staleTime: 30000,
    refetchInterval: open ? 60000 : 300000,
    queryFn: async () => {
      const rows: Richiamo[] = [];
      for (let offset = 0;; offset += 250) {
        const { data: batch, error } = await supabase.from("tasks")
          .select("id,title,opportunity_id,callback_at,callback_moves,status,completed_at")
          .eq("company_id", company!).eq("assigned_to", user!.id).eq(
            "due_date",
            data,
          )
          .not("callback_at", "is", null).not("opportunity_id", "is", null).neq(
            "status",
            "annullata",
          )
          .order("callback_at").order("id").range(offset, offset + 249);
        if (error) throw error;
        rows.push(...batch as Richiamo[]);
        if (batch.length < 250) return rows;
      }
    },
  });
  const rule = useQuery({
    queryKey: ["crm-regola-azione", company, user?.id],
    enabled: allowed && !!apri,
    queryFn: async () => {
      const { data, error } = await supabase.from("crm_regole_richiami")
        .select("segnala_senza_azione").eq("company_id", company!).maybeSingle();
      if (error) throw error;
      return data?.segnala_senza_azione ?? false;
    },
  });
  const change = useMutation({
    mutationFn: async (enabled: boolean) => {
      const { error } = await supabase.from("crm_regole_richiami")
        .upsert({ company_id: company!, segnala_senza_azione: enabled });
      if (error) throw error;
    },
    onSuccess: () => rule.refetch(),
    onError: () => toast.error("Regola aziendale non salvata"),
  });
  const missing = useQuery({
    queryKey: ["opportunities", "senza-azione", company, user?.id],
    enabled: allowed && !!apri && !!rule.data,
    refetchInterval: 60000,
    queryFn: async () => {
      const { data, count, error } = await supabase.from("marketing_opportunities")
        .select("id,name", { count: "exact" }).eq("company_id", company!)
        .eq("assigned_to", user!.id).eq("status", "open").is("deleted_at", null)
        .or('next_action.is.null,next_action.eq."",next_action_date.is.null')
        .order("created_at").limit(5);
      if (error) throw error;
      return { data, count };
    },
  });
  const recover = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc("recupera_richiami_crm", { p_company: company! });
      if (error) throw error;
      return data;
    },
    onSuccess: async n => {
      toast.success(n ? `Richiami recuperati · ${n}` : "Nessun altro richiamo futuro da recuperare");
      await query.refetch();
    },
    onError: () => toast.error("Recupero non riuscito. Verifica i permessi sulle attività."),
  });
  const stats = useQuery({
    queryKey: ["opportunities", "prima-risposta", company, user?.id],
    enabled: allowed && open && !!apri,
    staleTime: 60000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("tempi_risposta_crm", { p_company: company! }).single();
      if (error) throw error;
      return data;
    },
  });
  const m = stats.data;
  if (!allowed) return null;
  const rows = query.data ?? [];
  const state = (r: Richiamo) =>
    r.status === "completata"
      ? "Completati"
      : Date.parse(r.callback_at) < now
      ? "In ritardo"
      : "In programma";
  const match = (r: Richiamo, k: string) =>
    k === "Tutti" || (k === "Spostati" ? r.callback_moves > 0 : state(r) === k);
  const visible = rows.filter((r) => match(r, tab));
  const done = rows.filter(r => r.status === "completata" && r.completed_at);
  const timely = done.filter(r => Date.parse(r.completed_at!) <= Date.parse(r.callback_at)).length;
  const averageDelay = done.length ? Math.round(done.reduce((sum, r) =>
    sum + Math.max(0, Date.parse(r.completed_at!) - Date.parse(r.callback_at)), 0) / done.length / 60000) : null;
  const daFare = rows.filter(r => r.status !== "completata").length;
  const senzaAzione = apri && rule.data ? missing.data?.count ?? 0 : 0;
  const titolo = data === oggi ? "I miei richiami di oggi" : "I miei richiami del " + data.split("-").reverse().join("/");
  const apriTrattativa = (id: string) => { toggle(false); apri?.(id); };
  const late = rows.filter(r => state(r) === "In ritardo").length;
  return (
    <Dialog open={open} onOpenChange={toggle}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className={cn("shrink-0", className)}
          aria-label={[titolo, `${daFare} da fare`, late > 0 && `${late} in ritardo`, senzaAzione > 0 && `${senzaAzione} trattative senza prossima azione`].filter(Boolean).join(" · ")}
          title={[titolo, late > 0 && `${late} in ritardo`, senzaAzione > 0 && `${senzaAzione} trattative senza prossima azione`].filter(Boolean).join(" · ")}>
          <PhoneOutgoing className="h-3.5 w-3.5 text-blue-600" />
          <span className={classeTesto}>Richiami</span>
          {(daFare > 0 || senzaAzione > 0) && <span className={cn("flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold tabular-nums",
            late > 0 ? "bg-red-600 text-white" : daFare > 0 ? "bg-blue-600 text-white" : "bg-amber-400 text-amber-950")}>{daFare || "!"}</span>}
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[88dvh] max-w-2xl flex-col gap-0 overflow-hidden p-0 text-sm">
        <DialogHeader className="shrink-0 border-b px-4 py-3 text-left">
          <DialogTitle className="flex items-center gap-2 pr-8 text-base"><PhoneOutgoing className="size-4 text-blue-600" />{titolo}</DialogTitle>
          <DialogDescription className="sr-only">Elenco dei richiami assegnati a te</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 overflow-y-auto">
      {apri && rule.data && missing.data?.count ? (
        <div className="bg-amber-50 px-4 py-2 text-amber-950">
          <strong>Trattative assegnate a te senza prossima azione o data · {missing.data.count}</strong>
          <div className="flex flex-wrap gap-3">
            {missing.data.data.map(o => <button key={o.id} type="button" className="underline" onClick={() => apriTrattativa(o.id)}>{o.name}</button>)}
          </div>
          {missing.data.count > 5 && <small>Mostrate le prime cinque, dalle meno recenti.</small>}
        </div>
      ) : null}
        <div className="px-4 py-3">
          {apri && role === "company_admin" && <label className="mb-3 flex items-center gap-2">
            <input type="checkbox" checked={!!rule.data} disabled={!rule.isSuccess || change.isPending || rule.isFetching}
              onChange={e => change.mutate(e.target.checked)} />
            Per tutta l’azienda, segnala a ogni venditore le sue trattative aperte senza azione o data
          </label>}
          {(rule.isError || missing.isError) && <p role="alert">Controllo delle prossime azioni non disponibile.</p>}
          {query.isError
            ? (
              <p role="alert">
                Richiami non disponibili.{" "}
                <button onClick={() => void query.refetch()}>Riprova</button>
              </p>
            )
            : query.isPending
            ? <p>Caricamento…</p>
            : (
              <>
                <div className="mb-2 flex flex-wrap gap-2">
                  {[
                    "Tutti",
                    "In programma",
                    "In ritardo",
                    "Completati",
                    "Spostati",
                  ].map((k) => (
                    <button
                      type="button"
                      key={k}
                      aria-pressed={tab === k}
                      className="rounded-full border px-3 py-1 text-xs aria-pressed:bg-blue-50 aria-pressed:text-blue-900"
                      onClick={() => select(k)}
                    >
                      {k} · {rows.filter((r) => match(r, k)).length}
                    </button>
                  ))}
                </div>
                {rows.length > 0 && <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span>Giornata · Completati entro l’orario previsto {timely} su {done.length} con ora di chiusura{averageDelay !== null && ` · Ritardo medio alla chiusura ${averageDelay} min`} · Rinvii totali {rows.reduce((n,r) => n+r.callback_moves,0)}</span>
                  <button type="button" className="font-medium text-blue-700" onClick={() => {
                    const draft = `Richiami in ritardo ${late} e ${rows.length - late - rows.filter(r => r.status === "completata").length} in programma per il ${data}. Suggeriscimi come ordinarli e quando riprovare in caso di mancata risposta.`;
                    toggle(false);
                    window.dispatchEvent(new CustomEvent("silvio:open-chat", { detail: { draft } }));
                  }}>Chiedi a Silvio come organizzare i richiami</button>
                </div>}
                <div className="divide-y">
                  {!visible.length && (
                    <p className="py-2 text-muted-foreground">
                      Nessun richiamo per questa selezione.
                    </p>
                  )}
                  {visible.map((r) => (
                    <div
                      key={r.id}
                      className="flex flex-wrap items-center gap-3 py-2"
                    >
                      <strong>{oraRoma(Date.parse(r.callback_at))[1]}</strong>
                      <span className="min-w-0 flex-1 break-words max-sm:basis-[70%]">
                        {r.title.replace(/^Richiamare alle \d\d:\d\d · /, "")}
                      </span>
                      <span
                        className={state(r) === "In ritardo"
                          ? "text-red-700"
                          : "text-muted-foreground"}
                      >
                        {state(r)}
                      </span>
                      {apri
                        ? (
                          <button
                            className="text-blue-700 underline"
                            onClick={() => apriTrattativa(r.opportunity_id)}
                          >
                            Apri trattativa
                          </button>
                        )
                        : (
                          <Link
                            className="text-blue-700 underline"
                            to={"/azienda/marketing/opportunita?apri=" +
                              r.opportunity_id}
                          >
                            Apri trattativa
                          </Link>
                        )}
                    </div>
                  ))}
                </div>
              </>
            )}
          {apri && <button type="button" className="mt-2 text-xs text-blue-700 underline"
            disabled={recover.isPending} onClick={() => recover.mutate()}>
            {recover.isPending ? "Recupero in corso…" : "Recupera i miei richiami futuri senza attività"}
          </button>}
          {apri && <section className="mt-4 border-t pt-3">
            <h3 className="font-semibold">Prima risposta telefonica · Ultimi 30 giorni</h3>
            <p className="text-xs text-muted-foreground">Dalla creazione delle trattative assegnate a te. Il primo tentativo include le chiamate senza risposta. Per la risposta conta solo l’esito “Risposto”.</p>
            {stats.isError ? <button type="button" onClick={() => void stats.refetch()}>Statistiche non disponibili · Riprova</button>
              : !m ? <p>Calcolo in corso…</p> : !m.totale ? <p>Nessuna nuova trattativa.</p> : <>
              <dl className="my-3 grid grid-cols-2 gap-3 md:grid-cols-4">
                {[
                  ["Primo tentativo medio", durata(m.primo)],
                  ["Prima risposta media", durata(m.media)],
                  ["Prima risposta mediana", durata(m.mediana)],
                  ["Risposte entro 1 ora", m.risposte ? m.entro_ora + " su " + m.risposte : "—"],
                ].map(([label,value]) => <div key={label} className="rounded-lg bg-muted/50 p-3">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="mt-1 text-lg font-semibold tabular-nums">{value}</dd>
                </div>)}
              </dl>
              <p>{m.totale} trattative · {m.tentati} con tentativi registrati · {m.risposte} con risposta</p>
              <p className="text-xs text-muted-foreground">Solo chiamate visibili e attribuibili. Per lo storico senza collegamento diretto si considerano i contatti con una sola trattativa visibile. I tempi includono notti e festivi.</p>
            </>}
          </section>}
        </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
