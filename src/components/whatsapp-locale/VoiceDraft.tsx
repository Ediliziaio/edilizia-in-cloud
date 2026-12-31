import {useEffect,useRef,useState} from "react";
import {Mic} from "lucide-react";
import {IsolaRegistrazione} from "@/components/shared/IsolaRegistrazione";
import {Button} from "@/components/ui/button";
import {toast} from "sonner";

// Mono PCM, 16 kHz. A 120 s recording stays below 4 MB.
export function voiceWav(samples:Float32Array){
  const payload=new ArrayBuffer(44+samples.length*2), view=new DataView(payload);
  const label=(offset:number,s:string)=>new Uint8Array(payload).set(new TextEncoder().encode(s),offset);
  label(0,"RIFF");label(8,"WAVEfmt ");label(36,"data");
  for(const [offset,n] of [[4,payload.byteLength-8],[16,16],[24,16000],[28,32000],[40,payload.byteLength-44]]) view.setUint32(offset,n,true);
  for(const [offset,n] of [[20,1],[22,1],[32,2],[34,16]]) view.setUint16(offset,n,true);
  samples.forEach((v,j)=>view.setInt16(44+j*2,Math.round(Math.max(-1,Math.min(1,v))*32767),true));
  return new File([payload],"vocale.wav",{type:"audio/wav"});
}

export function VoicePreview({file}:{file:File}){
  const ref=useRef<HTMLAudioElement>(null);
  useEffect(()=>{
    const url=URL.createObjectURL(file);
    if(ref.current) ref.current.src=url;
    return ()=>URL.revokeObjectURL(url);
  },[file]);
  return <audio controls aria-label="Ascolta prima di inviare" className="order-first h-10 w-full" ref={ref}/>;
}

export function VoiceDraft({disabled,attach,lock}:{disabled:boolean;attach:(file:File)=>void;lock:(v:boolean)=>void}){
  const [phase,set]=useState<"idle"|"wait"|"record">("idle");
  const [seconds,setSeconds]=useState(0);
  useEffect(()=>{
    if(phase!=="record")return;
    const from=Date.now();
    const tick=window.setInterval(()=>setSeconds(Math.min(120,Math.floor((Date.now()-from)/1000))),250);
    return ()=>window.clearInterval(tick);
  },[phase]);
  const recorder=useRef<MediaRecorder|null>(null);
  const token=useRef(0);
  const timer=useRef<number|undefined>(undefined);
  const stop=()=>{
    clearTimeout(timer.current);
    const rec=recorder.current;
    if(rec?.state==="recording") rec.stop();
    rec?.stream.getTracks().forEach(t=>t.stop());
    recorder.current=null;
  };
  useEffect(()=>()=>{token.current++;stop()},[]);
  async function start(){
    if(disabled || phase!=="idle") return;
    const run=++token.current;
    const done=()=>{if(token.current===run){set("idle");lock(false)}};
    set("wait");lock(true);
    let stream:MediaStream|undefined;
    try{
      stream=await navigator.mediaDevices.getUserMedia({audio:true});
      if(run!==token.current){stream.getTracks().forEach(t=>t.stop());return;}
      const rec=new MediaRecorder(stream);
      recorder.current=rec;
      const parts:Blob[]=[];
      rec.ondataavailable=e=>parts.push(e.data);
      rec.onstop=async()=>{
        if(run!==token.current)return;
        stop();set("wait");
        try{
          const ctx=new OfflineAudioContext(1,1,16000);
          const audio=await ctx.decodeAudioData(await new Blob(parts).arrayBuffer());
          if(run===token.current)attach(voiceWav(audio.getChannelData(0).subarray(0,1920000)));
        }catch{if(run===token.current)toast.error("Registrazione non disponibile. Riprova.");}
        finally{done();}
      };
      rec.start();setSeconds(0);set("record");timer.current=window.setTimeout(stop,120000);
    }catch{
      stream?.getTracks().forEach(t=>t.stop());
      if(run===token.current)toast.error("Microfono non disponibile. Controlla i permessi del browser.");
      done();
    }
  }
  if(!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder==="undefined")return null;
  if(phase==="idle")return <Button size="icon" className="h-8 w-8" variant="ghost" aria-label="Registra audio, massimo 2 minuti" disabled={disabled} onClick={()=>void start()}><Mic className="h-4 w-4"/></Button>;
  const discard=()=>{token.current++;stop();set("idle");lock(false)};
  if(phase==="record")return <div className="order-first flex w-full justify-center p-1.5">
    <IsolaRegistrazione secondi={seconds} massimo={120} flusso={()=>recorder.current?.stream} onFerma={stop} onScarta={discard}/>
  </div>;
  return <div className="order-first flex w-full items-center gap-2 p-1 text-xs" role="status">
    Preparazione audio…
    <Button size="sm" variant="ghost" onClick={discard}>Annulla</Button>
  </div>;
}
