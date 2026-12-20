import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { MargineUnita } from "@/components/orders/generali/unita/MargineUnita";
import { VerificaMargini } from "@/components/orders/generali/unita/VerificaMargini";
import { controlloMargini, simulaMargini, stimePerUnita } from "@/lib/orders/generali/verificaMargini";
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
it("distingue il margine finale da quello sui soli costi registrati nella scheda", () => {
  const r = righe[0];
  const props = { unita: r.u, conti: contiUnita(e) };
  const vista = render(<MargineUnita {...props} stima={r} provvisoria />);
  expect(screen.getByText("Margine stimato · provvisorio")).toBeVisible();
  expect(screen.getByText(/86.010,47/)).toBeVisible();
  expect(screen.getByText("23,6%")).toBeVisible();
  expect(screen.getAllByText(/256.176,60/).length).toBeGreaterThan(0);
  vista.rerender(<MargineUnita {...props} />);
  expect(screen.queryByText(/Margine stimato/)).toBeNull();
});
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

it("separa la soglia dell’unità dal margine totale e conserva lo scenario durante la consultazione", async () => {
  render(<MemoryRouter><VerificaMargini righe={righe} piano={piano} origine="Bozza" generaleId="g" /></MemoryRouter>);
  fireEvent.click(screen.getByText(/Verifica margini e simula/));
  const selezione = await screen.findByLabelText(/Unità da analizzare/);
  fireEvent.change(selezione, { target: { value: "25" } });
  expect(screen.getByText(/2866,33|2\.866,33/, { selector: "b" })).toBeVisible();
  fireEvent.click(screen.getByText("Costi e criteri di calcolo"));
  expect(screen.getByText(/Superfici mancanti/)).toBeVisible();
  fireEvent.change(screen.getByLabelText(/Margine obiettivo/), { target: { value: "100" } });
  expect(screen.getByRole("alert")).toBeVisible();
  expect(screen.getByText("Esporta CSV")).toBeDisabled();
  fireEvent.click(screen.getByText("Ripristina"));
  expect(screen.getByLabelText(/Unità da analizzare/)).toHaveValue("25");
  expect(screen.getByText(/588.170,20/, { selector: "strong" })).toBeVisible();
});

it("riconcilia i costi specifici in tabella, anche con residui per categoria",()=>{
  const misto = {...piano,costi:[{...piano.costi[0],voce:{figliaId:"0"}},piano.costi[1]]} as Confronto;
  const stime = stimePerUnita(righe,misto,{costruzione:"uguale"});
  expect(stime.errore).toBeUndefined();
  expect(controlloMargini(stime.righe,misto).coerente).toBe(true);
  expect(stime.righe[0].stimato!-stime.righe[1].stimato!).toBeCloseTo(6000,1);
  const sospese = stimePerUnita(righe,misto,{costruzione:"mq"});
  expect(sospese.errore).toBeTruthy();
  expect(sospese.righe.every(r=>r.stimato===null && r.margine===null)).toBe(true);
});

it("salva solo parametri, ricarica lo scenario e separa le versioni",async()=>{
  const apri = async (chiave:string)=>{
    const pagina = render(<MemoryRouter><VerificaMargini chiaveScenari={chiave} righe={righe} piano={piano} origine="Bozza" generaleId="g" /></MemoryRouter>);
    fireEvent.click(screen.getByText(/Verifica margini e simula/));
    fireEvent.click(await screen.findByText(/Confronta scenari/));
    await screen.findByText(/Salva scenario su questo dispositivo/);
    return pagina;
  };
  const a = await apri("test-scenari-1");
  fireEvent.change(screen.getByLabelText(/Sconto su vendite/),{target:{value:"10"}});
  fireEvent.click(screen.getByText(/Salva scenario su questo dispositivo/));
  expect(JSON.parse(localStorage.getItem("test-scenari-1")!)).toEqual([{sconto:10,aumento:0,obiettivo:20,criteri:{}}]);
  a.unmount();
  const b = await apri("test-scenari-2");
  expect(screen.queryByText("Carica")).toBeNull();
  b.unmount();
  await apri("test-scenari-1");
  fireEvent.click(screen.getByText("Carica"));
  expect(screen.getByText(/338.570,20/,{selector:"strong"})).toBeVisible();
  localStorage.removeItem("test-scenari-1");
});

it("richiede conferma e salva esclusivamente i criteri nella bozza",async()=>{
  const conferma = vi.spyOn(window,"confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  const salva = vi.fn().mockResolvedValue(undefined);
  try {
    render(<MemoryRouter><VerificaMargini righe={righe} piano={piano} origine="Bozza" generaleId="g" criteri={{}} salvaRiparto={salva} /></MemoryRouter>);
    fireEvent.click(screen.getByText(/Verifica margini e simula/));
    fireEvent.change(await screen.findByLabelText(/Sconto su vendite/),{target:{value:"10"}});
    fireEvent.click(screen.getByText(/Riparto dei costi comuni/));
    fireEvent.click(screen.getByText(/Personalizza per categoria/));
    fireEvent.change(screen.getByLabelText(/Terreno e acquisto/),{target:{value:"uguale"}});
    const applica = screen.getByText("Applica solo i criteri alla bozza");
    fireEvent.click(applica);
    expect(salva).not.toHaveBeenCalled();
    fireEvent.click(applica);
    expect(salva).toHaveBeenCalledWith({terreno:"uguale"});
  } finally {conferma.mockRestore();}
});
