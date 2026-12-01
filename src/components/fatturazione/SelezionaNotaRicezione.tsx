import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Button } from "@/components/ui/button";
export type NotaRicezione = { nota_id: string; numero_fattura: string | null; data_fattura: string | null; posizione: number; riga: string; descrizione: string | null; codice: string | null; unita: string; residuo: number };
type Pagina = { unita_da_verificare?: boolean; candidati: NotaRicezione[]; altra_pagina: boolean; dopo_nota: string | null; dopo_posizione: number | null };
type Cursore = { nota: string; posizione: number } | null;
export function SelezionaNotaRicezione({ quotaId, companyId, userId, valore, onChange, disabilitato }: { quotaId: string; companyId: string; userId: string; valore: NotaRicezione | null; onChange: (nota: NotaRicezione | null) => void; disabilitato: boolean }) {
 const t=useT();
 const [cursori,setCursori]=useState<Cursore[]>([null]);const cursore=cursori[cursori.length-1];
 const query=useQuery({queryKey:['fattura-ricezione-note',companyId,userId,quotaId,cursore],queryFn:async()=>{
  const {data,error}=await supabase.rpc('fattura_ricezione_note_candidati' as never,{p_quota:quotaId,p_dopo_nota:cursore?.nota??null,p_dopo_posizione:cursore?.posizione??null} as never);
  if(error)throw error;if(!data||!Array.isArray((data as unknown as Pagina).candidati))throw new Error('Risposta non valida');return data as unknown as Pagina;
 }});
 const verificata = !query.isError && query.data?.unita_da_verificare === false;
 useEffect(() => {
  if ((query.isError || (query.data && query.data.unita_da_verificare !== false)) && valore) onChange(null);
 }, [query.isError, query.data, valore, onChange]);
 return <div className="space-y-2 rounded border p-2">
  <p>{t("Scegli una riga di nota di credito dello stesso fornitore e verifica che sia lo stesso articolo.")}</p>
  {verificata && valore && <p role="status">{t("Nota selezionata")}: {valore.numero_fattura || "—"} · {t("Riga")}: {valore.riga} · {t("Residuo nota")}: {Number(valore.residuo)} {valore.unita}</p>}
  {query.isLoading&&<p role="status">{t("Caricamento note di credito…")}</p>}
  {query.isError&&<div role="alert"><p>{t("Lettura note non disponibile. Aggiorna il servizio dati e riprova.")}</p><Button type="button" variant="outline" onClick={()=>void query.refetch()}>{t("Riprova")}</Button></div>}
  {query.data && typeof query.data.unita_da_verificare !== "boolean" ? <p role="alert">{t("Lettura note non disponibile. Aggiorna il servizio dati e riprova.")}</p> : query.data?.unita_da_verificare ? <p role="alert">{t("Unità storica non verificata: serve una verifica separata.")}</p> : verificata && query.data?.candidati.length===0&&<p>{t("Nessuna riga di nota di credito compatibile in questa pagina.")}</p>}
  {verificata && query.data?.candidati.map(n=><label key={`${n.nota_id}:${n.posizione}`} className="flex items-start gap-2 rounded border p-2">
   <input type="radio" name={`nota-${quotaId}`} checked={valore?.nota_id===n.nota_id&&valore.riga===n.riga} disabled={disabilitato} onChange={()=>onChange(n)} />
   <span>{n.numero_fattura || "—"} · {n.data_fattura || "—"} · {t("Riga")} {n.riga}: {n.descrizione || t("Articolo")} {n.codice ? `· ${n.codice}` : ""}<br />{t("Residuo nota")}: {Number(n.residuo)} {n.unita}</span>
  </label>)}
  <div className="flex flex-wrap gap-2">{verificata&&cursori.length>1&&<Button type="button" variant="outline" disabled={disabilitato} onClick={()=>setCursori(v=>v.slice(0,-1))}>{t("Pagina precedente")}</Button>}{verificata&&query.data?.altra_pagina&&query.data.dopo_nota&&query.data.dopo_posizione&&<Button type="button" variant="outline" disabled={disabilitato} onClick={()=>setCursori(v=>[...v,{nota:query.data!.dopo_nota!,posizione:query.data!.dopo_posizione!}])}>{t("Altri risultati")}</Button>}</div>
 </div>;
}
