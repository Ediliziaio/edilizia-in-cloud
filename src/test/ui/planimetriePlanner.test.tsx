import "@testing-library/jest-dom/vitest";
import { beforeEach, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { PreventivoDaPiantaDialog } from "@/components/planimetrie/PreventivoDaPiantaDialog";
const f = vi.hoisted(() => ({
  rpc: vi.fn(),
  insert: vi.fn(),
  is: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: f }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ effectiveCompany: { id: "a" }, user: { id: "u" } }),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: f.rpc,
    from: (table: string) => {
      if (table === "quotes") return { insert: f.insert };
      const chain = { update: () => chain, eq: () => chain, is: f.is };
      return chain;
    },
  },
}));
beforeEach(() => {
  vi.resetAllMocks();
  f.insert.mockReturnValue({
    select: () => ({
      single: async () => ({ data: { id: "q1" }, error: null as null }),
    }),
  });
  f.is.mockReturnValue({
    select: () => ({
      maybeSingle: async () => ({ data: null as null, error: null as null }),
    }),
  });
});
function apri(senzaPrezzo=false) {
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <PreventivoDaPiantaDialog
          aperto
          onChiudi={() => {}}
          titolo="Alloggio"
          planimetriaId="p1" versione={1}
          lavori={{
            stanze: [
              {
                stanza: "Sala",
                lavori: [
                  {
                    descrizione: "Rovere",
                    unita: "mq",
                    quantita: 27.5,
                    genere: "fornitura",
                    prezzo: senzaPrezzo ? null : 35,
                    importo: senzaPrezzo ? 0 : 962.5,
                  },
                ],
                totale: senzaPrezzo ? 0 : 962.5,
              },
            ],
            totale: senzaPrezzo ? 0 : 962.5,
            righe: 1,
            daCompletare: senzaPrezzo ? 1 : 0,
          }}
        />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return screen.getByRole("button", { name: "Crea il preventivo" });
}
it("non inventa un numero quando la numerazione è indisponibile", async () => {
  f.rpc.mockResolvedValueOnce({ data: null, error: { message: "offline" } });
  fireEvent.click(apri());
  await waitFor(() => expect(f.error).toHaveBeenCalled());
  expect(f.insert).not.toHaveBeenCalled();
  expect(f.success).not.toHaveBeenCalled();
});
it("input decimale, interruzione, retry sulla stessa bozza e associazione preesistente", async () => {
  f.rpc
    .mockResolvedValueOnce({ error: { message: "offline" } })
    .mockImplementationOnce(async (_, args) => ({ data: { id: args.p_quote_id, collegato: false } }));
  const crea = apri();
  expect(screen.queryByText(/Simula il margine/)).toBeNull();
  const input = screen.getByLabelText("Prezzo · Rovere");
  fireEvent.change(input, { target: { value: "-1" } });
  expect(crea).toBeDisabled();
  fireEvent.change(input, { target: { value: "35.50" } });
  fireEvent.click(crea);
  const riprova = await screen.findByText("Riprova salvataggio");
  expect(f.rpc.mock.calls[0][1].p_items[0].unit_price).toBe(35.5);
  expect(f.success).not.toHaveBeenCalled();
  fireEvent.click(riprova);
  await waitFor(() => expect(f.warning).toHaveBeenCalled());
  expect(f.insert).not.toHaveBeenCalled();
  expect(f.rpc.mock.calls[1][1].p_quote_id).toBe(f.rpc.mock.calls[0][1].p_quote_id);
  expect(f.is).not.toHaveBeenCalled();
  expect(f.success).not.toHaveBeenCalled();
});

import { PavimentiStudio } from "@/components/planimetrie/PavimentiStudio";
import { aggiungiStanzaDaMisure } from "@/components/planimetrie/editor/comandi";
import { aPlanimetria, duplicaProposta, piantaVuota } from "@/components/planimetrie/editor/adattatore";
import { studioVariante } from "@/lib/planimetrie/studioImmobiliare";

it("confronta il prezzo con la stessa posa e non salva la simulazione senza un clic esplicito", async () => {
  const d = aPlanimetria(aggiungiStanzaDaMisure(piantaVuota(),500,500,{nome:"Sala",destinazione:"soggiorno"}).pianta);
  const { documento,id } = duplicaProposta(d,d.livelli[0].id);
  documento.livelli[0].proposte.find(p=>p.id===id)!.locali[0].finiture = {pavimento:"Parquet rovere",pavimentoSpecifico:true};
  const salva = vi.fn().mockResolvedValue(undefined);
  render(<PavimentiStudio documento={documento} variante={id} righe={studioVariante(documento,id).righe} salva={salva} />);
  fireEvent.click(screen.getByText(/Pavimenti · fornitura/));
  const scrivi = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label),{target:{value}});
  scrivi(/Budget variante/,"1100");
  expect(screen.queryByText(/Residuo sul quotato/)).toBeNull();
  scrivi(/Fornitura \(€/,"35");
  scrivi(/Sola posa/,"15");
  fireEvent.click(screen.getByText("Confronta un altro prezzo di acquisto"));
  scrivi(/Prezzo alternativo/,"26");
  expect(screen.getByText(/Risparmio/).textContent).toContain("247,50");
  expect(screen.getByText(/Nuovo totale parziale/).textContent).toContain("1090,00");
  fireEvent.click(screen.getByText("Usa questo prezzo nella prova"));
  expect(salva).not.toHaveBeenCalled();
  expect((screen.getByLabelText(/Fornitura \(€/) as HTMLInputElement).value).toBe("26");
  fireEvent.click(screen.getByText("Salva nella variante"));
  await waitFor(()=>expect(salva).toHaveBeenCalledTimes(1));
  expect(studioVariante(salva.mock.calls[0][0],id).righe.find(r=>r.pavimento?.tipo==="fornitura")?.prezzo?.importo).toBe(26);
});

it("consente di quotare una voce senza prezzo senza perdere il campo durante la digitazione",()=>{
 const crea=apri(true);
 expect(crea).toBeDisabled();
 fireEvent.click(screen.getByText("Solo senza prezzo"));
 const campo=screen.getByLabelText("Prezzo · Rovere");
 fireEvent.focus(campo);
 fireEvent.change(campo,{target:{value:"3"}});
 expect(campo).toBeInTheDocument();
 fireEvent.change(campo,{target:{value:"35,00"}});
 fireEvent.blur(campo);
 expect(screen.queryByLabelText("Prezzo · Rovere")).toBeNull();
 expect(crea).toBeEnabled();
 fireEvent.click(screen.getByText("Mostra tutte"));
 expect(screen.getByLabelText("Prezzo · Rovere")).toHaveValue("35,00");
 expect(f.insert).not.toHaveBeenCalled();
});

import { OffertaVariante } from "@/components/planimetrie/OffertaVariante";
import { configuraPavimento } from "@/lib/planimetrie/fornituraPavimento";
it("offerta per ambiente con posa e fornitura, differenza e imponibile", async()=>{
  const d=aPlanimetria(aggiungiStanzaDaMisure(piantaVuota(),500,500,{nome:"Sala",destinazione:"soggiorno",stato:"esistente"}).pianta);
  const {documento,id}=duplicaProposta(d,d.livelli[0].id);
  const locale=documento.livelli[0].proposte[0].locali[0];
  locale.finiture={pavimento:"Parquet rovere",pavimentoSpecifico:true};
  const doc=configuraPavimento(documento,id,studioVariante(documento,id).righe.find(r=>r.pavimento)!,{sfrido:10,materiale:35,posa:15});
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <OffertaVariante documento={doc} variante={id} livello={d.livelli[0].id} locale={locale.id}
      titolo="Test" versione={2} pianta="pi" modifica mostraMargini verificato verifica={vi.fn()} scegli={vi.fn()}/>
  </QueryClientProvider></MemoryRouter>);
  expect(screen.getByRole("button",{name:"Sala"})).toHaveAttribute("aria-pressed","true");
  fireEvent.change(screen.getByLabelText(/Budget della selezione/),{target:{value:"1300"}});
  expect(screen.getByText(/Oltre il budget di 37,50/)).toBeInTheDocument();
  fireEvent.click(screen.getByText("Controlla e crea offerta"));
  const offerta=screen.getByRole("dialog");
  fireEvent.click(screen.getByText(/Simula il margine/));
  const costi=screen.getAllByLabelText(/^Costo unitario/);
  fireEvent.change(costi[0],{target:{value:"10"}});
  expect(screen.queryByText(/^Margine lordo/)).toBeNull();
  fireEvent.change(costi[1],{target:{value:"20"}});
  expect(screen.getByText(/^Margine lordo 537,50/)).toBeInTheDocument();
  const posa=offerta.querySelector<HTMLInputElement>('input[aria-label^="Prezzo"]')!;
  fireEvent.change(posa,{target:{value:"10"}});
  expect(offerta.textContent).toMatch(/(Budget residuo|Residuo provvisorio) 87,50/);
  fireEvent.change(posa,{target:{value:"15"}});
  expect(screen.getByText(/Differenza 0,00/)).toBeInTheDocument();
  f.rpc.mockImplementationOnce(async (_, args) => ({data:{id:args.p_quote_id,collegato:true}}));
  fireEvent.click(screen.getByText("Crea il preventivo"));
  await waitFor(()=>expect(f.rpc).toHaveBeenCalledTimes(1));
  const items = f.rpc.mock.calls[0][1].p_items;
  expect(items).toHaveLength(2);
  expect(items[1]).toMatchObject({quantity:27.5,unit_price:35,prezzo_acquisto:0});
  expect(items[1].origine_pianta.chiave).toBeTruthy();
  expect(f.rpc.mock.calls[0][0]).toBe("planimetria_crea_preventivo");
  expect(f.rpc.mock.calls[0][1].p_versione).toBe(2);
  expect(f.rpc.mock.calls[0][1].p_titolo).toContain("Sala · v2");
});

it("esclude un ambiente intero senza togliere la stanza omonima di un altro piano", async () => {
  const r = { nome:"Posa", genere:"posa" as const, unita:"mq" as const, quantita:2, prezzo:10, inclusa:true };
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <PreventivoDaPiantaDialog aperto onChiudi={() => {}} titolo="Casa" planimetriaId="p1" versione={3} daVariante={[
      {...r, chiave:"a", gruppoId:"p1-b", stanza:"Terra · Bagno"},
      {...r, chiave:"b", gruppoId:"p1-b", stanza:"Terra · Bagno", nome:"Fornitura"},
      {...r, chiave:"c", gruppoId:"p2-b", stanza:"Primo · Bagno"},
    ]}/>
  </QueryClientProvider></MemoryRouter>);
  fireEvent.click(screen.getByText(/Riepilogo per ambiente/));
  fireEvent.click(screen.getByRole("checkbox",{name:"Terra · Bagno"}));
  expect(screen.getByRole("checkbox",{name:"Primo · Bagno"})).toBeChecked();
  f.rpc.mockImplementationOnce(async (_, args) => ({data:{id:args.p_quote_id,collegato:true}}));
  fireEvent.click(screen.getByText("Crea il preventivo"));
  await waitFor(()=>expect(f.success).toHaveBeenCalledOnce());
  expect(f.rpc.mock.calls[0][1].p_items).toEqual([expect.objectContaining({ name:"Primo · Bagno — Posa" })]);
});

it("trasferisce solo la fornitura residua nella RdO e salva separatamente il costo interno su scelta esplicita",async()=>{
  const acquisti={pianta:"pi",versione:2,variante:"A",commessa:"c",verificata:true};
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <PreventivoDaPiantaDialog aperto onChiudi={()=>{}} mostraMargini acquisti={acquisti} versione={2} titolo="Test" planimetriaId="pi"
      daVariante={[{gruppoId:'["p","locale","sala"]',chiave:"a",nome:"Rovere",stanza:"Sala",genere:"fornitura",inclusa:true,prezzo:35,quantita:27.5,unita:"mq"}]}/>
  </QueryClientProvider></MemoryRouter>);
  fireEvent.click(screen.getByText(/Simula il margine/));
  fireEvent.click(screen.getByLabelText(/Salva i costi/));
  expect(screen.getByText("Crea il preventivo")).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/^Costo unitario/),{target:{value:"15"}});
  fireEvent.click(screen.getByText(/Intermedia ·/));
  expect(screen.getByLabelText("Prezzo · Rovere")).toHaveValue("20");
  fireEvent.click(screen.getByText("Prepara richiesta d’offerta"));
  fireEvent.change(screen.getByLabelText(/Disponibile assegnato/),{target:{value:"2,5"}});
  fireEvent.change(screen.getByLabelText(/Già ordinato/),{target:{value:"1"}});
  f.rpc.mockResolvedValueOnce({data:"00000000-0000-4000-8000-000000000001"});
  fireEvent.click(screen.getByText(/Crea o apri richiesta/));
  await screen.findByText(/Apri ultima richiesta/);
  expect(f.rpc.mock.calls[0][1].p_righe).toEqual([{descrizione:"Rovere",unita:"m²",quantita:24,sku:""}]);
  f.rpc.mockImplementationOnce(async (_,args)=>({data:{id:args.p_quote_id,collegato:true}}));
  fireEvent.click(screen.getByText("Crea il preventivo"));
  await waitFor(()=>expect(f.rpc).toHaveBeenCalledTimes(2));
  expect(f.rpc.mock.calls[1][1].p_items[0]).toMatchObject({quantity:27.5,prezzo_acquisto:15,unit_price:20});
});

it("separa la stima di pianta dalle lavorazioni senza ordinare automaticamente",()=>{
  const acquisti={pianta:"pi",versione:2,variante:"A",commessa:"c",verificata:true};
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <PreventivoDaPiantaDialog aperto onChiudi={()=>{}} acquisti={acquisti} versione={2} titolo="Test" planimetriaId="pi"
      fabbisogno={<p>Stima da controllare</p>}
      daVariante={[{chiave:"a",nome:"Posa",stanza:"Sala",genere:"posa",inclusa:true,prezzo:35,quantita:27.5,unita:"mq"}]}/>
  </QueryClientProvider></MemoryRouter>);
  fireEvent.click(screen.getByText(/Nessuna fornitura esplicita/));
  expect(screen.getByText("Stima da controllare")).toBeVisible();
  expect(f.rpc).not.toHaveBeenCalled();
});
