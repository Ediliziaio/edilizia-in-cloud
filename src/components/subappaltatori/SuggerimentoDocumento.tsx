import { useState, useEffect } from "react";
import { suggerisciDocumento } from "@/lib/sicurezza/suggerisciDocumento";
import { testoDocumento, parseDurcExpiry } from "@/lib/sicurezza/durcExpiry";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Button } from "@/components/ui/button";

type Props = {
  file: File | null;
  tipi: Record<string,string>;
  tipo: string;
  senzaData: boolean;
  applica: (tipo:string,data:string|null)=>void;
};

export function SuggerimentoDocumento({file,tipi,tipo,senzaData,applica}:Props) {
  const t = useT();
  const [analisi,setAnalisi] = useState<{file:File;tipo:string|null;data:string|null;ocr:boolean;errore?:boolean}>();
  const [scansione,setScansione] = useState<File|null>(null);
  const pdf = file && (/pdf/i.test(file.type)||/\.pdf$/i.test(file.name));
  const valido = file && (pdf || /^image\/(jpeg|png|webp|bmp|avif|heic|heif)$/.test(file.type)) && file.size<=20*1024**2;
  const ocr = !!file && scansione===file;
  useEffect(()=>{
    if(!valido || !file || (!pdf&&!ocr)) return;
    const controller = new AbortController();
    const {signal} = controller;
    async function leggi(f:File) {
      try {
        const testo = ocr
          ? await (await import("@/lib/sicurezza/letturaScansione")).leggiScansione(f,signal)
          : await testoDocumento(f);
        if(signal.aborted)return;
        const tipo = suggerisciDocumento(testo??"");
        setAnalisi({file:f,tipo,data:tipo==="durc"?parseDurcExpiry(testo??""):null,ocr});
      } catch {
        if(!signal.aborted)setAnalisi({file:f,tipo:null,data:null,ocr,errore:true});
      }
    }
    void leggi(file);
    return ()=>controller.abort();
  },[file,pdf,valido,ocr]);
  if(!valido||!file)return null;
  const risultato = analisi?.file===file && analisi.ocr===ocr ? analisi : null;
  if((pdf||ocr)&&!risultato)return <div role="status" className="flex flex-wrap items-center gap-2 text-xs">
    {ocr?t("Lettura della scansione sul dispositivo…"):t("Lettura del PDF…")}
    {ocr&&<Button type="button" size="sm" variant="outline" onClick={()=>setScansione(null)}>{t("Interrompi lettura")}</Button>}
  </div>;
  const key=risultato?.tipo;
  const valore=key && (key in tipi ? key : key==="visura_camerale"?"visura":key==="attestazione_soa"?"soa":null);
  const data=senzaData?risultato?.data??null:null;
  if(valore&&tipi[valore]) {
    if(valore===tipo&&!data)return <p role="status" className="text-xs text-muted-foreground">{t("Tipo rilevato")} · {t(tipi[valore])}</p>;
    return <Button type="button" variant="outline" className="h-auto w-full whitespace-normal text-primary"
      onClick={()=>applica(valore,data)}>{ocr?t("Usa suggerimento dalla scansione"):t("Usa suggerimento dal PDF")} · {t(tipi[valore])}{data?" · "+data.split("-").reverse().join("/"):""}</Button>;
  }
  return <div className="space-y-1">
    {!ocr&&<Button type="button" variant="outline" className="h-auto w-full whitespace-normal" onClick={()=>setScansione(file)}>
      {pdf?t("Leggi scansione della prima pagina"):t("Leggi testo dalla foto")}
    </Button>}
    <p role="status" className="text-xs text-muted-foreground">{!ocr?t("Il testo viene letto sul dispositivo. Puoi anche scegliere il tipo manualmente."):
      risultato?.errore?t("Scansione non disponibile. Scegli il tipo manualmente."):t("Tipo non riconosciuto. Verifica il documento manualmente.")}</p>
  </div>;
}
