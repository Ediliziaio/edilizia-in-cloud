import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({ default: "/synthetic-pdf-worker.mjs" }));
vi.mock("@/lib/orders/leggiPdfTabellareOda", () => ({ leggiPdfTabellareOda: () => Promise.resolve(null) }));
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { IMPORTI_BATTUTI, riscrivi } from "../helpers/battiTasti";

const state = vi.hoisted(() => ({
  inserti: [] as Array<{ tabella: string; righe: unknown }>,
  caricati: [] as string[],
  richieste: [] as Array<Record<string, unknown>>,
  stages: [] as Array<Record<string, unknown>>,
  regoleCorrezioni: [] as Array<Record<string, unknown>>,
  memorieSalvate: [] as unknown[][],
  erroreRpc: null as null | { message: string; code?: string },
  letture: [] as Array<Record<string, unknown>>,
  fornitoreLetto: { nome: "Edil Forniture S.r.l.", partita_iva: "IT01234567890", codice_fiscale: null as string | null },
  imponibileLetto: 180 as number | null,
  fornitoriFreschi: [] as Array<{ id: string; name: string; vat_number?: string | null; fiscal_code?: string | null }>,
  lettureFornitori: 0,
  lettureFornitoriFallite: [] as number[],
  perditaRispostaFornitore: false,
  erroreLetturaDocumento: false,
}));
vi.mock("@/lib/ddt/memoriaCorrezioniApi", () => ({leggiMemoriaCorrezioni:()=>Promise.resolve(state.regoleCorrezioni),salvaMemoriaCorrezione:(...args:unknown[])=>{state.memorieSalvate.push(args);return Promise.resolve();},togliMemoriaCorrezione:vi.fn()}));
// Il menu del listino (provato a parte) qui è un campo: scrivere = voce libera.
vi.mock("@/components/orders/ArticleCombobox", () => ({
  ArticleCombobox: ({ value, onValueChange, placeholder }: { value: string; onValueChange: (v: string) => void; placeholder?: string }) => (
    <input aria-label="Articolo da acquistare" placeholder={placeholder} value={value} onChange={(e) => onValueChange(e.target.value)} />
  ),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "co" }, user: { id: "u" } }) }));
vi.mock("@/hooks/useOperationalSuppliers", () => ({
  useOperationalSuppliers: () => ({ suppliers: [
    { id: "s1", name: "Edil Forniture", is_active: true, vat_number: "01234567890" },
    { id: "s2", name: "Colorificio Rossi", is_active: true },
  ] }),
}));
vi.mock("@/hooks/useMaterialProcurement", () => ({ useMaterialProcurement: () => ({ data: [] as unknown[], isPending: false, isError: false }) }));
vi.mock("@/lib/orders/refreshMaterialQueries", () => ({ refreshMaterialQueries: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: () => Promise.resolve({ data: { user: { id: "u" } }, error: null }) },
    rpc: (_name: string, args: Record<string, unknown>) => { if (_name === "commercial_storage_stage") { state.stages.push(args); return Promise.resolve({ data: "stage", error: null }); } state.richieste.push(args); return Promise.resolve({ data: state.erroreRpc ? null : { poId: "po1", oda_number: "ODA-2026-050", riutilizzata: false }, error: state.erroreRpc }); },
    functions: {
      invoke: (nome: string, opz: { body: Record<string, unknown> }) => {
        state.letture.push({ nome, ...opz.body });
        if (state.erroreLetturaDocumento) return Promise.resolve({error:new Error("Lettura temporaneamente non disponibile"),data:null});
        return Promise.resolve({ error: null, data: { success: true, ordine: {
          fornitore: state.fornitoreLetto,
          numero: "ORD 145", data: "2026-11-20", consegna: "2026-12-03", pagamento: null,
          righe: [
            { codice: null, descrizione: "Mattoni forati", quantita: 180, unita: "pz", prezzo_unitario: 0.75, iva: 22 },
            { codice: null, descrizione: "Trasporto in cantiere", quantita: 1, unita: null, prezzo_unitario: 45, iva: 22 },
          ],
          imponibile: state.imponibileLetto, iva: 39.6, totale: 219.6, note: null, avvisi: [],
        } } });
      },
    },
    storage: { from: () => ({
      upload: (percorso: string) => { state.caricati.push(percorso); return Promise.resolve({ data: { path: percorso }, error: null }); },
      remove: () => Promise.resolve({ error: null }),
    }) },
    from: (tabella: string) => ({
      // Il catalogo articoli (vuoto): il listino arriva dal mock di caricaVociListino.
      select: () => {
        const q = { eq: () => q, order: () => tabella === "suppliers" ? q : Promise.resolve({ data: [], error: null }),
          range: () => { state.lettureFornitori++; return Promise.resolve(state.lettureFornitoriFallite.includes(state.lettureFornitori)
            ? {data:null,error:{message:"Lettura non disponibile"}} : {data:state.fornitoriFreschi,error:null}); } };
        return q;
      },
      insert: (righe: unknown) => {
        state.inserti.push({ tabella, righe });
        if (tabella === "suppliers") state.fornitoriFreschi.push(righe as typeof state.fornitoriFreschi[number]);
        const fine = Promise.resolve({ data: tabella === "purchase_orders" ? { id: "po1", oda_number: "ODA-2026-050" } : tabella === "suppliers" ? { id: (righe as {id:string}).id } : null,
          error: tabella === "suppliers" && state.perditaRispostaFornitore ? {message:"Failed to fetch"} : null });
        return { select: () => ({ single: () => fine }), then: (r: (v: unknown) => unknown) => fine.then(r) };
      },
    }),
  },
}));
vi.mock("@/lib/listino/vociListino", () => ({
  caricaVociListino: () => Promise.resolve([
    { id: "f1", name: "Cemento 32,5 sacco 25 kg", sku: "CEM", category: null, unit_price: 9, standard_cost: 6.5, unit_of_measure: "conf",
      vat_rate: 22, supplier_id: "s1", description: null, immagine_url: null, pdf_scheda_url: null, source: "listino" },
  ]),
}));
vi.mock("@/lib/orders/creaOdaDocumentoAtomica", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/orders/creaOdaDocumentoAtomica")>(),
  improntaFileOda: () => Promise.resolve("a".repeat(64)),
}));
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
Element.prototype.scrollIntoView ??= () => {};
import { NuovoOdaCommessaDialog } from "@/components/orders/NuovoOdaCommessaDialog";

const items = [
  { id: "a1", name: "Mattoni forati", quantity: 200, purchase_price: 0.8, vat_rate: 22, supplier_id: "s1", unita_misura: "pz" },
  { id: "a2", name: "Pittura lavabile", quantity: 4, purchase_price: 30, vat_rate: 22, supplier_id: "s2", unita_misura: "secchi" },
];

function disegna(onOpenChange = vi.fn(), orderId: string | null = "o1") {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <NuovoOdaCommessaDialog open onOpenChange={onOpenChange} orderId={orderId} orderCode="C-001" items={orderId ? items : []} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return onOpenChange;
}

beforeEach(() => {
  state.fornitoriFreschi = []; state.lettureFornitori = 0; state.lettureFornitoriFallite = []; state.perditaRispostaFornitore = false; state.erroreLetturaDocumento = false;
  state.inserti = []; state.caricati = []; state.letture = []; state.richieste = []; state.stages = []; state.regoleCorrezioni = []; state.memorieSalvate = []; state.erroreRpc = null; sessionStorage.clear();
  state.fornitoreLetto = { nome: "Edil Forniture S.r.l.", partita_iva: "IT01234567890", codice_fiscale: null };
  state.imponibileLetto = 180;
});

describe("Nuovo ordine d'acquisto dalla commessa", () => {
  it("mostra gli articoli da comprare e non crea finché mancano come e a chi", () => {
    disegna();
    expect(screen.getByText("Mattoni forati")).toBeInTheDocument();
    expect(screen.getByText("Pittura lavabile")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Crea la bozza" })).toBeDisabled();
  });

  it("scelti come e a chi, spunta gli articoli di quel fornitore e crea la bozza con righe libere", async () => {
    const onOpenChange = disegna();
    fireEvent.click(screen.getByRole("button", { name: /Già ordinato a voce/ }));
    fireEvent.click(screen.getByRole("combobox", { name: "Fornitore" }));
    fireEvent.click(screen.getByRole("option", { name: /^Edil Forniture/ }));

    expect(screen.getByRole("checkbox", { name: "Ordina Mattoni forati" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Ordina Pittura lavabile" })).not.toBeChecked();
    expect(screen.getByText("di solito da Colorificio Rossi")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Aggiungi riga/ }));
    // La riga libera si scrive dal menu del listino: «Aggiungi "…"» tiene la voce come scritta.
    expect(screen.getByPlaceholderText(/Cerca nel listino prodotti/)).toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "Articolo da acquistare" }), { target: { value: "Noleggio betoniera" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Prezzo di Noleggio betoniera" }), { target: { value: "50,00" } });

    expect(screen.getByText(/2 righe/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Crea la bozza" }));

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    const request = state.richieste[0];
    const ordine = request.p_testata as Record<string, unknown>;
    expect(request).toMatchObject({p_company_id:"co",p_supplier_id:"s1",p_order_id:"o1"});
    expect(ordine).toMatchObject({ origine: "telefono" });
    expect(state.inserti).toHaveLength(0);
    const righe = request.p_righe as Array<Record<string, unknown>>;
    expect(righe.map((r) => [r.order_item_id, r.description, r.quantity, r.unit_price])).toEqual([
      ["a1", "Mattoni forati", 200, 0.8],
      [null, "Noleggio betoniera", 1, 50],
    ]);
  });

  it("un elenco incollato diventa righe, e la voce del listino prende unità e costo d'acquisto", async () => {
    disegna();
    fireEvent.click(screen.getByRole("button", { name: /Incolla un elenco/ }));
    fireEvent.change(screen.getByLabelText(/Una cosa per riga/), { target: { value: "10 sacchi cemento sfuso\n4 Cemento 32,5 sacco 25 kg\nnoleggio betoniera x 2" } });
    await waitFor(() => expect(screen.getByText(/3 righe · 1 dal listino/)).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi 3 righe" }));
    const voci = screen.getAllByRole("textbox", { name: "Articolo da acquistare" }).map((i) => (i as HTMLInputElement).value);
    expect(voci).toEqual(["sacchi cemento sfuso", "Cemento 32,5 sacco 25 kg", "noleggio betoniera"]);
    expect(screen.getByRole("textbox", { name: "Prezzo di Cemento 32,5 sacco 25 kg" })).toHaveValue("6,5");
    expect(screen.getByRole("textbox", { name: "Quantità di noleggio betoniera" })).toHaveValue("2");
  });

  it("«Su documento»: carica l'ordine firmato, lo legge, precompila e lo allega alla bozza", async () => {
    const onOpenChange = disegna();
    fireEvent.click(screen.getByRole("button", { name: /Ho già il documento d'ordine/ }));
    const file = new File(["%PDF-1.4"], "ordine firmato.pdf", { type: "application/pdf" });
    fireEvent.change(screen.getByLabelText("File del documento d'ordine"), { target: { files: [file] } });

    await waitFor(() => expect(screen.getByText(/Letto: 2 righe, 1 abbinate agli articoli della commessa/)).toBeInTheDocument());
    expect(state.letture[0]).toMatchObject({ nome: "oda-leggi-documento", company_id: "co", file_name: "ordine firmato.pdf", mime_type: "application/pdf" });
    expect(screen.getByRole("combobox", { name: "Fornitore" })).toHaveTextContent("Edil Forniture");
    expect(screen.getByLabelText("Consegna prevista")).toHaveValue("2026-12-03");
    expect(screen.getByLabelText("Riferimento del fornitore")).toHaveValue("ORD 145 del 20/11/2026");
    expect(screen.getByRole("checkbox", { name: "Ordina Mattoni forati" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Ordina Pittura lavabile" })).not.toBeChecked();
    expect(screen.getByRole("textbox", { name: "Quantità di Mattoni forati" })).toHaveValue("180");
    expect(screen.getByRole("textbox", { name: "Prezzo di Trasporto in cantiere" })).toHaveValue("45");

    expect(screen.getByRole("button", { name: "Crea la bozza" })).toBeDisabled();
    // Si corregge a mano prima di creare.
    fireEvent.change(screen.getByRole("textbox", { name: "Prezzo di Mattoni forati" }), { target: { value: "0,70" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /Ho confrontato/ }));
    fireEvent.click(screen.getByRole("button", { name: "Crea la bozza" }));

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(state.caricati).toHaveLength(1);
    expect(state.caricati[0]).toMatch(/^orders\/o1\/.+-ordine_firmato\.pdf$/);
    const request = state.richieste[0];
    const ordine = request.p_testata as Record<string, unknown>;
    expect(request).toMatchObject({ p_supplier_id: "s1" });
    expect(ordine).toMatchObject({ origine: "documento", expected_delivery_date: "2026-12-03",
      supplier_reference: "ORD 145 del 20/11/2026", attachment_url: state.caricati[0] });
    const righe = request.p_righe as Array<Record<string, unknown>>;
    expect(righe.map((r) => [r.order_item_id, r.description, r.quantity, r.unit_price])).toEqual([
      ["a1", "Mattoni forati", 180, 0.7],
      [null, "Trasporto in cantiere", 1, 45],
    ]);
    expect(ordine).toMatchObject({ attachment_url: state.caricati[0], file_name: "ordine firmato.pdf", file_size: file.size });
    expect(request.p_source_sha256).toBe("a".repeat(64));
    expect(state.inserti).toHaveLength(0);
  });

  it("dice se le righe tornano col totale del documento, mentre si correggono", async () => {
    disegna();
    fireEvent.click(screen.getByRole("button", { name: /Ho già il documento d'ordine/ }));
    fireEvent.change(screen.getByLabelText("File del documento d'ordine"), { target: { files: [new File(["%PDF"], "o.pdf", { type: "application/pdf" })] } });
    // 180 × 0,75 + 45 = 180: torna.
    await waitFor(() => expect(screen.getByText(/L'imponibile torna con il documento/)).toBeInTheDocument());
    fireEvent.click(screen.getByRole("checkbox", { name: /Ho confrontato/ }));
    expect(screen.getByRole("button", { name: "Crea la bozza" })).toBeEnabled();
    fireEvent.change(screen.getByRole("textbox", { name: "Quantità di Mattoni forati" }), { target: { value: "100" } });
    expect(screen.getByRole("checkbox", { name: /Ho confrontato/ })).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Crea la bozza" })).toBeDisabled();
    expect(screen.getByText(/Sul documento l'imponibile è .*180,00.*le righe fanno .*120,00/)).toBeInTheDocument();
  });

  it("un fornitore che non è in rubrica si aggiunge dal documento e si sceglie da solo", async () => {
    state.fornitoreLetto = { nome: "Ferramenta Nuova S.r.l.", partita_iva: "IT05555555555", codice_fiscale: null };
    disegna();
    fireEvent.click(screen.getByRole("button", { name: /Ho già il documento d'ordine/ }));
    fireEvent.change(screen.getByLabelText("File del documento d'ordine"), { target: { files: [new File(["%PDF"], "o.pdf", { type: "application/pdf" })] } });
    await waitFor(() => expect(screen.getByText(/Fornitore sul documento: Ferramenta Nuova/)).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /Aggiungi ai fornitori/ }));
    await waitFor(() => expect(screen.queryByText(/Fornitore sul documento: Ferramenta Nuova/)).not.toBeInTheDocument());
    expect(state.inserti.find((i) => i.tabella === "suppliers")!.righe).toMatchObject({
      company_id: "co", name: "Ferramenta Nuova S.r.l.", vat_number: "05555555555", fiscal_code: null,
    });
  });
  it("risposta fornitore persa e recupero temporaneamente indisponibile: retry riusa senza un altro INSERT", async () => {
    state.fornitoreLetto = { nome: "Ferramenta Nuova S.r.l.", partita_iva: "IT05555555555", codice_fiscale: null };
    state.perditaRispostaFornitore = true; state.lettureFornitoriFallite = [2];
    disegna(); fireEvent.click(screen.getByRole("button", { name: /Ho già il documento d'ordine/ }));
    fireEvent.change(screen.getByLabelText("File del documento d'ordine"), { target: { files: [new File(["%PDF"], "o.pdf", { type: "application/pdf" })] } });
    const aggiungi = await screen.findByRole("button", { name: /Aggiungi ai fornitori/ });
    fireEvent.click(aggiungi);
    await waitFor(() => expect(state.lettureFornitori).toBe(2));
    await waitFor(() => expect(aggiungi).toBeEnabled());
    fireEvent.click(aggiungi);
    await waitFor(() => expect(screen.queryByRole("button", { name: /Aggiungi ai fornitori/ })).not.toBeInTheDocument());
    const inserti = state.inserti.filter(i => i.tabella === "suppliers");
    expect(inserti).toHaveLength(1);
    expect((inserti[0].righe as {id:string}).id).toMatch(/^[a-f0-9-]{36}$/);
  });
  it.each([
    [{id:"x",name:"Ferramenta Nuova S.r.l.",vat_number:"09999999999"}],
    [{id:"x",name:"Ferramenta Nuova S.r.l."},{id:"y",name:"Ferramenta Nuova SRL"}],
  ])("omonimi o PIVA in conflitto non creano un'altra anagrafica: %j", async (...args) => {
    state.fornitoreLetto = { nome: "Ferramenta Nuova S.r.l.", partita_iva: "IT05555555555", codice_fiscale: null };
    state.fornitoriFreschi = args as typeof state.fornitoriFreschi;
    disegna(); fireEvent.click(screen.getByRole("button", { name: /Ho già il documento d'ordine/ }));
    fireEvent.change(screen.getByLabelText("File del documento d'ordine"), { target: { files: [new File(["%PDF"], "o.pdf", { type: "application/pdf" })] } });
    fireEvent.click(await screen.findByRole("button", { name: /Aggiungi ai fornitori/ }));
    await waitFor(() => expect(state.lettureFornitori).toBe(1));
    expect(state.inserti.filter(i => i.tabella === "suppliers")).toHaveLength(0);
  });
  it("lettura fresca fallita impedisce la creazione senza supporre rubrica vuota", async () => {
    state.fornitoreLetto = { nome: "Ferramenta Nuova S.r.l.", partita_iva: "IT05555555555", codice_fiscale: null };
    state.lettureFornitoriFallite = [1];
    disegna(); fireEvent.click(screen.getByRole("button", { name: /Ho già il documento d'ordine/ }));
    fireEvent.change(screen.getByLabelText("File del documento d'ordine"), { target: { files: [new File(["%PDF"], "o.pdf", { type: "application/pdf" })] } });
    fireEvent.click(await screen.findByRole("button", { name: /Aggiungi ai fornitori/ }));
    await waitFor(() => expect(state.lettureFornitori).toBe(1));
    expect(state.inserti.filter(i => i.tabella === "suppliers")).toHaveLength(0);
  });
  it("esito di rete incerto conserva e recupera lo stesso request senza creare un altro ordine", async () => {
    state.erroreRpc = { message: "Failed to fetch" };
    disegna();
    fireEvent.click(screen.getByRole("button", { name: /Già ordinato a voce/ }));
    fireEvent.click(screen.getByRole("combobox", { name: "Fornitore" }));
    fireEvent.click(screen.getByRole("option", { name: /^Edil Forniture/ }));
    fireEvent.click(screen.getByRole("button", { name: "Crea la bozza" }));
    await waitFor(() => expect(screen.getByRole("button", {name: "Recupera esito"})).toBeEnabled());
    expect(screen.getByRole("button", {name:"Crea la bozza"})).toBeDisabled();
    const first = state.richieste[0];
    state.erroreRpc = null;
    fireEvent.click(screen.getByRole("button", {name: "Recupera esito"}));
    await waitFor(() => expect(state.richieste).toHaveLength(2));
    expect(state.richieste[1]).toEqual(first);
    expect(state.caricati).toHaveLength(0);
    await waitFor(() => expect(sessionStorage.getItem("oda-creazione-v1:co:u:o1")).toBeNull());
  });

  it("due clic ravvicinati producono una sola richiesta atomica", async () => {
    disegna();
    fireEvent.click(screen.getByRole("button", { name: /Già ordinato a voce/ }));
    fireEvent.click(screen.getByRole("combobox", { name: "Fornitore" }));
    fireEvent.click(screen.getByRole("option", { name: /^Edil Forniture/ }));
    const button = screen.getByRole("button", {name: "Crea la bozza"});
    fireEvent.click(button); fireEvent.click(button);
    await waitFor(() => expect(state.richieste).toHaveLength(1));
  });
  it("riaprendo il dialog recupera il payload persistito senza nuovi dati o upload", async () => {
    const payload={p_company_id:"co",p_order_id:"o1",p_supplier_id:"s1",p_request_id:"persistita",p_testata:{origine:"telefono"},p_righe:[{description:"Originale",quantity:1,unit_price:10,vat_rate:22}],p_source_sha256:null as string|null};
    sessionStorage.setItem("oda-creazione-v1:co:u:o1",JSON.stringify(payload));
    disegna();
    await waitFor(() => expect(screen.getByRole("button",{name:"Recupera esito"})).toBeEnabled());
    fireEvent.click(screen.getByRole("button",{name:"Recupera esito"}));
    await waitFor(() => expect(state.richieste).toEqual([payload]));
    expect(state.caricati).toHaveLength(0);
  });

  it("acquisto generico importa documento tramite staging personale e richiesta senza commessa", async () => {
    const closed=vi.fn();disegna(closed,null);
    fireEvent.click(screen.getByRole("button", {name:/Ho già il documento d'ordine/}));
    const file=new File(['%PDF'],'generico.pdf',{type:'application/pdf'});
    fireEvent.change(screen.getByLabelText("File del documento d'ordine"),{target:{files:[file]}});
    await waitFor(()=>expect(screen.getByText(/Letto: 2 righe/)).toBeInTheDocument());
    fireEvent.click(screen.getByRole("checkbox",{name:/Ho confrontato/}));
    fireEvent.click(screen.getByRole("button",{name:"Crea la bozza"}));
    await waitFor(()=>expect(closed).toHaveBeenCalledWith(false));
    expect(state.stages).toHaveLength(1);
    expect(state.stages[0]).toMatchObject({p_company_id:'co',p_source_type:'personal_upload',p_source_id:'u',p_bucket:'order-attachments'});
    expect(state.caricati[0]).toMatch(/^co\/controlli-fornitore\/oda-import-[^/]+\/generico.pdf$/);
    expect(state.richieste[0]).toMatchObject({p_order_id:null});
    expect((state.richieste[0].p_righe as Array<Record<string,unknown>>).every(r=>r.order_item_id===null)).toBe(true);
  });

  it("applica una correzione testuale del fornitore solo su richiesta, lasciando intatte quantità e prezzi", async () => {
    state.regoleCorrezioni=[{id:'m1',company_id:'co',supplier_id:'s1',campo:'unita_misura',originale:'pz',corretto:'pezzi',chiave:'unita_misura:pz'}];
    disegna();fireEvent.click(screen.getByRole("button",{name:/Ho già il documento d'ordine/}));
    fireEvent.change(screen.getByLabelText("File del documento d'ordine"),{target:{files:[new File(['%PDF'],'o.pdf',{type:'application/pdf'})]}});
    await waitFor(()=>expect(screen.getByText(/Letto: 2 righe/)).toBeInTheDocument());
    expect(screen.getByRole('textbox',{name:'Unità di Mattoni forati'})).toHaveValue('pz');
    fireEvent.click(screen.getByText(/Correzioni ricordate per questo fornitore/));
    fireEvent.click((await screen.findAllByRole('button',{name:'Applica proposta'}))[0]);
    expect(screen.getByRole('textbox',{name:'Unità di Mattoni forati'})).toHaveValue('pezzi');
    expect(screen.getByRole('textbox',{name:'Quantità di Mattoni forati'})).toHaveValue('180');
    expect(screen.getByRole('textbox',{name:'Prezzo di Mattoni forati'})).toHaveValue('0,75');
    expect(state.memorieSalvate).toHaveLength(0);expect(state.richieste).toHaveLength(0);
  });
  it("ricorda una correzione ODA confermata nello stesso registro DDT senza salvare valori economici", async () => {
    disegna();fireEvent.click(screen.getByRole("button",{name:/Ho già il documento d'ordine/}));
    fireEvent.change(screen.getByLabelText("File del documento d'ordine"),{target:{files:[new File(['%PDF'],'o.pdf',{type:'application/pdf'})]}});
    await waitFor(()=>expect(screen.getByText(/Letto: 2 righe/)).toBeInTheDocument());
    fireEvent.change(screen.getByRole('textbox',{name:'Unità di Mattoni forati'}),{target:{value:'sacchi'}});
    fireEvent.click(screen.getByText(/Correzioni ricordate per questo fornitore/));
    expect(state.memorieSalvate).toHaveLength(0);
    const remember=await screen.findByRole('button',{name:'Ricorda questa correzione'});
    await waitFor(()=>expect(remember).toBeEnabled());fireEvent.click(remember);
    await waitFor(()=>expect(state.memorieSalvate).toEqual([['co','s1',{campo:'unita_misura',originale:'pz',corretto:'sacchi',chiave:'unita_misura:pz'}]]));
    expect(state.richieste).toHaveLength(0);
  });

  it("CSV con sconto percentuale e fisso mantiene gli importi esatti e richiede nuova conferma dopo la modifica", async () => {
    disegna();fireEvent.click(screen.getByRole("button",{name:/Ho già il documento d'ordine/}));
    const source='Descrizione;Quantità;Prezzo;IVA;Sconto %;Sconto €;Fornitore;Partita IVA;Codice\nVite;3;1,01;22;10;0,01;Edil Forniture;01234567890;V1';
    const file=new File([source],'ordine.csv',{type:'text/csv'});
    Object.defineProperty(file,'arrayBuffer',{value:async()=>new TextEncoder().encode(source).buffer});
    Object.defineProperty(file,'text',{value:async()=>source});
    fireEvent.change(screen.getByLabelText("File del documento d'ordine"),{target:{files:[file]}});
    await waitFor(()=>expect(screen.getByText(/Letto: 1 riga/)).toBeInTheDocument());
    expect(state.letture).toHaveLength(0);
    expect(screen.getByRole('textbox',{name:/Sconto fisso di Vite/})).toHaveValue('0,01');
    expect(screen.getByText(/3,32/)).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox',{name:/Prezzo di Vite/}),{target:{value:'1,01001'}});
    expect(screen.getByRole('button',{name:'Crea la bozza'})).toBeDisabled();
    expect(screen.getByText(/prezzi fino a 4 decimali/)).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox',{name:/Prezzo di Vite/}),{target:{value:'1,01'}});
    fireEvent.change(screen.getByRole('textbox',{name:/Sconto fisso di Vite/}),{target:{value:'0,001'}});
    expect(screen.getByRole('button',{name:'Crea la bozza'})).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox',{name:/Sconto fisso di Vite/}),{target:{value:'0,01'}});
    fireEvent.click(screen.getByRole('checkbox',{name:/Ho confrontato/}));
    fireEvent.change(screen.getByRole('textbox',{name:/Sconto fisso di Vite/}),{target:{value:'0,02'}});
    expect(screen.getByRole('checkbox',{name:/Ho confrontato/})).not.toBeChecked();
    expect(screen.getByRole('button',{name:'Crea la bozza'})).toBeDisabled();
    expect(screen.getByText(/3,31/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox',{name:/Ho confrontato/}));fireEvent.click(screen.getByRole('button',{name:'Crea la bozza'}));
    await waitFor(()=>expect(state.richieste).toHaveLength(1));
    expect((state.richieste[0].p_righe as Array<Record<string,unknown>>)[0]).toMatchObject({quantity:3,unit_price:1.01,discount_percent:10,discount_fixed:0.02,sku:'V1'});
  });

});

it("l'originale resta accanto ai campi dopo un errore di lettura; resize e chiusura non importano dati", async () => {
  const primaCrea=URL.createObjectURL, primaRevoca=URL.revokeObjectURL;
  const crea=vi.fn().mockReturnValue("blob:oda-originale"),revoca=vi.fn();
  URL.createObjectURL=crea;URL.revokeObjectURL=revoca;
  try {
    state.erroreLetturaDocumento=true;
    const chiudi=disegna();
    fireEvent.click(screen.getByRole("button",{name:/Ho già il documento d'ordine/}));
    fireEvent.change(screen.getByLabelText("File del documento d'ordine"),{target:{files:[new File([new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])],"originale.png",{type:"image/png"})]}});
    await screen.findByText(/Lettura temporaneamente non disponibile/);
    const frame=await screen.findByAltText("Anteprima del documento originale");
    expect(frame).toHaveAttribute("src","blob:oda-originale");
    expect(screen.getByLabelText("Revisione dei dati dell'ordine")).toBeVisible();
    const prima=JSON.stringify(state.inserti);
    fireEvent(window,new Event("resize"));
    expect(crea).toHaveBeenCalledTimes(1);expect(JSON.stringify(state.inserti)).toBe(prima);
    expect(state.caricati).toHaveLength(0);expect(state.richieste).toHaveLength(0);
    fireEvent.click(screen.getByRole("button",{name:"Annulla"}));
    expect(chiudi).toHaveBeenCalledWith(false);
    await waitFor(()=>expect(revoca).toHaveBeenCalledExactlyOnceWith("blob:oda-originale"));
    expect(state.inserti).toHaveLength(0);expect(state.caricati).toHaveLength(0);
  } finally {URL.createObjectURL=primaCrea;URL.revokeObjectURL=primaRevoca;}
});

// Un tasto alla volta (23/12/2026): «1.250» pezzi diventavano 1,25, e negli sconti la virgola appena battuta spariva.
describe("I numeri della riga scritti a mano", () => {
  const aVoce = async () => {
    disegna();
    fireEvent.click(screen.getByRole("button", { name: /Già ordinato a voce/ }));
    fireEvent.click(screen.getByRole("combobox", { name: "Fornitore" }));
    fireEvent.click(screen.getByRole("option", { name: /^Edil Forniture/ }));
  };
  const conGliSconti = async () => {
    disegna(); fireEvent.click(screen.getByRole("button", { name: /Ho già il documento d'ordine/ }));
    const source = "Descrizione;Quantità;Prezzo;IVA;Sconto %;Sconto €;Fornitore;Partita IVA;Codice\nVite;300;1,01;22;10;0,01;Edil Forniture;01234567890;V1";
    const file = new File([source], "ordine.csv", { type: "text/csv" });
    Object.defineProperty(file, "arrayBuffer", { value: async () => new TextEncoder().encode(source).buffer });
    Object.defineProperty(file, "text", { value: async () => source });
    fireEvent.change(screen.getByLabelText("File del documento d'ordine"), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByText(/Letto: 1 riga/)).toBeInTheDocument());
  };
  const campo = (nome: string) => screen.getByRole("textbox", { name: new RegExp(`^${nome}`) });
  const creata = async () => {
    screen.queryAllByRole("checkbox", { name: /Ho confrontato/ }).forEach((casella) => fireEvent.click(casella));
    fireEvent.click(screen.getByRole("button", { name: "Crea la bozza" }));
    await waitFor(() => expect(state.richieste).toHaveLength(1));
    return (state.richieste[0].p_righe as Array<Record<string, unknown>>)[0];
  };

  describe.each([["Quantità di Mattoni forati", "quantity"], ["Prezzo di Mattoni forati", "unit_price"]])("%s", (nome, colonna) => {
    it.each(IMPORTI_BATTUTI)("«%s» si ordina %s", async (scritto, letto) => {
      await aVoce();
      riscrivi(campo(nome), scritto);
      expect(campo(nome)).toHaveValue(scritto);
      expect((await creata())[colonna]).toBe(letto);
    });
  });

  it.each([
    ["Sconto percentuale di Vite", "discount_percent", "2,5", 2.5], ["Sconto fisso di Vite", "discount_fixed", "1,05", 1.05], ["IVA di Vite", "vat_rate", "9,5", 9.5],
  ])("%s: %s, «%s» vale %s", async (nome, colonna, scritto, letto) => {
    await conGliSconti();
    riscrivi(campo(nome), scritto);
    expect(campo(nome)).toHaveValue(scritto);
    expect((await creata())[colonna]).toBe(letto);
  });

  it.each(["Quantità di Vite", "Prezzo di Vite", "Sconto percentuale di Vite", "Sconto fisso di Vite", "IVA di Vite"])("%s: «12o» resta nel campo col motivo e la bozza non parte", async (nome) => {
    await conGliSconti();
    riscrivi(campo(nome), "12o");
    fireEvent.blur(campo(nome));
    expect(campo(nome)).toHaveValue("12o");
    expect(campo(nome)).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("Numero non valido")).toBeInTheDocument();
    screen.queryAllByRole("checkbox", { name: /Ho confrontato/ }).forEach((casella) => fireEvent.click(casella));
    expect(screen.getByRole("button", { name: "Crea la bozza" })).toBeDisabled();
  });
});
