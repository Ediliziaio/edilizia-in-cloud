import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useSalvaVersionePlanimetria } from "@/lib/planimetrie/archivio";
import { nuovaVarianteArredi, preparaConfrontoArredi, type ScenarioArredi } from "@/lib/planimetrie/confrontoArredi";
import type { Planimetria } from "../../../shared/planimetrie/modello";

export type SalvaVarianteLocale = (documento: Planimetria, versioneAttesa: number, nota: string) => Promise<number>;

interface Props {
  documento: Planimetria;
  livelloId: string;
  propostaId: string;
  localeId: string;
  versione: number;
  planimetriaId?: string;
  modificabile: boolean;
  onSalvaLocale?: SalvaVarianteLocale;
  onApplicata?: (id: string, versione: number) => void;
}

export function SceltaSoluzioneArredi(props: Props) {
  return <ConfrontoStanza key={[props.planimetriaId,props.versione,props.livelloId,props.propostaId,props.localeId].join("/")} {...props}/>;
}

function ConfrontoStanza({ documento, livelloId, propostaId, localeId, versione, planimetriaId, modificabile, onSalvaLocale, onApplicata }: Props) {
  const t=useT(), salva=useSalvaVersionePlanimetria();
  const [aperto,setAperto]=useState(false);
  const confronto=useMemo<{scenari:ScenarioArredi[];problema:string}>(()=>{
    if (!aperto) return {scenari:[],problema:""};
    try {
      return {scenari:preparaConfrontoArredi(documento,{livelloId,propostaId,localeId}),problema:""};
    } catch (errore) {
      return {scenari:[],problema:errore instanceof Error ? errore.message : t("Confronto non disponibile.")};
    }
  },[aperto,documento,livelloId,propostaId,localeId,t]);
  const {scenari}=confronto;
  const [anteprime,setAnteprime]=useState<{confronto:typeof confronto; immagini:Record<string,string>}>();
  const immagini=anteprime?.confronto===confronto ? anteprime.immagini : {};
  const [scelta,setScelta]=useState<{confronto:typeof confronto; stile:string}>();
  const scelto=scelta?.confronto===confronto ? scelta.stile : "";
  const [errore,setErrore]=useState<{confronto:typeof confronto; messaggio:string}>();
  const problema=confronto.problema || (errore?.confronto===confronto ? errore.messaggio : "");
  const [salvata,setSalvata]=useState("");
  const [salvando,setSalvando]=useState(false);
  const pendente=useRef(false);
  useEffect(()=>{
    if (!aperto) return;
    let attivo=true;
    const url: string[]=[];
    const aggiornaImmagine=(stile:string,sorgente:string)=>{
      setAnteprime(v=>({confronto,immagini:{...(v?.confronto===confronto ? v.immagini : {}),[stile]:sorgente}}));
    };
    if (scenari.length) {
      void (async()=>{
        const {anteprimaScenarioArredi}=await import("@/lib/planimetrie/anteprimaScenarioArredi");
        for (const a of scenari) {
          if (!attivo) break;
          try {
            const blob=await anteprimaScenarioArredi(a,{livelloId,propostaId,localeId});
            if (!attivo) break;
            const sorgente=URL.createObjectURL(blob);
            url.push(sorgente); aggiornaImmagine(a.stile,sorgente);
          } catch { if (attivo) aggiornaImmagine(a.stile,"errore"); }
        }
      })().catch(()=>{if (attivo) setErrore({confronto,messaggio:t("Anteprime 3D non disponibili.")});});
    }
    return ()=>{attivo=false;url.forEach(u=>URL.revokeObjectURL(u));};
  },[aperto,confronto,scenari,livelloId,propostaId,localeId,t]);

  const selezione=scenari.find(s=>s.stile===scelto);
  const applica=async()=>{
    if (!selezione || !modificabile || (!planimetriaId && !onSalvaLocale) || pendente.current || salvata) return;
    pendente.current=true;setSalvando(true);setErrore(undefined);
    try {
      const variante=nuovaVarianteArredi(documento,{livelloId,propostaId,localeId},selezione);
      const nota="Variante arredi · "+variante.nome;
      const n=onSalvaLocale ? await onSalvaLocale(variante.documento,versione,nota) :
        await salva.mutateAsync({planimetriaId:planimetriaId!,documento:variante.documento,versioneAttesa:versione,nota});
      setSalvata(variante.nome);onApplicata?.(variante.id,n);
    } catch (errore) {
      setErrore({confronto,messaggio:errore instanceof Error ? errore.message : t("Impossibile salvare la variante. Riprova.")});
    } finally {pendente.current=false;setSalvando(false);}
  };
  if (!aperto) return <Button type="button" size="sm" variant="outline" onClick={()=>setAperto(true)}>{t("Visualizza le tre soluzioni")}</Button>;
  return <section className="space-y-3 rounded-lg border p-3">
    {scenari.map(s=><label key={s.stile} className="flex cursor-pointer gap-2 border-b pb-2 text-xs">
      <input type="radio" name="stile-confronto" checked={scelto===s.stile} onChange={()=>setScelta({confronto,stile:s.stile})} disabled={salvando || !!salvata} aria-label={s.nome}/>
      <div className="min-w-0 flex-1 space-y-1.5">
        <strong className="block text-sm">{s.nome}</strong>
        {immagini[s.stile] && immagini[s.stile]!=="errore" ? <img src={immagini[s.stile]} alt={t("Vista 3D {stile}",{stile:s.nome})} className="w-full max-w-xs rounded border" width={320} height={200}/> :
          <span className="block text-muted-foreground">{immagini[s.stile]==="errore"?t("Anteprima 3D non disponibile"):t("Preparazione anteprima 3D…")}</span>}
        <span className="block">{s.aggiunti.join(", ") || t("Nessun arredo da aggiungere.")}</span>
        {s.saltati.length>0 && <span className="block text-orange-800">{t("Da completare")} · {s.saltati.join(", ")}</span>}
      </div>
    </label>)}
    {selezione?.avvisi.map(v=><p className="text-xs text-muted-foreground" key={v}>{t(v)}</p>)}
    {problema && <p role="alert" className="text-xs text-destructive">{problema}</p>}
    {salvata ? <p role="status" className="text-sm">{t("Variante salvata")} · {salvata}</p> :
      modificabile && (!!planimetriaId || !!onSalvaLocale) && <Button type="button" size="sm" disabled={!selezione?.aggiunti.length || salvando} onClick={()=>void applica()}>{salvando?t("Salvataggio…"):t("Applica come nuova variante")}</Button>}
  </section>;
}
