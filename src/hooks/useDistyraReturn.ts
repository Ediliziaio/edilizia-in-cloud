/**
 * Il cliente torna dalla banca su /azienda/tesoreria?bank_provider=distyra&dy=<rif>.
 * Qui si conclude il collegamento (conti) e si portano dentro i primi movimenti.
 *
 * Il riferimento `dy` lo abbiamo messo noi nell'URL di ritorno: Distyra non promette
 * parametri suoi. Il server lo verifica contro la riga dell'azienda, quindi un indirizzo
 * scritto a mano non combina niente.
 */
import { useEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ConsensoInAttesa, invokeDistyra, riprendiTentativo } from "@/lib/banking/distyra";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { BANKING_QUERY_KEYS } from "@/lib/banking/queryKeys";

export function useDistyraReturn(companyId: string | null | undefined, onChanged?: () => void, enabled = true) {
  const {pathname}=useLocation();
  const [params, setParams] = useSearchParams();
  // In un riferimento: un cambio di lingua non deve far ripartire il ritorno dalla banca.
  const traduci = useT();
  const t = useRef(traduci);
  useEffect(()=>{ t.current = traduci; },[traduci]);
  const inCorso = useRef(false), cambiato = useRef(onChanged);
  const azienda=useRef(companyId);
  useEffect(()=>{ cambiato.current = onChanged; },[onChanged]);
  useEffect(()=>{
    azienda.current=enabled ? companyId : null;
    return ()=>{azienda.current=null};
  },[companyId,enabled]);
  const [finalizing, setFinalizing] = useState(false);
  const qc = useQueryClient();
  const [ritorno,aggiorna]=useState(0);
  useEffect(()=>{
    const ripristina=(e:PageTransitionEvent)=>{if(e.persisted) aggiorna(n=>n+1)};
    const resume=()=>{if(document.visibilityState==="visible") aggiorna(n=>n+1);};
    document.addEventListener("visibilitychange",resume);
    window.addEventListener("focus",resume);
    window.addEventListener("pageshow",ripristina);
    return ()=>{
      document.removeEventListener("visibilitychange",resume);
      window.removeEventListener("focus",resume);
      window.removeEventListener("pageshow",ripristina);
    };
  },[]);
  useEffect(() => {
    if (!enabled || !companyId || inCorso.current || (params.has("bank_provider") && params.get("bank_provider") !== "distyra")) return;
    const rif = params.get("dy");
    const esplicito=params.get("bank_provider")==="distyra";
    const attempt=riprendiTentativo(companyId);
    const id=attempt?.id;
    const providerStatus=esplicito ? params.get("status") : null;
    const renewal=params.get("renew")==="1" || (!rif && attempt?.renewal);
    if (!esplicito && !id) return;
    const pulisci = () => setParams(attuali => {
      if (attuali.get("dy") !== rif) return attuali;
      const next = new URLSearchParams(attuali);
      if (esplicito) ["bank_provider", "dy", "status", "connection_id","renew"].forEach(k => next.delete(k));
      if (pathname.endsWith("/tesoreria")) next.set("tab","conti");
      return next;
    }, { replace: true });
    if (!rif && !id) { toast.error(t.current("Collegamento non completato. Riprova da Collega conto.")); pulisci(); return; }
    inCorso.current = true;
    const avviso = toast.loading(t.current("Collegamento conto in corso..."));
    void (async () => {
      try {
        await Promise.resolve();
        if (azienda.current!==companyId) return;
        if (providerStatus && providerStatus!=="connected") {
          throw new Error(["insufficient_credit","not_provisioned","payment_disputed"].includes(providerStatus)
            ? t.current("Il servizio bancario richiede una verifica amministrativa. Contatta l’assistenza prima di riprovare.")
            : t.current("Autorizzazione non completata. Verifica il collegamento esistente prima di riprovare."));
        }
        setFinalizing(true);
        let conti;
        for (const pausa of [0,1500,3500,7000]) {
          if (pausa) await new Promise(resolve=>setTimeout(resolve,pausa));
          if (azienda.current!==companyId) return;
          try {
            conti = await invokeDistyra(companyId, {action:"finalize", return_source:esplicito && rif ? "redirect":"session", attempt:[0,1500,3500,7000].indexOf(pausa)+1, ...(renewal ? {renewal:true}:{}), ...(esplicito && rif ? {state:rif}:{connection_id:id})});
            break;
          } catch (e) {
            if (!(e instanceof ConsensoInAttesa) || pausa===7000) throw e;
          }
        }
        if (azienda.current!==companyId) return;
        if (!conti?.conti) throw new Error(t.current("La banca sta ancora preparando i conti. Riprova senza ricollegare."));
        if (renewal && !conti.renewed) throw new Error(t.current("Rinnovo non confermato."));
        let erroreMovimenti: string | null = null;
        const mov = await invokeDistyra(companyId, { action: "sync", connection_id: conti?.connection_id ?? undefined, state: esplicito ? rif : undefined }, { onScreen: true })
          // I conti sono collegati comunque: se i movimenti non arrivano subito si
          // riprendono al prossimo giro, senza far fallire il collegamento.
          .then(result=>{
            if (!Number.isFinite(result?.movimenti)) throw new Error(t.current("Movimenti non ancora confermati."));
            return result;
          })
          .catch((e): null => { erroreMovimenti = e instanceof Error ? e.message : t.current("Movimenti non ancora disponibili."); return null; });
        if (azienda.current!==companyId) return;
        if (conti.renewed && erroreMovimenti) toast.info(t.current("Consenso rinnovato. {motivo}", { motivo: erroreMovimenti }),{id:avviso});
        else if (conti.renewed) toast.success(t.current("Consenso rinnovato e movimenti aggiornati."),{id:avviso});
        else if (erroreMovimenti) toast.info(t.current("Conto collegato ({n}). {motivo}", { n: conti.conti, motivo: erroreMovimenti }), { id: avviso });
        else toast.success(t.current("Conto collegato: {n} conti, {movimenti} movimenti", { n: conti.conti, movimenti: mov?.movimenti ?? 0 }), { id: avviso });
        BANKING_QUERY_KEYS.forEach(key => qc.invalidateQueries({ queryKey: [key] }));
        cambiato.current?.();
      } catch (e) {
        if (azienda.current!==companyId) return;
        void qc.invalidateQueries({queryKey:["bank-connections",companyId]});
        toast.error(e instanceof ConsensoInAttesa && !renewal
          ? t.current("Manca la conferma finale della banca. Se la finestra si è chiusa, usa Verifica collegamento prima di iniziare un altro tentativo.")
          : e instanceof Error ? e.message : t.current("Collegamento non completato"), { id: avviso, duration:10000 });
      } finally {
        if (azienda.current===companyId) pulisci();
        else toast.dismiss(avviso);
        setFinalizing(false);
        inCorso.current = false;
      }
    })();
  }, [companyId, params, setParams, qc, enabled, ritorno, pathname]);
  return finalizing;
}
