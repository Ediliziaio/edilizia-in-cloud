import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { SimulazioneMargine } from "@/components/planimetrie/SimulazioneMargine";
import { fornitureOfferta, type Costi } from "@/lib/planimetrie/filiera";
import type { RigaProposta } from "@/lib/planimetrie/preventivoDaPianta";
vi.mock("@/lib/campo/lingua/LinguaCampo",()=>({useT:()=> (s:string)=>s,intlCampo:()=>"it-IT"}));

function Prova(){
  const [righe,applica]=useState<RigaProposta[]>([{chiave:"a",gruppoId:'["p","locale","stanza"]',stanza:"Bagno",genere:"fornitura",inclusa:true,prezzo:10,quantita:3.25,nome:"Gres",unita:"mq"}]);
  const [costi,imposta]=useState<Costi>({a:"6"});
  return <><SimulazioneMargine righe={righe} costi={costi} imposta={imposta} salva={false} conserva={()=>{}} applica={applica}/>
    <output data-testid="acquisti">{fornitureOfferta(righe).materiali[0].materiale} {righe[0].prezzo} {costi.a}</output></>;
}
it("sostituisce le forniture anche in acquisti e ripristina prezzi e costi",()=>{
  render(<Prova/>);
  fireEvent.click(screen.getByLabelText("Memorizza Base"));
  fireEvent.change(screen.getByLabelText("Voce da sostituire"),{target:{value:"a"}});
  fireEvent.change(screen.getByLabelText("Materiale o servizio alternativo"),{target:{value:"Marmo"}});
  fireEvent.click(screen.getByText("Sostituisci e azzera prezzo e costo"));
  expect(screen.getByTestId("acquisti").textContent?.trim()).toBe("Marmo 0");
  fireEvent.click(screen.getByLabelText("Ripristina Base"));
  expect(screen.getByTestId("acquisti").textContent).toBe("Gres 10 6");
});
