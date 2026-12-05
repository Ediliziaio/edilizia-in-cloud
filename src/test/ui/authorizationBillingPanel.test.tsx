import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {render,screen} from "@testing-library/react";
import {describe,it,expect,vi} from "vitest";
import {FatturaElettronicaPannello} from "@/components/fatturazione/FatturaElettronicaPannello";
import type {DocumentoFiscale} from "@/types/fatturazione";
const doc={id:"document",company_id:"company",tipo:"fattura",stato:"emessa",numero:"1/250",data_emissione:"2026-12-05",trasmissione:"sdi",totale_da_pagare:122,importo_pagato:0} as DocumentoFiscale;
const draw=(state=doc,authorization?:{send:boolean;recover:boolean;emit:boolean;export:boolean})=>render(<QueryClientProvider client={new QueryClient()}><FatturaElettronicaPannello doc={state} azienda={null} tipoLabel="Fattura" onInvia={vi.fn()} onAggiorna={vi.fn()} onEsportaXml={vi.fn()} authorization={authorization}/></QueryClientProvider>);
describe("fiscal panel applies only the selected activity",()=>{
 it("preserves every existing endpoint button when no overlay is supplied",()=>{
  draw();expect(screen.getByRole("button",{name:"Invia allo SDI"})).toBeEnabled();expect(screen.getByRole("button",{name:"Esporta XML"})).toBeEnabled();
 });
 it("denies send and artifact export while retaining the fiscal status",()=>{
  draw(doc,{send:false,recover:true,emit:true,export:false});
  expect(screen.queryByRole("button",{name:"Invia allo SDI"})).not.toBeInTheDocument();
  expect(screen.getByRole("button",{name:"Esporta XML"})).toBeDisabled();expect(screen.getByRole("button",{name:"Scarica PDF da XML"})).toBeDisabled();
  expect(screen.getByLabelText("Stato fattura elettronica")).toBeInTheDocument();
 });
 it("keeps a normal status refresh after recovery denial",()=>{
  draw({...doc,stato:"inviata_sdi",sdi_stato:"AT",sdi_id_trasmissione:"native-transmission"},{send:false,recover:false,emit:false,export:true});
  expect(screen.getByRole("button",{name:"Aggiorna stato"})).toBeEnabled();
 });
});
