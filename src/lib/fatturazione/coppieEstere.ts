import type {Riga} from "./verificaEstere";

export function coppieEstere(rows:Riga[]){
  return rows.flatMap(pdf=>{
    if(pdf.tipo!=="pdf"||pdf.stato!=="Coppia PDF/XML"||pdf.collegati.length!==1)return [];
    const xml=rows[pdf.collegati[0]-1];
    if(xml?.tipo!=="xml"||xml.stato!==pdf.stato||xml.valuta!=="EUR"||
      !xml.netto||!xml.iva||Number(xml.iva)!==0||Number(xml.netto)!==Number(pdf.importo))return [];
    return [{pdf,xml}];
  });
}
export type Coppia=ReturnType<typeof coppieEstere>[number];
export type VerificaCoppia=(c:Coppia,piva:string,conferma:boolean)=>Promise<{id?:string;stato:string}>;

// Una risposta persa può nascondere una transazione conclusa. Rileggere senza riscrivere.
export async function verificaConRecupero(verifica:VerificaCoppia,c:Coppia,piva:string,scrivi:boolean){
  try{return await verifica(c,piva,scrivi)}
  catch{
    if(scrivi){
      try{
        const riscontro=await verifica(c,piva,false);
        if(riscontro.id&&riscontro.stato==="Già registrata")return riscontro;
      }catch{ /* Il registro può essere ancora indisponibile. */ }
    }
    return {stato:"Esito incerto · verifica nel registro prima di riprovare",id:undefined};
  }
}
