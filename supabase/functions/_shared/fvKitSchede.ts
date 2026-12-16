import {unitaFv, descrizioneClienteFv} from "./fvListino.ts";
type Voce = { prodotto_id:string|null; family_id:string|null; immagine_url:string|null; quantita:number };
type Prodotto = {id:string;name:string;description?:string;unit_of_measure?:string;family_id:string|null;pdf_scheda_url:string|null;immagine_url:string|null};
type Famiglia = {id:string;nome:string;descrizione?:string;unit_of_measure?:string;immagine_url:string|null};
type Scheda = {nome:string;url:string};
export function unisciSchede(...liste:Scheda[][]){
 return [...new Map(liste.flat().filter(s=>s.url?.trim()).map(s=>[s.url.trim(),s])).values()];
}
// Stessa selezione per configuratore, stampa e firma.
// deno-lint-ignore no-explicit-any
export async function leggiKitFv(db:any,azienda:string,kit?:string|null){
 if(!kit)return [];
 const errore=()=>new Error("Impossibile verificare i prodotti e le schede del kit.");
 const b=await db.from("bundle_prodotti").select("id").eq("company_id",azienda).eq("id",kit).maybeSingle();
 if(b.error||!b.data)throw errore();
 const righe=await db.from("bundle_voci").select("prodotto_id,family_id,immagine_url,quantita").eq("bundle_id",kit).order("sort_order");
 if(righe.error)throw errore();
 const voci:Voce[]=(righe.data??[]).filter((v:Voce)=>v.prodotto_id||v.family_id);
 const ids=voci.flatMap(v=>v.prodotto_id?[v.prodotto_id]:[]);
 const p=ids.length?await db.from("article_templates").select("id,name,description,unit_of_measure,family_id,pdf_scheda_url,immagine_url").eq("company_id",azienda).in("id",ids):{data:[]};
 if(p.error)throw errore();
 const prodotti:Prodotto[]=p.data??[];
 const famiglie=[...new Set([...voci,...prodotti].flatMap(v=>v.family_id?[v.family_id]:[]))];
 const [f,d]=famiglie.length?await Promise.all([
 db.from("article_families").select("id,nome,descrizione,custom_field_values,unit_of_measure,immagine_url").eq("company_id",azienda).in("id",famiglie),
 db.from("article_family_documents").select("family_id,url,nome").eq("company_id",azienda).in("family_id",famiglie).eq("tipo","scheda_tecnica").is("axis_value_id",null).order("created_at")
 ]):[{data:[]},{data:[]}];
 if(f.error||d.error)throw errore();
 return voci.map(v=>{
 const prodotto=prodotti.find(a=>a.id===v.prodotto_id);
 const famigliaId=prodotto?.family_id??v.family_id;
 const famiglia=(f.data as Famiglia[]).find(a=>a.id===famigliaId);
 if((v.prodotto_id&&!prodotto)||(famigliaId&&!famiglia))throw errore();
 const nome=prodotto?.name||famiglia?.nome||"Prodotto";
 const schede=unisciSchede(prodotto?.pdf_scheda_url?[{nome,url:prodotto.pdf_scheda_url}]:[],(d.data as (Scheda&{family_id:string})[]).filter(s=>s.family_id===famigliaId));
 return {nome,descrizione:descrizioneClienteFv(famiglia, prodotto?.description) ?? undefined,unita:unitaFv(prodotto?.unit_of_measure||famiglia?.unit_of_measure),famigliaId,quantita:v.quantita,foto:v.immagine_url||prodotto?.immagine_url||famiglia?.immagine_url,schede};
 });
}
