import React from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { DEMO_COMPANY_2_ID as company } from "../src/lib/constants/demoCompany";
import type { RstTemplatePdf } from "../src/types/ristrutturazione";
import { createFullRstTemplate, creaModelloPreventivo, buildRstModulePreview, enrichRistrutturazionePdf, RistrutturazionePDF } from "./rstOffline";

const out = path.resolve(process.argv[2] || "../sport-demo");
await mkdir(out, { recursive:true });
const name = "Demo Azienda 2 S.r.l.";
const drafts = [];
for (const [model,code,cliente_nome,cliente_cognome,cantiere_citta,cantiere_provincia,cantiere_cap,mq,sconto_pct] of [
  ["sport-padel","DEMO-SP-01","Circolo","Padel Demo","Padova","PD","35100",200,5],
  ["sport-calcio-rinnovo","DEMO-SP-02","Centro","Calcetto Demo","Verona","VR","37100",800,0],
  ["sport-indoor","DEMO-SP-03","Polisportiva","Aurora Demo","Vicenza","VI","36100",600,3],
] as const) {
  const template = createFullRstTemplate({
    id: "demo", company_id:company, ragione_sociale:name, font_family:"helvetica",
    default_iva_pct:22, condizioni_legali_attivo:false,
    validity_text:"Simulazione con dati fittizi e prezzi di esempio. Nessun valore contrattuale.",
  } as RstTemplatePdf,model);
  const data = buildRstModulePreview(company,template,model);
  const id = crypto.randomUUID();
  Object.assign(data.progetto, {id,code,cliente_nome,cliente_cognome,cantiere_citta,cantiere_provincia,cantiere_cap,
    cantiere_indirizzo:"Via dello Sport 12",immobile_superficie_mq:mq,sconto_pct,tipo_intervento:"altro",
    modello_snapshot:JSON.parse(JSON.stringify(creaModelloPreventivo("ristrutturazione",company,model,template)))});
  data.computo.forEach(r => Object.assign(r,{id:crypto.randomUUID(),progetto_id:id}));
  const net = Math.round(data.computo.reduce((s,r)=>s+r.quantita*r.prezzo_unitario,0)*(100-sconto_pct))/100;
  const total = Math.round(net*122)/100;
  Object.assign(data.progetto,{totale_imponibile:net,totale:total});
  const pdf = await enrichRistrutturazionePdf({...data,company:{name}});
  if(pdf.totali.totale!==total) throw Error(JSON.stringify(pdf.totali));
  const file = path.join(out,model+".pdf");
  await writeFile(file,await renderToBuffer(<RistrutturazionePDF {...pdf}/>));
  const compact = (s:string)=>s.toLowerCase().replace(/\s/g,"");
  const text = compact(execFileSync("pdftotext",[file,"-"],{encoding:"utf8"}));
  for (const token of [code,cliente_cognome,name,total.toLocaleString("it-IT",{minimumFractionDigits:2}),...data.computo.map(r=>r.descrizione)])
    if(!text.includes(compact(token))) throw Error("Assente nel PDF "+token);
  console.log(code,model,mq,net,total);
  drafts.push({progetto:data.progetto,computo:data.computo});
}
await writeFile(path.join(out,"simulazioni.json"),JSON.stringify(drafts,null,2));
