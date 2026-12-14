import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { VerificaMargini } from "@/components/orders/generali/unita/VerificaMargini";
import { controlloMargini, simulaMargini } from "@/lib/orders/generali/verificaMargini";
import { confrontoUnita } from "@/lib/orders/generali/confrontoUnita";
import { leggiElencoUnita } from "@/lib/orders/generali/unita";
import { contiUnita } from "@/lib/orders/generali/unitaConti";
import type { Confronto } from "@/lib/orders/generali/pianoConti";
afterEach(cleanup);
const e = leggiElencoUnita({
  permessi:{margini:true,importi:true,costi:true},costi_comuni:744173.17,
  figlie:Array.from({length:26},(_,i)=>({
    order_id:String(i),costo:0,aliquota_iva:10,
    unita:{sigla:"U"+i,stato:"libera",prezzo_listino:i<3?365000:i<7?300000:i<23?12000:3000},
  })),
})!;
const righe = confrontoUnita(e.unita,contiUnita(e),1907829.80);
const piano = {
  costi:[{categoria:"terreno",aFinire:6000},{categoria:"costruzione",aFinire:1157656.63}],
  totali:{ricavi:{stima:2496000},costi:{reale:744173.17,stima:1907829.8,aFinire:1163656.63,scostamento:15221.17},margine:{stima:588170.2}},
} as Confronto;
const ip = {sconto:0,aumento:0,obiettivo:20,criteri:{}};
it("quadra il piano e rileva anche un centesimo fuori posto",()=>{
  expect(controlloMargini(righe,piano).coerente).toBe(true);
  const base = simulaMargini(righe,piano,ip);
  for (const r of righe) {
    const s = base.risultati!.find(x=>x.id===r.u.orderId)!;
    expect(s.costo).toBe(r.stimato);
    expect(s.margine).toBe(r.margine);
  }
  const copie = [...righe];
  copie[0] = {...copie[0],margine:copie[0].margine!+0.01};
  expect(controlloMargini(copie,piano).incoerenti).toHaveLength(1);
  expect(controlloMargini(righe.slice(0,24),piano).coerente).toBe(false);
  expect(simulaMargini(righe.slice(0,24),piano,ip).errore).toBeTruthy();
});
it("sconta solo le vendite aperte, aumenta solo il residuo e arrotonda in eccesso la soglia",()=>{
  const confermata = {...righe[0],vendita:365000};
  const s = simulaMargini([confermata,...righe.slice(1)],piano,{...ip,sconto:10,aumento:10});
  expect(s.ricavo).toBe(2282900);
  expect(s.costo).toBe(2024195.46);
  expect(s.margine).toBe(258704.54);
  for(const u of s.risultati!){
    expect(u.minimo!*0.8+1e-8).toBeGreaterThanOrEqual(u.costo);
    expect((u.minimo!-0.01)*0.8).toBeLessThan(u.costo-1e-8);
  }
});
it("blocca pesi mancanti e obiettivi impossibili",()=>{
  expect(simulaMargini(righe,piano,{...ip,criteri:{terreno:"mq"}}).errore).toBeTruthy();
  expect(simulaMargini(righe,piano,{...ip,obiettivo:100}).errore).toBeTruthy();
});
it("assegna i residui specifici alla figlia e conserva il totale anche invertendo le righe",()=>{
  const p = {...piano,costi:[{...piano.costi[0],voce:{figliaId:"0"}},piano.costi[1]]} as Confronto;
  const s = simulaMargini(righe,p,{...ip,criteri:{costruzione:"uguale"}});
  expect(s.margine).toBe(588170.20);
  expect(s.risultati![0].costo-s.risultati![1].costo).toBeCloseTo(6000,1);
  expect(simulaMargini([...righe].reverse(),p,{...ip,criteri:{costruzione:"uguale"}})).toEqual(s);
});
it("espone le simulazioni solo su richiesta e ripristina la base",async()=>{
  render(<MemoryRouter><VerificaMargini righe={righe} piano={piano} origine="Bozza" generaleId="g" /></MemoryRouter>);
  fireEvent.click(screen.getByText(/Verifica margini e simula/));
  expect(await screen.findByText("Totali allineati al centesimo")).toBeVisible();
  fireEvent.change(screen.getByLabelText(/Sconto su vendite/),{target:{value:"10"}});
  expect(screen.getByText(/338.570,20/, { selector: "strong" })).toBeVisible();
  fireEvent.click(screen.getByText("Ripristina"));
  expect(screen.getByText(/588.170,20/, { selector: "strong" })).toBeVisible();
  fireEvent.click(screen.getByText("Prepara una domanda per Silvio AI"));
  let bozza = "";
  window.addEventListener("silvio:open-chat",e => { bozza = (e as CustomEvent).detail.draft; },{once:true});
  fireEvent.click(screen.getByText("Apri bozza in Silvio"));
  expect(bozza).toContain("588.170,20");
  expect(bozza).toContain("non eseguire azioni");
  expect(bozza).not.toContain("U0");

});
