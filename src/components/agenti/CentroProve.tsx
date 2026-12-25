import {useState} from "react";
import {Link} from "react-router-dom";
import {useAiAgentsBasePath} from "@/hooks/useAiAgentsBasePath";
import {useUnifiedAgents} from "@/hooks/useUnifiedAgents";
import {usePermissions} from "@/hooks/usePermissions";
import {useT} from "@/lib/campo/lingua/LinguaCampo";
import {istruzioniSettore,settori,verificaScenari} from "@/lib/agentReadiness";
import {Button} from "@/components/ui/button";

export function CentroProve() {
  const t=useT(),base=useAiAgentsBasePath();
  const q=useUnifiedAgents();
  const [id,scegli]=useState("");
  const [soloProblemi,filtra]=useState(false);
  const attivi=q.data?.filter(a=>a.stato!=="archiviato" && a.tools_config?.voice_provider==="fish_audio" && ["vocale","campagna"].includes(a.tipo))??[];
  const agente=attivi.find(a=>a.id===id)??attivi[0];
  const [esito,imposta]=useState<{versione:string;righe:ReturnType<typeof verificaScenari>}>();
  if(q.isLoading) return <p>{t("Caricamento…")}</p>;
  if(q.isError) return <Button onClick={()=>void q.refetch()}>{t("Agenti non disponibili. Riprova")}</Button>;
  if(!agente) return <p>{t("Per le simulazioni serve un assistente vocale Fish.")} <Link className="underline" to={base}>{t("Apri Agenti")}</Link></p>;
  const versione=agente.id+agente.aggiornato_il;
  const righe=esito?.versione===versione?esito.righe:undefined;
  const blocchi=righe?.filter(r=>r.mancanti.length)??[];
  return <section className="rounded-xl border bg-card p-4 text-sm">
    <h2 className="text-lg font-semibold">{t("Simulazioni vocali")}</h2>
    <p className="my-2 text-muted-foreground">{t("Controlla gli strumenti salvati per tutti gli scenari Fish, anche quelli estranei al flusso scelto. Nessuna chiamata, modifica CRM o spesa. La qualità delle risposte va provata separatamente.")}</p>
    <div className="flex flex-wrap items-center gap-3">
      <select aria-label={t("Assistente da verificare")} className="min-w-0 max-w-full rounded-lg border bg-background p-2" value={agente.id} onChange={e=>{scegli(e.target.value);imposta(undefined);filtra(false)}}>
        {attivi.map(a=><option key={a.id} value={a.id}>{a.nome}</option>)}
      </select>
      <Button onClick={()=>imposta({versione,righe:verificaScenari(agente)})}>{t("Verifica tutti gli scenari")}</Button>
      <Link className="text-primary underline" to={base+"/"+agente.id+"?tab=simulazioni"}>{t("Apri le prove vocali")}</Link>
    </div>
    {righe && <>
      <div role="status" className="my-4 flex flex-wrap items-center gap-3 rounded-lg bg-muted p-3">
        <b>{righe.length-blocchi.length} / {righe.length} {t("scenari preparabili")}</b>
        <label><input type="checkbox" checked={soloProblemi} onChange={e=>filtra(e.target.checked)}/> {t("Solo da configurare")} ({blocchi.length})</label>
      </div>
      {(soloProblemi?blocchi:righe).map(r=><div key={r.id} className="grid gap-2 border-t py-3 md:grid-cols-2">
        <span className="font-medium">{t(r.label)}</span>
        {r.mancanti.length?<Link className="text-orange-800 underline" to={base+"/"+agente.id+"?tab="+(r.mancanti.includes("Calendario")?"configurazione":"strumenti")}>{t("Da verificare")} · {r.mancanti.join(", ")}</Link>:<span className="text-emerald-700">{t("Anteprima disponibile")}</span>}
      </div>)}
    </>}
  </section>;
}

export function GuidaSettore({testo,cambia}:{testo:string;cambia:(s:string)=>void}) {
  const t=useT();
  const {canViewMarketingAiAgent}=usePermissions();
  const [settore,seleziona]=useState<keyof typeof settori>("Fotovoltaico");
  const [scopo,scrivi]=useState("");
  const proposta=istruzioniSettore(settore,scopo);
  const nuovo=[testo.trimEnd(),proposta].filter(Boolean).join("\n\n");
  return <details className="my-3 rounded-lg border border-orange-200 bg-orange-50/50 p-3 text-sm">
    <summary className="cursor-pointer font-semibold">{t("Personalizza le domande per settore")}</summary>
    <select aria-label={t("Settore")} className="my-2 w-full rounded-md border bg-background p-2" value={settore} onChange={e=>seleziona(e.target.value as keyof typeof settori)}>
      {Object.keys(settori).map(k=><option key={k} value={k}>{t(k)}</option>)}
    </select>
    <textarea aria-label={t("Obiettivo")} className="w-full rounded-md border bg-background p-2" placeholder={t("Cosa vuoi che faccia l’assistente?")} maxLength={800} value={scopo} onChange={e=>scrivi(e.target.value)}/>
    <p className="my-2 whitespace-pre-wrap text-xs leading-5">{proposta}</p>
    <p className="mb-2 text-xs">{t("Verifica che il flusso sia compatibile. Le istruzioni non attivano strumenti, calendari o campi CRM.")}</p>
    <div className="flex flex-wrap gap-2">
      <Button type="button" disabled={testo.includes(proposta)||nuovo.length>32000} onClick={()=>cambia(nuovo)}>{t("Aggiungi alla bozza")}</Button>
      {canViewMarketingAiAgent && <Button type="button" variant="outline" onClick={()=>window.dispatchEvent(new CustomEvent("silvio:open-chat",{detail:{draft:"Prepara istruzioni per un assistente vocale. Suggerisci campi CRM, fase, agenda, passaggi a un collega e prove. Chiedi conferma prima di ogni modifica.\n"+proposta}}))}>{t("Prepara con Silvio")}</Button>}
    </div>
  </details>;
}
