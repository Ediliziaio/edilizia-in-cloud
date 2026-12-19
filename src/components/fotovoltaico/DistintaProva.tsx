import {supabase} from "@/integrations/supabase/client";
export type RigaProva={unita?:string;dettaglio?:string|null;nome:string;categoria?:string;quantita:number;prezzo:number;foto?:string|null;id?:string;stimato?:boolean};
export const imponibileProva=(righe:RigaProva[])=>righe.reduce((s,r)=>s+Math.round(r.quantita*r.prezzo*100),0)/100;

export async function distintaProva(azienda:string){
 const nomi=["Sun-Earth Mod.Titan DXM8-60H/BF 500 W.","Inverter Ibrido Monofase Weko ESX","Batteria al litio WeCo 16K0-LV","Quadro AC Fotovoltaico Fino a 6 kW (monofase)","Cavo per Stringhe FV da 6mmq","Ottimizzatore Tigo TS4-A-O","Wallbox Gewiss I-CON EVO (Monofase 7.4 kW)"];
 const {data,error}=await supabase.from("article_families").select("id,nome,descrizione,unit_of_measure,immagine_url,prezzo_base_vendita").eq("company_id",azienda).eq("attivo",true).is("deleted_at",null).or(nomi.map(n=>"nome.ilike.%"+n.split(" ")[0]+"%").join(","));
 if(error)throw error;
 const righe:RigaProva[]=nomi.map((nome,i)=>{
 const corrispondenze=data?.filter(v=>v.nome.trim().replace(/\s+/g," ")===nome);
 if(corrispondenze?.length!==1||corrispondenze[0].prezzo_base_vendita==null)throw Error("Prezzo da verificare per "+nome);
 const v=corrispondenze[0];
 return {id:v.id,nome,dettaglio:v.descrizione,unita:v.unit_of_measure??undefined,quantita:[12,1,1,1,40,1,1][i],prezzo:Number(v.prezzo_base_vendita),foto:v.immagine_url};
 });
 return [...righe,...[["Strutture e fissaggi",550],["Protezioni e accessori",250],["Posa, collaudo e pratiche",1800],["Climatizzatore monosplit",950]].map(([nome,prezzo])=>({nome:String(nome),prezzo:Number(prezzo),quantita:1,stimato:true}))];
}
export function DistintaProva({righe,onChange}:{righe:RigaProva[];onChange:(r:RigaProva[])=>void}){
 return <section className="rounded-xl border bg-white p-3 text-sm">
 <h3 className="mb-2 font-semibold">Configurazione manuale · simulazione</h3>
 <p className="mb-3 text-xs">Indica zero per escludere una voce. Le quantità sono ipotesi da confermare. I prezzi stimati sono modificabili.</p>
 {righe.map((r,i)=><div key={r.nome} className="grid grid-cols-[1fr_64px_90px] items-center gap-2 border-t py-2">
 <div>{r.nome}<small className="block text-slate-500">{r.stimato?"Stima libera":"Listino"} · {r.prezzo.toLocaleString("it-IT")} € / {i===4?"m":"pz"}</small></div>
 {(["quantita","prezzo"] as const).map(k=><input key={k} type="number" aria-label={r.nome+" "+k} className="min-w-0 rounded border p-2 text-right" min={0} step={k==="quantita"?1:.01} value={r[k]} onChange={e=>onChange(righe.map((v,j)=>j===i?{...v,[k]:Math.max(0,k==="quantita"?Math.floor(+e.target.value):Math.round(+e.target.value*100)/100),stimato:v.stimato||k==="prezzo"}:v))}/>)}
 </div>)}
 <strong>Imponibile simulato · {imponibileProva(righe).toLocaleString("it-IT")} €</strong></section>
}
