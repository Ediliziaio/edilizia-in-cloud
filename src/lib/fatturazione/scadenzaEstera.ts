// Proponi solo date esplicite e univoche. Una data numerica estera può essere MM/GG.
export function scadenzaEstera(testo:string){
 const date=new Set<string>();
 for(const m of testo.matchAll(/\b(scadenza(?: pagamento)?|pagare entro(?: il)?|due date|payment due|fällig am|échéance)\s*[:.-]?\s*(\d{4}-\d{2}-\d{2}|\d{1,2}[./]\d{1,2}[./]\d{4})\b/gi)){
   let iso=m[2];
   if(!iso.includes("-")){
     const [d,mese,anno]=iso.split(/[./]/);
     if(/^due|^payment/i.test(m[1])&&Number(d)<=12)return "";
     iso=[anno,mese.padStart(2,"0"),d.padStart(2,"0")].join("-");
   }
   if(!Number.isFinite(Date.parse(iso))||new Date(iso).toISOString().slice(0,10)!==iso)return "";
   date.add(iso);
 }
 return date.size===1?[...date][0]:"";
}
