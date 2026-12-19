import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { QuadroDitta } from "@/components/subappaltatori/QuadroDitta";
import SubContratti from "@/pages/campo/subappaltatore/SubContratti";
import SubOperai from "@/pages/campo/subappaltatore/SubOperai";

const fake = vi.hoisted(() => ({ rpc: vi.fn(), quadro: vi.fn(), from:vi.fn(), fascicolo:vi.fn() }));
vi.mock(
  "@/contexts/AuthContext",
  () => ({ useAuth: () => ({ user: { id: "u" } }) }),
);
vi.mock(
  "@/integrations/supabase/client",
  () => ({ supabase: { rpc: fake.rpc, from:fake.from } }),
);
vi.mock(
  "@/components/subappaltatori/ContrattiSubappalto",
  () => ({ useQuadroDitta: fake.quadro }),
);
vi.mock(
  "@/lib/campo/lingua/LinguaCampo",
  () => ({
    useT: () => (s: string) => s,
    useLinguaCampo: () => ({ formati: { euro: (v: number) => v + " EUR" } }),
    dateFnsCampo: (): undefined => undefined,
    intlCampo: () => "it-IT",
  }),
);
vi.mock(
  "@/components/ui/uniform-select",
  () => ({
    UniformSelect: (props: React.SelectHTMLAttributes<HTMLSelectElement>) => (
      <select {...props} />
    ),
  }),
);
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
function monta(el: React.ReactNode) {
  return render(
    <QueryClientProvider
      client={new QueryClient({
        defaultOptions: { queries: { retry: false } },
      })}
    >
      {el}
    </QueryClientProvider>,
  );
}
it("porta al contratto esatto per firma e fatture senza inviare nulla", () => {
  const apri = vi.fn(), documenti = vi.fn();
  fake.quadro.mockReturnValue({
    righe: [{
      contratto: { id: "c", stato: "completato", numero_contratto: "C1" },
      firma: "da_firmare",
      riepilogo: {
        pagato: 9,
        valore: 9,
        daPagare: 0,
        avvisi: ["Fattura non collegata"],
      },
    }],
  });
  monta(
    <QuadroDitta
      subId="x"
      apri={apri}
      documenti={documenti}
      durc="DURC assente"
    />,
  );
  expect(screen.getAllByText(/Dato non disponibile/).length).toBeGreaterThan(0);
  fireEvent.click(screen.getByText("Verifica contabilità"));
  fireEvent.click(screen.getByText("Verifica firma"));
  fireEvent.click(screen.getByText("Gestisci DURC"));
  expect(apri.mock.calls).toEqual([["c", "fatture"], ["c", "documenti"]]);
  expect(documenti).toHaveBeenCalledOnce();
});
it("non inventa importi se una lettura fallisce", () => {
  const riprova = vi.fn();
  fake.quadro.mockReturnValue({ righe: [], errore: true, riprova });
  monta(
    <QuadroDitta subId="x" apri={vi.fn()} documenti={vi.fn()} durc={null} />,
  );
  expect(screen.queryByText("Pagato sui SAL")).toBeNull();
  fireEvent.click(screen.getByText("Riprova"));
  expect(riprova).toHaveBeenCalledOnce();
});
it("l'app calcola i totali solo per i cantieri filtrati", async () => {
  fake.rpc.mockResolvedValue({
    data: [0, 20].map((v, i) => ({
      id: String(i),
      cantiere: "Cantiere " + i,
      da_pagare: v,
      pagato: 10,
      importo: 30,
      maturato: 30,
      ritenute: 0,
      sal: [] as never[],
    })),
  });
  monta(<SubContratti />);
  expect(await screen.findByText("Cantiere 0")).toBeVisible();
  fireEvent.click(screen.getByRole("checkbox"));
  expect(screen.queryByText("Cantiere 0")).toBeNull();
  expect(screen.getByText("Cantiere 1")).toBeVisible();
  fireEvent.change(screen.getByRole("searchbox"), {
    target: { value: "altro" },
  });
  expect(screen.getByRole("status")).toHaveTextContent(
    "Nessun contratto con questi filtri",
  );
});
it("esige il cantiere con due assegnazioni e avverte per un omonimo", async () => {
  fake.rpc.mockImplementation(async (name: string) => ({
    data: name === "campo_ditta_schede"
      ? ["A", "B"].map((s) => ({ scheda_id: s, cantiere: s }))
      : [{
        scheda_id: "B",
        id: "u1",
        nome: "Ada",
        cognome: "Blu",
        attivo: true,
      }],
  }));
  monta(<SubOperai />);
  const sel = await screen.findByRole("combobox");
  expect(screen.queryByLabelText("Nome")).toBeNull();
  fireEvent.change(sel, { target: { value: "B" } });
  fireEvent.change(screen.getByLabelText("Nome"), {
    target: { value: " ADA " },
  });
  fireEvent.change(screen.getByLabelText("Cognome"), {
    target: { value: "blu" },
  });
  expect(screen.getByText("Aggiungi")).toBeDisabled();
  fireEvent.change(screen.getByRole("searchbox"),{target:{value:"Rossi"}});
  expect(screen.getByText("Nessun addetto con questi filtri")).toBeVisible();
  expect(screen.getByText("Aggiungi")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Mansione"),{target:{value:"Posatore"}});
  expect(screen.getByText("Aggiungi")).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox",{name:/persona diversa/}));
  expect(screen.getByText("Aggiungi")).toBeEnabled();
  expect(fake.rpc).toHaveBeenCalledTimes(2);
});

import { ScambiDitta } from "@/components/subappaltatori/ScambiDitta";
vi.mock(
  "@/hooks/useFascicoloCantiere",
  () => ({ chiaviFascicolo: ["fascicolo"],useEvidenzeFascicolo:fake.fascicolo }),
);
vi.mock(
  "@/components/ui/confirm-dialog",
  () => ({ useConfirm: () => async () => true }),
);

it("la ditta vede la scadenza, può consegnare solo i suoi file e non riusa la versione precedente", async () => {
  fake.rpc.mockResolvedValue({
    data: [
      {
        id: "2",
        evidenza: "e",
        titolo: "Visura",
        stato: "integrazione",
        termine: "2020-01-01",
        creato: "2020-01-01",
        messaggio: "Pagina 2",
      },
      {
        id: "1",
        evidenza: "e",
        titolo: "Visura",
        stato: "consegnata",
        documento: "a",
        creato: "2020-01-01",
      },
    ],
    error: null,
  });
  monta(
    <ScambiDitta
      ambito="app"
      id="d"
      carica={vi.fn()}
      files={[
        { id: "a", nome_file: "prima.pdf", mio: true },
        { id: "b", nome_file: "seconda.pdf", mio: true },
        { id: "c", nome_file: "ufficio.pdf", mio: false },
      ]}
    />,
  );
  expect(await screen.findByText("Termine superato")).toBeVisible();
  expect(screen.queryByText("prima.pdf")).toBeNull();
  expect(screen.queryByText("ufficio.pdf")).toBeNull();
  const b = screen.getByRole("button", { name: "Consegna all’ufficio" });
  expect(b).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Documento da consegnare"), {
    target: { value: "b" },
  });
  fireEvent.click(b);
  await vi.waitFor(() =>
    expect(fake.rpc).toHaveBeenCalledWith(
      "scambio_ditta_scrivi",
      expect.objectContaining({
        p_documento: "b",
        p_stato: "consegnata",
        p_precedente: "2",
        p_evidenza: "e",
      }),
    )
  );
});
it("l'ufficio in lettura vede la bozza ma non può pubblicarla", async () => {
  fake.rpc.mockResolvedValue({ data: [], error: null });
  monta(
    <ScambiDitta
      ambito="ufficio"
      id="s"
      companyId="c"
      destinatario="u"
      email="a@example.test"
      scrive={false}
      apri={vi.fn()}
      righe={[{ id: "e", titolo: "Visura", termine: null }]}
    />,
  );
  expect(await screen.findByText("Bozza interna")).toBeVisible();
  expect(screen.queryByText("Pubblica nell’app")).toBeNull();
});

it("distingue i parziali e invia solo la proposta riferita al contratto aperto", async () => {
  fake.rpc.mockImplementation(async (name:string)=>({error:null,data:name==="campo_sub_contratti"?[{
    id:"c",stato:"attivo",cantiere:"Cantiere A",importo:200,maturato:100,pagato:30,da_pagare:65,ritenute:5,
    fatture:[{numero:"A10",data:"2026-03-15",totale:100,tipo:"TD01"}],sal:[{numero:1,stato:"verificato",netto:95,versato:30,lordo:100}]
  }]:[]}));
  monta(<SubContratti/>);
  fireEvent.click(await screen.findByText("Cantiere A"));
  expect(await screen.findByText("Parziale")).toBeVisible();
  expect(screen.getByText("Residuo 65 EUR")).toBeVisible();
  fireEvent.click(screen.getByText(/Fatture collegate/));
  expect(screen.getByText(/TD01 · A10/)).toBeVisible();
  fireEvent.click(await screen.findByRole("button",{name:/Nuova proposta/}));
  const invia=screen.getByRole("button",{name:"Invia proposta all’ufficio"});
  expect(invia).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Lavorazioni e quantità"),{target:{value:"Tre infissi"}});
  fireEvent.change(screen.getByLabelText("Lordo del periodo (€)"),{target:{value:"10,50"}});
  fireEvent.click(invia);
  await vi.waitFor(()=>expect(fake.rpc).toHaveBeenCalledWith("proposta_sal_invia",expect.objectContaining({p_lordo:10.5,p_contratto:"c",p_lavori:"Tre infissi"})));
  expect(fake.rpc.mock.calls.some(([n])=>n==="sal_sub_registra_con_garanzia")).toBe(false);
});

import { ProposteSalDitta } from "@/components/subappaltatori/ProposteSalDitta";
it("apre le proposte in lettura senza permettere di rispondere",async()=>{
  fake.rpc.mockResolvedValue({data:[{id:"p",data:"2026-01-03",lordo:1500,lavori:"Posa",esito:null}]});
  monta(<ProposteSalDitta contratto="c" app={false} scrive={false}/>);
  fireEvent.click(await screen.findByRole("button",{name:/Proposte SAL/}));
  expect(screen.getByText("Posa")).toBeVisible();
  expect(screen.queryByText("Esamina proposta")).toBeNull();
});
it("l’ufficio risponde alla ditta senza approvare un SAL",async()=>{
  fake.rpc.mockResolvedValue({data:[{id:"p",data:"2026-01-03",lordo:1500,lavori:"Posa",esito:null}]});
  monta(<ProposteSalDitta contratto="c" app={false} scrive/>);
  fireEvent.click(await screen.findByRole("button",{name:/Proposte SAL/}));
  fireEvent.click(screen.getByText("Esamina proposta"));
  fireEvent.change(screen.getByLabelText("Esito proposta"),{target:{value:"integrazione"}});
  fireEvent.change(screen.getByLabelText("Messaggio per la ditta"),{target:{value:"Indica le misure"}});
  fireEvent.click(screen.getByText("Invia risposta alla ditta"));
  await vi.waitFor(()=>expect(fake.rpc).toHaveBeenCalledWith("proposta_sal_rispondi",{p_contratto:"c",p_id:"p",p_precedente:null,p_esito:"integrazione",p_risposta:"Indica le misure"}));
});

import { PromemoriaDitta } from "@/components/subappaltatori/ScambiDitta";
import { ScadenzeFascicoloDitta } from "@/components/subappaltatori/ScadenzeFascicoloDitta";
it("l'app evidenzia integrazioni aperte ignorando richieste già consegnate",async()=>{
  fake.from.mockReturnValue({select(){return this},eq(){return this},maybeSingle:async()=>({data:{id:"d"}})});
  fake.rpc.mockResolvedValue({data:[
    {evidenza:"a",stato:"consegnata"},{evidenza:"b",stato:"integrazione"},{evidenza:"a",stato:"pubblicata"}
  ]});
  const apri=vi.fn();
  monta(<PromemoriaDitta companyId="c" apri={apri}/>);
  expect(await screen.findByText("Richieste di documenti · 1")).toBeVisible();
  fireEvent.click(screen.getByText("Apri richieste"));
  expect(apri).toHaveBeenCalledOnce();
});
it("la panoramica apre il documento urgente senza proporre versioni superate",()=>{
  fake.fascicolo.mockReturnValue({data:[
    {id:"a",stato:"superato",titolo:"Superato",data_scadenza:"2020-01-01"},
    {id:"b",stato:"richiesto",titolo:"Polizza",termine:"2020-01-01"},
    {id:"c",stato:"ricevuto",titolo:"Consegnato",termine:"2020-01-01"},
  ]});
  const apri=vi.fn();
  monta(<ScadenzeFascicoloDitta companyId="c" subId="d" apri={apri}/>);
  expect(screen.getByText("Polizza")).toBeVisible();
  fireEvent.click(screen.getByText("Apri nel fascicolo"));
  expect(apri).toHaveBeenCalledWith("b");
});

it("dopo l’invio conferma la proposta e impedisce di reinserire lo stesso periodo",async()=>{
  const righe:unknown[]=[];
  fake.rpc.mockImplementation(async (name:string,p)=>{
    if(name==="proposta_sal_invia")righe.push({id:p.p_id,data:p.p_data,lordo:p.p_lordo,lavori:p.p_lavori,esito:null});
    return {data:[...righe],error:null};
  });
  monta(<ProposteSalDitta contratto="c" app scrive/>);
  fireEvent.click(await screen.findByRole("button",{name:/Nuova proposta/}));
  const data=screen.getByLabelText("Lavori fino al") as HTMLInputElement;
  const oggi=data.value;
  fireEvent.change(screen.getByLabelText(/Lordo del periodo/),{target:{value:"1.250,50"}});
  fireEvent.change(screen.getByLabelText("Lavorazioni e quantità"),{target:{value:"12 infissi"}});
  fireEvent.click(screen.getByRole("button",{name:/Invia proposta/}));
  expect(await screen.findByText(/Per crearne/)).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.change(data,{target:{value:oggi}});
  expect(await screen.findByRole("alert")).toHaveTextContent("Esiste già una proposta");
  expect(screen.getByRole("button",{name:/Invia proposta/})).toBeDisabled();
});

it("avverte la ditta se il contratto è già interamente coperto dai SAL",async()=>{
  fake.rpc.mockResolvedValue({data:[],error:null});
  monta(<ProposteSalDitta contratto="c" app scrive residuo={0}/>);
  fireEvent.click(await screen.findByRole("button",{name:/Nuova proposta/}));
  expect(screen.getByText(/coprono già tutto il contratto/)).toBeInTheDocument();
});
