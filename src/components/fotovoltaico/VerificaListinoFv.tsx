import {stimaKit} from "@/lib/fotovoltaico/stimaKit";
import {useQuery} from "@tanstack/react-query";
import {useState} from "react";
import {supabase} from "@/integrations/supabase/client";
import {tariffaOrariaFv,unitaFv} from "../../../supabase/functions/_shared/fvListino";
import {prezziListinoFv} from "@/lib/fotovoltaico/prezziListino";

async function controlla(azienda:string){
 async function pagine<T>(leggi:(da:number,a:number)=>PromiseLike<{data:T[]|null;error:unknown}>) {
   const righe:T[]=[];
   for(;;){
     const {data,error}=await leggi(righe.length,righe.length+199);
     if(error||!data)throw Error("Lettura incompleta");
     righe.push(...data);
     if(data.length<200)return righe;
   }
 }
 const [famiglie,macro,articoli,tariffe,kit,schede,varianti]=await Promise.all([
 pagine((i,j)=>supabase.from("article_families").select("id,nome,descrizione,immagine_url,macrocategoria_id,unit_of_measure,prezzo_base_vendita,prezzo_base_acquisto,prezzo_base_mode,sconto_fornitore_1,sconto_fornitore_2,markup_tipo,markup_valore,attivo,deleted_at").eq("company_id",azienda).order("id").range(i,j)),
 pagine((i,j)=>supabase.from("listino_macrocategorie").select("id,nome,attivo,tipologia,fv_categoria").eq("company_id",azienda).order("id").range(i,j)),
 pagine((i,j)=>supabase.from("articoli_native").select("id,listino_family_id,categoria_fv,attivo,descrizione,potenza_w,potenza_kw,capacita_kwh,prezzo_vendita").eq("company_id",azienda).not("categoria_fv","is",null).order("id").range(i,j)),
 pagine((i,j)=>supabase.from("tariffe_aziendali").select("id,nome,attiva,attivo,vertical_associato,unita,unita_fatturazione,prezzo_vendita,prezzo_costo").eq("company_id",azienda).order("id").range(i,j)),
 pagine((i,j)=>supabase.from("bundle_prodotti").select("id,nome,created_at,descrizione,is_template,fv_accumulo_kwh,attivo,vertical,fv_kwp,prezzo_offerta,bundle_voci(prodotto_id,family_id,tariffa_id,quantita)").eq("company_id",azienda).order("id").range(i,j)),
 pagine((i,j)=>supabase.from("article_family_documents").select("id,family_id,url").eq("company_id",azienda).eq("tipo","scheda_tecnica").is("axis_value_id",null).order("id").range(i,j)),
 pagine((i,j)=>supabase.from("article_templates").select("id,name,attivo,family_id,pdf_scheda_url").eq("company_id",azienda).order("id").range(i,j))
 ]);
 const righeDirette=new Map<string,number>();
 const attivi=kit.filter(k=>k.attivo);
 for(let i=0;i<attivi.length;i+=40){
   const ids=attivi.slice(i,i+40).map(k=>k.id);
   const voci=await pagine((da,a)=>supabase.from("bundle_voci").select("id,bundle_id").in("bundle_id",ids).order("id").range(da,a));
   for(const v of voci)righeDirette.set(v.bundle_id,(righeDirette.get(v.bundle_id)??0)+1);
 }
 const vuoti=attivi.filter(k=>!k.bundle_voci.length);
 const stime=vuoti.map(k=>stimaKit(k,articoli));
 const riepilogo = [stime.filter(r=>r[0]?.id).length+" kit con pannello identificato",stime.filter(r=>r.length>1&&r.every(x=>x.id)).length+" con tutte le righe lette abbinate",righeDirette.size+" kit con righe dirette",attivi.filter(k=>k.bundle_voci.length!==(righeDirette.get(k.id)??0)).length+" differenze",new Set(vuoti.map(k=>k.created_at)).size+" istanti di creazione dei kit vuoti",vuoti.filter(k=>k.descrizione?.trim()).length+" con testo",vuoti.filter(k=>k.is_template).length+" modelli"].join(" · ");
 const attive=famiglie.filter(f=>f.attivo&&!f.deleted_at);
 const accessibili=new Set(attive.map(f=>f.id));
 const compatibili=tariffe.filter(t=>t.attivo&&tariffaOrariaFv(t)&&[null,"generico","fotovoltaico"].includes(t.vertical_associato));
 const elenco:{nome:string;tipo:string;esito:string;note:string}[]=[];
 const aggiungi=(nome:string,tipo:string,esito:string,...note:(string|false|null|undefined)[])=>elenco.push({nome,tipo,esito,note:note.filter(Boolean).join(" · ")});
 for(const f of attive){
 const m=macro.find(x=>x.id===f.macrocategoria_id);
 const slot=m?.attivo&&m.tipologia==="fotovoltaico"?m.fv_categoria:null;
 const a=articoli.find(x=>x.listino_family_id===f.id&&x.attivo);
 const {prezzo,prezzo_acquisto}=prezziListinoFv(f);
 aggiungi(f.nome,"Prodotto", (a?.categoria_fv||"Extra")+" · "+unitaFv(f.unit_of_measure),
 !!slot&&!a&&"Non sincronizzato",!!a&&a.categoria_fv!==slot&&"Categoria diversa",
 !f.descrizione?.trim()&&"Senza descrizione",!f.immagine_url&&"Senza foto",
 !schede.some(s=>s.family_id===f.id&&s.url)&&"Senza scheda famiglia",
 !(Number(prezzo)>0)&&"Verifica vendita",prezzo_acquisto==null&&"Costo assente",
 prezzo!=null&&prezzo_acquisto!=null&&prezzo<prezzo_acquisto&&"Sotto costo",
 !!a&&prezzo!=null&&Math.abs(Number(a.prezzo_vendita)-prezzo)>.005&&"Prezzo FV diverso");
 }
 for(const a of articoli.filter(x=>x.attivo)){
 const dato=a.categoria_fv==="pannello"?a.potenza_w:a.categoria_fv==="inverter"?a.potenza_kw:a.categoria_fv==="accumulo"?a.capacita_kwh:1;
 aggiungi(a.descrizione,"Componente",(a.categoria_fv||"—")+" · "+(a.potenza_kw??a.potenza_w??a.capacita_kwh??"—")+" · "+a.prezzo_vendita+" €",!(Number(dato)>0)&&"Specifica mancante",!!a.listino_family_id&&!accessibili.has(a.listino_family_id)&&"Famiglia non attiva");
 }
 for(const v of varianti.filter(x=>x.attivo))aggiungi(v.name,"Variante","Listino",!!v.family_id&&!accessibili.has(v.family_id)&&"Famiglia non attiva");
 for(const t of tariffe)aggiungi(t.nome,"Tariffa",compatibili.includes(t)?"Oraria FV":!t.attivo||t.attiva===false?"Inattiva":t.unita_fatturazione||t.unita,compatibili.includes(t)&&!(Number(t.prezzo_vendita)>0)&&"Verifica vendita",compatibili.includes(t)&&Number(t.prezzo_vendita)<Number(t.prezzo_costo)&&"Sotto costo");
 for(const k of kit.filter(x=>x.attivo)){
 const v=k.bundle_voci;
 aggiungi(k.nome,"Kit",v.length+" righe · "+k.created_at.slice(0,19)+" · "+k.prezzo_offerta+" €",!v.length&&("Da confermare · "+(stime[vuoti.indexOf(k)]?.map(r=>r.quantita+" × "+r.nome+" ("+r.motivo+")").join(" · ")||"Descrizione non leggibile")),v.some(x=>!(x.quantita>0))&&"Quantità non valida",v.some(x=>x.family_id&&!accessibili.has(x.family_id)||x.prodotto_id&&!varianti.some(p=>p.id===x.prodotto_id&&p.attivo)||x.tariffa_id&&!tariffe.some(t=>t.id===x.tariffa_id&&t.attivo&&t.attiva!==false)||!(x.family_id||x.prodotto_id||x.tariffa_id))&&"Voce da verificare");
 }
 return {elenco,riepilogo,totali:[famiglie.length+" famiglie",attive.length+" attive",varianti.length+" varianti",articoli.filter(a=>a.attivo).length+" componenti FV",compatibili.length+"/"+tariffe.length+" tariffe orarie FV",kit.filter(k=>k.attivo).length+" kit attivi"].join(" · ")};
}
export function VerificaListinoFv({azienda}:{azienda:string}){
 const [aperto,apri]=useState(false),[cerca,filtra]=useState("");
 const q=useQuery({queryKey:["verifica-listino-fv-v3",azienda],enabled:aperto,queryFn:()=>controlla(azienda),retry:false});
 const righe=q.data?.elenco.filter(x=>Object.values(x).join(" ").toLowerCase().includes(cerca.toLowerCase()))??[];
 return <details onToggle={e=>apri(e.currentTarget.open)} className="bg-white px-4 py-1 text-xs"><summary className="cursor-pointer">Verifica listino FV</summary>
 {q.isError?"Errore di lettura del catalogo":!q.data?"Analisi…":<>
 <p>{q.data.totali}</p><p>{q.data.riepilogo}</p>
 <input className="border p-1 w-72" placeholder="Filtra controlli del listino" value={cerca} onChange={e=>filtra(e.target.value)}/> {righe.length} risultati
 <div className="max-h-52 overflow-auto"><table className="w-full text-left"><thead className="sticky top-0 bg-slate-100"><tr><th>Tipo</th><th>Nome</th><th>Utilizzo</th><th>Controlli</th></tr></thead><tbody>{righe.map((r,i)=><tr className="border-b" key={i}><td>{r.tipo}</td><td>{r.nome}</td><td>{r.esito}</td><td className="text-orange-800">{r.note||"—"}</td></tr>)}</tbody></table></div></>}</details>
}
