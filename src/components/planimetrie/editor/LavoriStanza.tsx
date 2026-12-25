import { CompletaVoceStudioDialog } from "../CompletaVoceStudioDialog";
import { aggiornaVoceStudio } from "@/lib/planimetrie/completaVoceStudio";
import type { RigaStudio } from "@/lib/planimetrie/studioImmobiliare";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { nomiAmbienti } from "@/lib/planimetrie/nomiAmbienti";
import { importiLavorazioni, studioVariante } from "@/lib/planimetrie/studioImmobiliare";
import { proponiPrezzo, type FontiPrezzi } from "@/lib/planimetrie/prezziProposti";
import { eAmbienteInterno, type Planimetria, type Proposta } from "../../../../shared/planimetrie/modello";
import { codiciLocale, lavoriLocale, pacchetti, type CodiceLocale, type PacchettiLocali } from "../../../../shared/planimetrie/pacchettiLocali";
import type { Pianta } from "./adattatore";

function useStudioLocale(anteprima:Planimetria,variante:string){
  return useMemo(()=>studioVariante(anteprima,variante),[anteprima,variante]);
}

export function LavoriStanza({documento,livello,variante,iniziale,costi,fonti,applica,chiudi,finitura}:{
  documento:Planimetria; livello:string; variante:string; iniziale?:string; costi:boolean;
  /** Le voci senza prezzo nascono quotate, come nel riepilogo del progetto. Il prezzo scritto qui vince sempre. */
  fonti?:FontiPrezzi;
  applica:(modifica:Pick<Pianta,"pacchettiLocali"|"prezziProgetto"|"riscontriLocali">)=>void;
  chiudi:()=>void; finitura?:(id:string)=>void;
}) {
  const t=useT();
  const piano=documento.livelli.find(l=>l.id===livello)!;
  const proposta=piano.proposte.find(p=>p.id===variante);
  const base:Proposta=proposta??{...piano.fatto,id:variante,nome:"Progetto"};
  const locali=base.locali.filter(eAmbienteInterno);
  const nomi=nomiAmbienti(locali);
  const [id,scegli]=useState(iniziale??locali[0]?.id);
  const [piani,imposta]=useState<PacchettiLocali>(base.pacchettiLocali??{});
  const [voce,apriVoce]=useState<RigaStudio>();
  const [riscontri,impostaRiscontri]=useState(base.misureLavorazioni);
  const [assegnati,assegna]=useState(base.prezziLavorazioni);
  const [tariffe,scrivi]=useState<Record<string,string>>({});
  const [tutti,estendi]=useState(false);
  const [dettagli,visualizza]=useState(false);
  const [filtro,filtra]=useState<"tutte"|"misure"|"prezzi">("tutte");
  const [inModifica,attiva]=useState<string>();
  const [uscita,confermaUscita]=useState(false);
  const [modificato,modifica]=useState(false);
  const [sfrido,cambiaSfrido]=useState(String(piani[id]?.sfrido??10));
  const percentuale=Number(sfrido.replace(",","."));
  const voci=piani[id]?.voci??[];
  const erroreSfrido=voci.includes("fornitura") && (!/^\d{1,3}([.,]\d{1,2})?$/.test(sfrido)||percentuale>100);
  const aggiornati=useMemo(()=>{
    const nuova={...piani};
    if(tutti) for(const l of locali) {
      if(l.id===id) continue;
      const codici=[...new Set([...(piani[l.id]?.voci??[]),...voci])];
      if(codici.length) nuova[l.id]={voci:codici,sfrido:piani[l.id]?.voci.includes("fornitura")?piani[l.id].sfrido:piani[id]?.sfrido??10};
    }
    return nuova;
  },[piani,tutti,id,base.locali]);
  const anteprima=useMemo(()=>{
    const nuova={...base,pacchettiLocali:aggiornati,misureLavorazioni:riscontri,prezziLavorazioni:assegnati};
    const proposte=proposta?piano.proposte.map(p=>p===proposta?nuova:p):[...piano.proposte,nuova];
    return {...documento,livelli:documento.livelli.map(l=>l===piano?{...l,proposte}:l)};
  },[documento,livello,variante,aggiornati,riscontri,assegnati]);
  const studio=useStudioLocale(anteprima,variante);
  const prezzi={...assegnati};
  const prezzoValido=(valore:string)=>!valore || /^\d{1,8}([.,]\d{1,2})?$/.test(valore);
  const errore=costi && studio.righe.some(r=>r.livelloId===livello && r.riferimento?.tipo==="locale" &&
    Object.hasOwn(tariffe,r.id) && !prezzoValido(tariffe[r.id].trim()));
  const righe=studio.righe.filter(r=>r.livelloId===livello && r.riferimento?.tipo==="locale").map(r=>{
    if(!costi || !Object.hasOwn(tariffe,r.id))return r;
    const valore=tariffe[r.id].trim();
    if(!valore) delete prezzi[r.id];
    else if(!prezzoValido(valore))delete prezzi[r.id];
    else prezzi[r.id]={importo:Number(valore.replace(",",".")),unita:r.unita,fonte:"Prezzo manuale di progetto",tariffa:""};
    return {...r,prezzo:prezzi[r.id]};
  }).filter(r=>tutti||r.riferimento?.id===id).map(r=>{
    const proposto=costi && fonti && !r.prezzo ? proponiPrezzo(r,fonti) : null;
    return proposto ? {...r,prezzo:proposto,proposto:true} : {...r,proposto:false};
  });
  const riepilogo=importiLavorazioni(righe);
  const visibili=righe.filter(r=>filtro==="tutte" || (filtro==="misure"
    ? r.quantita===null : r.prezzo?.unita!==r.unita || r.id===inModifica));
  function annulla(){
    if(modificato || (tutti && voci.length)) confermaUscita(true);
    else chiudi();
  }
  function configura(lista:CodiceLocale[],scarto=piani[id]?.sfrido??10) {
    filtra("tutte");
    const nuovi={...piani};
    if(lista.length) nuovi[id]={voci:lista,sfrido:scarto};
    else delete nuovi[id];
    imposta(nuovi); modifica(true);
  }
  const stanza=locali.find(l=>l.id===id);
  const estendibile=locali.length>1;
  const disabilitato=!stanza||errore||erroreSfrido||(!modificato&&(!tutti||!voci.length));
  function conferma(){
    if(disabilitato)return;
    applica({pacchettiLocali:aggiornati,...(costi&&(assegnati!==base.prezziLavorazioni||Object.keys(tariffe).length)?{prezziProgetto:prezzi}:{}),
      ...(riscontri!==base.misureLavorazioni?{riscontriLocali:riscontri}:{})});
    chiudi();
  }
  return <Dialog open onOpenChange={v=>{if(!v&&!voce)annulla();}}>
    <DialogContent className="max-h-[92dvh] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden sm:max-w-3xl">
      <DialogHeader className="text-left">
        <DialogTitle>{t("Lavori nella stanza")}</DialogTitle>
        <DialogDescription>{t("Combina i pacchetti, poi controlla misure e prezzi. Le scelte restano in anteprima finché non le applichi.")}</DialogDescription>
      </DialogHeader>
      <div className="min-h-0 min-w-0 space-y-3 overflow-y-auto">
      {!stanza?<p role="alert">{t("Seleziona un ambiente interno del progetto.")}</p>:<>
        <div className="flex flex-wrap items-center gap-3">
          <select aria-label={t("Ambiente di progetto")} className="h-10 min-w-0 flex-1 basis-52 rounded-lg border bg-background px-2 text-sm" value={id}
            disabled={tutti||errore||erroreSfrido} onChange={e=>{filtra("tutte");scegli(e.target.value);cambiaSfrido(String(piani[e.target.value]?.sfrido??10));}}>
            {locali.map(l=><option key={l.id} value={l.id}>{nomi.get(l.id)} · {piano.nome}</option>)}
          </select>
          {estendibile && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={tutti} onChange={e=>{filtra("tutte");estendi(e.target.checked);}}/>{t("Aggiungi anche alle altre stanze del piano")}</label>}
        </div>
        {tutti && <p className="text-xs text-orange-800">{t("Le voci selezionate si sommano alle scelte delle altre stanze. Controlla ogni ambiente prima di applicare.")}</p>}
        <div className="flex flex-wrap gap-1.5">
          {pacchetti.map(p=><Button size="sm" type="button" key={p.nome} variant="outline"
            aria-pressed={p.voci.every(v=>voci.includes(v))} className="aria-pressed:border-blue-500 aria-pressed:bg-blue-50"
            onClick={()=>configura([...new Set([...voci,...p.voci])])}>{t(p.nome)}</Button>)}
          <Button size="sm" type="button" variant="ghost" disabled={!voci.length} onClick={()=>configura([])}>{t("Azzera scelte")}</Button>
        </div>
        <div className="grid min-w-0 gap-4 sm:grid-cols-[2fr_3fr]">
          <Button type="button" className="sm:hidden" variant="outline" aria-expanded={dettagli} onClick={()=>visualizza(!dettagli)}>
            {dettagli?t("Nascondi scelte"):t("Personalizza voci e sfrido")} · {voci.length}
          </Button>
          <div className={dettagli?"min-w-0":"hidden min-w-0 sm:block"}>
            <h3 className="mb-1 text-sm font-semibold">{t("Personalizza")} · {voci.length}</h3>
            {codiciLocale.map(k=><label key={k} className="flex cursor-pointer items-start gap-2 py-1.5 text-sm">
              <input type="checkbox" className="mt-1" checked={voci.includes(k)} onChange={e=>configura(e.target.checked?[...voci,k]:voci.filter(v=>v!==k))}/>
              {t(lavoriLocale[k])}
            </label>)}
            {voci.includes("fornitura") && <label className="mt-2 block text-xs">{t("Sfrido proposto (%)")}
              <Input inputMode="decimal" value={sfrido} aria-invalid={erroreSfrido} onChange={e=>{
                const x=e.target.value,n=Number(x.replace(",","."));
                cambiaSfrido(x);if(Number.isFinite(n)&&n>=0&&n<=100)configura(voci,n);
              }}/>
              {erroreSfrido?t("Inserisci da 0 a 100, fino a due decimali."):t("Le forniture già configurate mantengono il proprio sfrido.")}
            </label>}
          </div>
          <div className="min-w-0 space-y-2">
            <div role="status" className="rounded-xl bg-blue-50 p-3 text-sm text-blue-950">
              <strong>{tutti? t("Intero piano")+" · "+locali.length+" "+t("ambienti"):nomi.get(id)}</strong>
              {costi && riepilogo.importo!==null && <p>{riepilogo.daMisurare||riepilogo.daQuotare?t("Importo parziale"):t("Totale")} · {formatCurrency(riepilogo.importo)}</p>}
              {righe.length>0 && <div role="group" aria-label={t("Filtra lavorazioni")} className="mt-2 flex flex-wrap gap-1">
                {(["tutte","misure","prezzi"] as const).map(k=>(k!=="prezzi"||costi) &&
                  <button type="button" key={k} aria-pressed={filtro===k} disabled={errore}
                    className="rounded-md bg-white px-2 py-1.5 text-xs font-medium aria-pressed:bg-blue-700 aria-pressed:text-white"
                    onClick={()=>{filtra(k);attiva(undefined);}}>
                    {k==="tutte"?t("Tutte"):k==="misure"?t("Da misurare"):t("Da quotare")} · {k==="tutte"?righe.length:k==="misure"?riepilogo.daMisurare:riepilogo.daQuotare}
                  </button>)}
              </div>}
            </div>
            <p className="text-xs text-muted-foreground">{t("Le voci del disegno prevalgono sulle proposte. Per le reti e gli apparecchi disegnati controlla anche il computo del piano.")}</p>
            {studio.sovrapposti.length>0 && <p role="alert">{t("Controlla i locali sovrapposti prima di usare le quantità.")}</p>}
            {finitura && !tutti && (voci.includes("posa")||voci.includes("fornitura")) &&
              <><Button type="button" size="sm" variant="outline" className="w-full" disabled={errore||erroreSfrido}
                onClick={()=>{if(!disabilitato)conferma();else chiudi();finitura(id);}}>
                {t("Applica e scegli il pavimento")}
              </Button>
              {costi && <p className="text-xs text-muted-foreground">{t("Se cambi materiale, ricontrolla i prezzi di posa e fornitura.")}</p>}</>}
            {errore && <p role="alert">{t("Controlla i prezzi. Usa importi positivi o zero e fino a due decimali.")}</p>}
            <div className="max-h-[36dvh] sm:max-h-[44dvh] divide-y overflow-auto rounded-lg border px-3">
              {!righe.length && <p className="py-4 text-sm">{t("Scegli le lavorazioni per vedere quantità e criteri di calcolo.")}</p>}
              {righe.length>0 && !visibili.length && <div className="py-4 text-sm">
                {filtro==="misure"?t("Tutte le voci hanno una quantità."):t("Tutte le voci hanno un prezzo.")}
                <Button type="button" variant="link" onClick={()=>filtra("tutte")}>{t("Mostra tutte")}</Button>
              </div>}
              {visibili.map(r=><div key={r.id} className="space-y-1 py-2 text-xs">
                <p className="break-words font-medium">{r.descrizione}</p>
                <p className="text-muted-foreground">{r.criterio}</p>
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <strong>{r.quantita===null?t("Da verificare"):(r.stimata?"≈ ":"")+r.quantita.toLocaleString("it-IT")+" "+r.unita}</strong>
                  {costi && <label className="flex items-center gap-1">€/{r.unita}
                    <Input className="h-8 w-24" aria-label={t("Prezzo unitario")+" "+r.descrizione} inputMode="decimal"
                      placeholder={r.proposto?r.prezzo!.importo.toString().replace(".",","):"—"}
                      onFocus={()=>attiva(r.id)} onBlur={()=>attiva(undefined)}
                      value={tariffe[r.id]??(r.proposto?"":r.prezzo?.importo.toString().replace(".",","))??""}
                      onChange={e=>{scrivi({...tariffe,[r.id]:e.target.value});modifica(true);}}/>
                  </label>}
                </div>
                {r.proposto && <p className="text-muted-foreground">{r.prezzo!.fonte}</p>}
                {costi && r.quantita!==null && r.prezzo?.unita===r.unita &&
                  <p className="text-right font-semibold text-blue-800">{t("Importo")} · {formatCurrency(importiLavorazioni([r]).importo!)}</p>}
                {costi && r.id.startsWith("pacchetto-") && <button type="button" className="mt-1 text-left font-medium text-blue-700 underline"
                  onClick={()=>apriVoce(r)} aria-label={t("Misura e listino")+" · "+r.descrizione}>{t("Misura e listino")}</button>}
              </div>)}
            </div>
          </div>
        </div>
      </>}
      </div>
      {voce && costi && <CompletaVoceStudioDialog riga={voce} puoPrezzo onClose={()=>apriVoce(undefined)}
        onSalva={async scelte=>{
          const geometria=studioVariante(anteprima,variante,"integrazione",false).righe.find(r=>r.id===voce.id&&r.livelloId===livello);
          if(!geometria)throw new Error(t("Riapri la lavorazione."));
          const prossimo=aggiornaVoceStudio(anteprima,variante,"integrazione",geometria,scelte)
            .livelli.find(l=>l.id===livello)!.proposte.find(p=>p.id===variante)!;
          if(scelte.misura!==undefined)impostaRiscontri(prossimo.misureLavorazioni);
          if(scelte.prezzo!==undefined){
            assegna(prossimo.prezziLavorazioni);
            const altri={...tariffe};delete altri[voce.id];scrivi(altri);
          }
          modifica(true);
        }}/>}
      {uscita ? <DialogFooter className="items-center">
        <p role="alert" className="mr-auto text-sm">{t("Scartare le modifiche non applicate?")}</p>
        <Button type="button" variant="outline" onClick={()=>confermaUscita(false)}>{t("Continua a modificare")}</Button>
        <Button type="button" variant="destructive" onClick={chiudi}>{t("Scarta modifiche")}</Button>
      </DialogFooter> : <DialogFooter>
        <Button type="button" variant="outline" onClick={annulla}>{t("Annulla")}</Button>
        <Button type="button" disabled={disabilitato} onClick={conferma}>{t("Applica al progetto")}</Button>
      </DialogFooter>}
    </DialogContent>
  </Dialog>;
}
