type Fattura = {
  status: string | null; document_type?: string | null; total: number | string | null;
  paid_amount?: number | string | null; client_company_name?: string | null;
  client_email?: string | null; invoice_number?: string | number | null; due_date?: string | null;
};

type Rata = {status:string|null; due_date:string|null; amount:number|null; paid_amount:number|null; piano_nc_da_verificare?:boolean|null};
export function avvisoScadenza(f: Fattura, oggi: string, rate:Rata[]=[], storni:number[]=[]) {
  if (!f.due_date || f.due_date >= oggi || /^(paid|pagata|cancelled|canceled|annullata|draft|bozza|credited|void|rejected)$/i.test(f.status ?? "")
    || /credit|TD04|TD08/i.test(f.document_type ?? "")) return null;
  const totale = Math.round(Number(f.total)*100);
  const pagato = Math.round(Number(f.paid_amount ?? 0)*100);
  if (!Number.isSafeInteger(totale) || !Number.isSafeInteger(pagato) || pagato < 0 || totale <= pagato) return null;
  const credito = storni.reduce((a,b)=>a+Math.round(Math.abs(b)*100),0);
  const residuo = totale-pagato-credito;
  if (!Number.isSafeInteger(residuo) || residuo<=0 || rate.some(r=>r.piano_nc_da_verificare)) return null;
  let scaduto = residuo;
  if (rate.length) {
    scaduto = 0;
    for (const r of rate) {
      if (!r.due_date || r.due_date>=oggi || /^(pagata|pagato|paid|annullata|stornata|incassata|cancelled)$/i.test(r.status??"")) continue;
      scaduto+=Math.max(0,Math.round(Number(r.amount)*100)-Math.round(Number(r.paid_amount??0)*100));
    }
    if (!Number.isSafeInteger(scaduto) || scaduto<=0) return null;
    scaduto=Math.min(scaduto,residuo);
  }
  const eur = (c:number) => (c/100).toLocaleString("it-IT",{style:"currency",currency:"EUR"});
  const numero = String(f.invoice_number ?? "").trim();
  const cliente = f.client_company_name?.trim() || f.client_email?.trim() || "Cliente non indicato";
  const data = f.due_date.split("-").reverse().join("/");
  return {cliente, numero, email:f.client_email?.trim() || "", riepilogo:[
    [numero ? "Fattura n. "+numero : "Fattura", "scadenza "+data].join(" · "),
    "Totale "+eur(totale)+" · Incassato "+eur(pagato)+(credito?" · Storni "+eur(credito):"")+" · Residuo "+eur(residuo)
      +(scaduto<residuo?" · Di cui scaduto "+eur(scaduto):"")
  ].join("\n")};
}
