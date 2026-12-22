import { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { History, MessagesSquare } from "lucide-react";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { nomeTipoRicordo } from "@/lib/ai/tipiRicordo";
import { memoryAnswer, type PreviewRow } from "./memoryPreview";

type Revision = PreviewRow & {revision:number; recorded_at:string; event:string; memory_id:string};
type RevisionQuery = PromiseLike<{data:Revision[] | null; error:unknown}> & {
  eq(field:"company_id"|"persona_key"|"memory_id",value:string):RevisionQuery;
  or(filter:string):RevisionQuery;
  order(field:"revision",options:{ascending:boolean}):RevisionQuery;
  limit(size:number):RevisionQuery;
  lt(field:"revision",cursor:number):RevisionQuery;
};
type Props = {
  rows:PreviewRow[]; company:string; user:string; now:number;
  assistants:{persona_key:string;display_name:string}[];
};
const date = (v:string) => new Date(v).toLocaleString(intlCampo(),{dateStyle:"short", timeStyle:"short"});

export function MemoryDesk({rows,company,user,now,assistants}:Props) {
  const t=useT();
  const [mode,setMode]=useState<"ask"|"history"|null>(null);
  const [persona,setPersona]=useState("");
  const [text,setText]=useState("");
  const [turns,setTurns]=useState<string[]>([]);
  const [source,setSource]=useState("");
  const [trial,setTrial]=useState<{id:string;original:string;value:string}|null>(null);
  const name=(key:string)=>assistants.find(a=>a.persona_key===key)?.display_name ?? key;
  const history=useInfiniteQuery({
    queryKey:["ai-persona-memory",company,user,"history",persona,source],
    enabled:mode==="history" && !!company && !!user,
    initialPageParam:0,
    queryFn:async ({pageParam})=>{
      // The generated client types precede this additive migration.
      const client=supabase as unknown as {from(table:"ai_memory_revisions"):{select(fields:"*"):RevisionQuery}};
      let query=client.from("ai_memory_revisions").select("*").eq("company_id",company)
        .or(`user_id.is.null,user_id.eq.${user}`).order("revision",{ascending:false}).limit(26);
      if (persona) query=query.eq("persona_key",persona);
      if (source) query=query.eq("memory_id",source);
      if (pageParam) query=query.lt("revision",pageParam);
      const {data,error}=await query;
      if (error) throw error;
      return data ?? [];
    },
    getNextPageParam:page=>page.length>25 ? page[24].revision : undefined,
    retry:false,
    gcTime:0,
  });
  const ask=(question:string, data=rows)=>memoryAnswer(data,company,user,persona,question,now);
  const current=turns.at(-1) ?? "";
  const hits=mode==="ask"?ask(current):[];
  const editing=trial && hits.find(h=>h.row.id===trial.id && h.row.content===trial.original);
  const answer=(items:typeof hits)=>items.length ? items.map(h=>h.row.content).join(" · ") : t("Nessuna fonte pertinente nei ricordi caricati.");
  const reset=()=>{setTrial(null);setTurns([]);setText("");setSource("");};
  return <section className="min-w-0 overflow-hidden text-sm">
    <div className="flex flex-wrap gap-2 p-2">
      {(["ask","history"] as const).map(key=><Button key={key} type="button" size="sm" className="flex-1 gap-2 max-md:min-h-11 sm:flex-none"
        variant={mode===key?"default":"ghost"} aria-expanded={mode===key}
        onClick={()=>{reset();setMode(mode===key?null:key);}}>
        {key==="ask"?<MessagesSquare size={16}/>:<History size={16}/>}
        {key==="ask"?t("Chiedi alla memoria"):t("Cronologia")}
      </Button>)}
    </div>
    {mode && <div className="space-y-3 border-t p-3 sm:p-4">
      <select aria-label={t("Tutti gli assistenti")} className="min-h-11 w-full rounded-md border bg-background px-2 sm:max-w-xs" value={persona}
        onChange={e=>{reset();setPersona(e.target.value);}}>
        <option value="">{t("Tutti gli assistenti")}</option>
        {assistants.map(a=><option key={a.persona_key} value={a.persona_key}>{a.display_name}</option>)}
      </select>
      {mode==="ask"?<>
        <p className="text-xs text-muted-foreground">{t("Risposte da estratti dei ricordi. Le prove non modificano i dati.")}</p>
        <form className="flex gap-2" onSubmit={e=>{
          e.preventDefault();
          if (!text.trim()) return;
          const followUp=/^e (quell[ei] |le |i )?(recenti|preferenze)\??$/i.exec(text.trim());
          setTurns(old=>[...old.slice(-3),followUp && current ? current.slice(0,480)+" "+followUp[2] : text.trim()]); setTrial(null);setText("");
        }}>
          <Input className="h-11 min-w-0 text-base" aria-label={t("Chiedi alla memoria")} placeholder={t("Domanda")} value={text} maxLength={500} onChange={e=>setText(e.target.value)}/>
          <Button className="min-h-11" type="submit" disabled={!text.trim()}>{t("Chiedi")}</Button>
        </form>
        {turns.slice(0,-1).map((q,i)=><details key={i} className="break-words text-muted-foreground"><summary className="cursor-pointer">{q}</summary>{answer(ask(q))}</details>)}
        {current && <div aria-live="polite" className="space-y-2 [overflow-wrap:anywhere]">
          <p className="font-semibold">{current}</p>
          {!hits.length && <p>{answer(hits)}</p>}
          {hits.map(({row:r,matches},i)=><article key={r.id} className="rounded-lg border bg-muted/20 p-3">
            <p className="whitespace-pre-wrap">{r.content}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <button type="button" className="min-h-10 max-md:min-h-11 underline" onClick={()=>{setPersona("");setSource(r.id);setMode("history");setTrial(null);}}>
                {t("Fonte")} {i+1} · {name(r.persona_key)} · {date(r.created_at)}
              </button>
              <span>{r.user_id?t("Solo io"):t("Azienda")} · {r.source?.startsWith("session:")?t("Da una conversazione"):r.source==="user_explicit" || r.source==="manual"?t("Manuale"):t("AI")}</span>
              {matches.length>0 && <span>{matches.join(" · ")}</span>}
              <Button type="button" variant="outline" className="min-h-10 max-md:min-h-11 sm:ml-auto" onClick={()=>setTrial({id:r.id,original:r.content,value:r.content})}>{t("Prova una correzione")}</Button>
            </div>
            {editing && trial?.id===r.id && <div className="mt-3 space-y-3 border-t pt-3">
              <textarea aria-label={t("Bozza")} maxLength={4000} className="min-h-24 w-full rounded-md border bg-background p-3 text-base" value={trial.value} onChange={e=>setTrial({...trial,value:e.target.value})}/>
              <div className="grid gap-3 md:grid-cols-2">
                <div><strong>{t("Prima")}</strong><p>{answer(hits)}</p></div>
                <div><strong>{t("Dopo")} · {t("Bozza")}</strong><p>{trial.value.trim()?answer(ask(current,rows.map(m=>m.id===r.id?{...m,content:trial.value.trim()}:m))):"—"}</p></div>
              </div>
              <Button type="button" variant="outline" onClick={()=>setTrial(null)}>{t("Annulla")}</Button>
            </div>}
          </article>)}
        </div>}
      </>:<>
        <p className="text-xs text-muted-foreground">{t("Revisioni dall’attivazione. Eliminando il ricordo si elimina anche la sua cronologia.")}</p>
        {source && <Button onClick={()=>setSource("")} variant="outline">{t("Tutte")}</Button>}
        {history.isLoading && <p>{t("Caricamento…")}</p>}
        {history.isError && <Button variant="outline" onClick={()=>void history.refetch()}>{t("Riprova")}</Button>}
        {!history.isError && history.data?.pages[0]?.length===0 && <p>{t("Nessun risultato")}</p>}
        {history.data?.pages.flatMap(page=>page.slice(0,25)).map(r=><details key={r.revision} className="border-t py-2 [overflow-wrap:anywhere]">
          <summary className="cursor-pointer py-2">{date(r.recorded_at)} · {name(r.persona_key)} · {r.event==="baseline"?t("Situazione iniziale"):r.event==="created"?t("Creazione"):t("Modifica")}</summary>
          <p className="whitespace-pre-wrap">{r.content}</p>
          <p className="mt-1 text-xs text-muted-foreground">{r.user_id?t("Solo io"):t("Azienda")} · {r.enabled?t("Attiva"):t("Disattivata")} · {t(nomeTipoRicordo(r.memory_type))} · {r.confidence==null?"—":Math.round(r.confidence*100)+"%"} {r.shared_with_assistants && t("Condivisa tra assistenti")} {r.expires_at && date(r.expires_at)}</p>
          {!source && <Button variant="link" onClick={()=>{setPersona("");setSource(r.memory_id);}}>{t("Cronologia")}</Button>}
        </details>)}
        {history.hasNextPage && <Button disabled={history.isFetching} onClick={()=>void history.fetchNextPage()}>{t("Mostra altri")}</Button>}
      </>}
    </div>}
  </section>;
}
