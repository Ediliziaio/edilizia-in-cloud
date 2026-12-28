import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
vi.mock("@/contexts/AuthContext", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/contexts/AuthContext")>(),
  useAuth: () => ({ user: { id: "utente-prova" }, effectiveCompany: { id: "co" } }),
}));

// 30/10/2026 — Il riepilogo della fattura ricevuta funziona senza XML (righe e totali
// dal database), dice a cosa è collegata e collega fornitore e commessa da lì.

const finto = vi.hoisted(() => ({ dati: {} as Record<string, unknown>, rpc: vi.fn(), contesto: [] as unknown[], canViewCosts:true }));
vi.mock("@/integrations/supabase/client", () => {
  const catena = (tabella: string): any => {
    const c: any = {};
    for (const m of ["select", "eq", "is", "order", "in", "or", "limit", "not", "neq", "gte", "lte", "lt", "gt"]) c[m] = () => c;
    let selezionato = "";
    c.eq = (campo: string, valore: string) => { if (campo === "id") selezionato = valore; return c; };
    c.maybeSingle = async () => ({ data: finto.dati[`${tabella}:${selezionato}`] ?? finto.dati[tabella] ?? null, error: null as null });
    if (tabella === "rate_fornitori") {
      let id: string;
      let versione: string;
      let modifica: Record<string, unknown>;
      c.eq = (campo: string, valore: string) => {
        if (campo === "id") id = valore;
        if (campo === "updated_at") versione = valore;
        return c;
      };
      c.update = (valori: Record<string, unknown>) => { modifica = valori; return c; };
      c.maybeSingle = async () => {
        const rata = (finto.dati["rate_fornitori[]"] as Array<{id:string; updated_at: string}>).find(r => r.id === id && r.updated_at === versione);
        if (!rata) return { data: null, error: null };
        Object.assign(rata, modifica);
        return { data: {id}, error: null as null };
      };
    }
    c.then = (ok: (v: unknown) => unknown) => ok({ data: finto.dati[`${tabella}[]`] ?? [], error: null as null });
    return c;
  };
  return { supabase: { from: catena, rpc: (...a: unknown[]) => a[0] === "fattura_conto_generale_leggi" ? Promise.resolve({ data: { version: "2026-12-05T00:00:00Z", contabilita_attiva: false, conto_generale_id: null, conto_effettivo: null, categoria_storica: null, conti: [], modificabile: true }, error: null }) : finto.rpc(...a) } };
});
vi.mock("@/contexts/AuthContext",async importOriginal=>({...await importOriginal<typeof import("@/contexts/AuthContext")>(),useAuth:()=>({user:{id:"u"},effectiveCompany:{id:"co"}})}));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewCosts: finto.canViewCosts, canEditOrders: true, solaLettura: false }) }));
vi.mock("@/hooks/useFattureFornitoreContestuali", () => ({
  filtriFornitore: () => ["fornitore_id.eq.test"],
  useFattureFornitoreContestuali: () => ({ data: finto.contesto, isLoading: false, isError: false, refetch: vi.fn() }),
}));
vi.mock("@/hooks/useSaldiRicevute", () => ({ useSaldiRicevute: () => ({ data: new Map(finto.dati.saldoFattura ? [['f1', finto.dati.saldoFattura]] : []), isError:false,refetch:vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
import { RiepilogoFatturaRicevuta } from "@/components/fatturazione/RiepilogoFatturaRicevuta";

const FIC: Record<string, unknown> = {
  id: "f1", cedente_ragione_sociale: "Edilmateriali Rossi Srl", cedente_piva: "IT01234567890", cedente_cf: null,
  tipo_documento: "TD01", numero_fattura: "1288", data_fattura: "2026-10-15",
  imponibile_totale: 356, iva_totale: 78.32, totale_documento: 434.32,
  righe: [
    { descrizione: "ZAVORRA CLS 13 X 100 X H21", quantita: 4, prezzo_unitario: 20, aliquota_iva: 22, imponibile: 80 },
    { descrizione: "CEMENTO 32,5 R SACCO 25 KG", quantita: 40, prezzo_unitario: 6.9, aliquota_iva: 22, imponibile: 276 },
  ],
  riepilogo_iva: [], stato: "letta", xml_url: null, xml_bytes: null,
  purchase_order_id: null, company_cost_id: null, fornitore_id: null, order_id_suggerito: "o9", anomalie_rilevate: [],
};

function apri() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}><MemoryRouter>
      <RiepilogoFatturaRicevuta fatturaId="f1" companyId="co" onClose={() => {}} azioni={{ onVersioneCompleta: vi.fn() }} />
    </MemoryRouter></QueryClientProvider>,
  );
}

const XML_DETTAGLI = '<FatturaElettronica versione="FPR12"><FatturaElettronicaHeader><DatiTrasmissione><CodiceDestinatario>ABC1234</CodiceDestinatario></DatiTrasmissione><CedentePrestatore><DatiAnagrafici><Anagrafica><Denominazione>Fornitore prova</Denominazione></Anagrafica></DatiAnagrafici><Contatti><Email>xml@example.test</Email></Contatti></CedentePrestatore><CessionarioCommittente><DatiAnagrafici><Anagrafica><Denominazione>Cliente prova</Denominazione></Anagrafica></DatiAnagrafici></CessionarioCommittente></FatturaElettronicaHeader><FatturaElettronicaBody><DatiGenerali><DatiGeneraliDocumento><TipoDocumento>TD24</TipoDocumento><Divisa>EUR</Divisa><Data>2026-11-19</Data><Numero>PROVA</Numero><ImportoTotaleDocumento>434.32</ImportoTotaleDocumento><Causale>CAUSALE ORIGINALE</Causale></DatiGeneraliDocumento><DatiDDT><NumeroDDT>DDT-DIECI</NumeroDDT><DataDDT>2026-11-18</DataDDT><RiferimentoNumeroLinea>10</RiferimentoNumeroLinea></DatiDDT><DatiDDT><NumeroDDT>DDT-DUE</NumeroDDT><DataDDT>2026-11-17</DataDDT><RiferimentoNumeroLinea>2</RiferimentoNumeroLinea></DatiDDT></DatiGenerali><DatiBeniServizi>'+[[10,'AA000AA','80.00'],[2,'BB111BB','276.00']].map(([numero,targa,prezzo])=>'<DettaglioLinee><NumeroLinea>'+numero+'</NumeroLinea><Descrizione>Manutenzione</Descrizione><Quantita>1.12345678</Quantita><UnitaMisura>h.</UnitaMisura><PrezzoUnitario>'+prezzo+'</PrezzoUnitario><PrezzoTotale>'+prezzo+'</PrezzoTotale><AliquotaIVA>22.00</AliquotaIVA><AltriDatiGestionali><TipoDato>Targa</TipoDato><RiferimentoTesto>'+targa+'</RiferimentoTesto></AltriDatiGestionali></DettaglioLinee>').join('')+'</DatiBeniServizi></FatturaElettronicaBody></FatturaElettronica>';

const conXml = () => ({...FIC,xml_raw:XML_DETTAGLI,indice_corpo:0,righe:(FIC.righe as object[]).map((r,i)=>({...r,numero_linea:i===0?10:2}))});

beforeEach(() => {
  finto.canViewCosts=true;
  finto.rpc.mockReset().mockResolvedValue({ data: { esito: "collegata" }, error: null as null });
  finto.contesto = [];
  finto.dati = {
    fatture_ricevute: FIC,
    "fatture_ricevute[]": [{ id: "f1" }, { id: "f2" }],
    "suppliers[]": [{ id: "s1", name: "Edilmateriali Rossi", vat_number: "01234567890", fiscal_code: null }],
    orders: { id: "o9", order_code: "C-2026-041", client_name: "Biemme" },
  };
});

describe("riepilogo della fattura ricevuta", () => {
  it("mantiene due colonne e conserva la ricerca passando dal fornitore alla fattura", async () => {
    finto.contesto = [{ ...FIC, scadenze: [], residuoFattura: 434.32, pagatoFattura: 0 }];
    apri();
    const collegamenti = (await screen.findByText("A cosa è collegata")).closest("section");
    const pagamenti = screen.getByLabelText("Pagamenti della fattura");
    expect(collegamenti?.parentElement).toBe(pagamenti.parentElement);
    expect(pagamenti.parentElement?.children).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Totale fornitore" }));
    const ricerca = screen.getByLabelText("Cerca una fattura del fornitore");
    fireEvent.change(ricerca, { target: { value: "1288" } });
    fireEvent.click(screen.getByRole("button", { name: "Questa fattura" }));
    expect(ricerca).not.toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Totale fornitore" }));
    expect(screen.getByLabelText("Cerca una fattura del fornitore")).toHaveValue("1288");
    expect(pagamenti.parentElement?.children).toHaveLength(2);
  });
  it("apre le altre fatture dello stesso fornitore senza riusare azioni riferite al documento iniziale", async () => {
    const seconda: Record<string, unknown> = { ...FIC, id: "f2", numero_fattura: "1290", data_fattura: "2026-11-15", order_id_suggerito: null };
    finto.dati["fatture_ricevute:f2"] = seconda;
    finto.contesto = [
      { ...FIC, scadenze: [] },
      { ...seconda, scadenze: [{ id: "r2", numero: 1, scadenza: "2026-12-31", importo: 100, residuo: 100, metodo: "riba", stato: "da pagare", prevista: false }] },
    ];
    const collega = vi.fn();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><MemoryRouter>
      <RiepilogoFatturaRicevuta fatturaId="f1" companyId="co" onClose={() => {}} azioni={{ onCollegaOrdine: collega }} />
    </MemoryRouter></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "Totale fornitore" }));
    expect(screen.getByLabelText("Fatture e scadenze del fornitore")).toBeVisible();
    expect(screen.getByRole("button", { name: "Totale fornitore" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Apri fattura 1290" }));
    expect(await screen.findByText(/n\. 1290/)).toBeVisible();
    expect(screen.queryByLabelText("Fatture e scadenze del fornitore")).toBeNull();
    expect(screen.getByRole("button", { name: "Questa fattura" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: "Collega" })).toBeNull();
    expect(collega).not.toHaveBeenCalled();
  });
  it("mostra il riferimento del cliente che giustifica la proposta della commessa",async()=>{
    finto.dati.fatture_ricevute={...FIC,order_id_suggerito:'o9',order_suggerito_motivo:'Da confermare: cliente Biemme citato nella causale'};
    apri();
    expect(await screen.findByText('Riferimento trovato')).toBeVisible();
    expect(screen.getByText('Da confermare: cliente Biemme citato nella causale')).toBeVisible();
    expect(screen.getByRole('button',{name:'Collega'})).toBeVisible();
  });
  it("spiega i riferimenti ambigui senza presentare una commessa già scelta",async()=>{
    finto.dati.fatture_ricevute={...FIC,order_id_suggerito:null,order_suggerito_motivo:'Riferimenti da verificare: più cantieri dello stesso cliente'};
    apri();
    expect(await screen.findByText('Riferimenti da verificare: più cantieri dello stesso cliente')).toBeVisible();
    expect(screen.queryByText('Riferimento trovato')).toBeNull();
    expect(screen.getByRole('button',{name:'Collega a una o più commesse'})).toBeVisible();
  });
  // 28/12/2026: con un ordine senza commessa la riga diceva «Nessuna» e non c'era niente da premere.
  it("con un ordine senza commessa la si sceglie dalla fattura, senza cambiare finestra",async()=>{
    finto.dati.fatture_ricevute={...FIC,purchase_order_id:'po1',order_id_suggerito:null};
    finto.dati.purchase_orders={id:'po1',oda_number:'ODA-65',orders:null};
    apri();
    fireEvent.click(await screen.findByRole('button',{name:'Collega a una commessa'}));
    const riquadro=screen.getByRole('region',{name:'A quale commessa va?'});
    expect(within(riquadro).getByText(/vale per tutto l’ordine/)).toBeVisible();
    expect(within(riquadro).getByRole('combobox',{name:'Commessa di ODA-65'})).toBeVisible();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    fireEvent.click(within(riquadro).getByRole('button',{name:'Stacca dall’ordine e dividi tra più commesse'}));
    expect(finto.rpc).not.toHaveBeenCalledWith('collega_fattura_a_ordini',expect.anything());
    fireEvent.click(within(riquadro).getByRole('button',{name:'Stacca'}));
    await waitFor(()=>expect(finto.rpc).toHaveBeenCalledWith('collega_fattura_a_ordini',{p_fattura_id:'f1',p_quote:[]}));
  });
  it("su una nota di credito dice perché la commessa non si sceglie",async()=>{
    finto.dati.fatture_ricevute={...FIC,tipo_documento:'TD04',order_id_suggerito:null};
    apri();
    expect(await screen.findByText('Una nota di credito segue la commessa della fattura che storna.')).toBeVisible();
    expect(screen.queryByRole('button',{name:'Collega a una o più commesse'})).toBeNull();
  });
  it("divide tra più commesse nella stessa finestra e avvisa se il totale è zero",async()=>{
    finto.dati.fatture_ricevute={...FIC,order_id_suggerito:null,iva_totale:0,totale_documento:0};
    apri();
    expect(await screen.findByText(/Il totale del documento è zero/)).toBeVisible();
    fireEvent.click(screen.getByRole('button',{name:'Collega a una o più commesse'}));
    expect(await screen.findByRole('button',{name:'Dividi su un’altra commessa'})).toBeVisible();
    expect(screen.getByText('A cosa è collegata')).toBeVisible();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button',{name:'Dividi su un’altra commessa'}));
    // Quote cominciate: né il confronto né la chiusura le buttano via.
    fireEvent.click(screen.getByRole('button',{name:'Confronta con DDT e ordini'}));
    fireEvent.click(screen.getByRole('button',{name:'Chiudi riepilogo'}));
    expect(screen.getByRole('region',{name:'A quale commessa va?'})).toBeVisible();
  });
  it("mantiene i dati fiscali nella testata del fornitore e mostra più ordini con le loro quote",async()=>{
    finto.dati.fatture_ricevute={...conXml(),stato:'contabilizzata',cedente_indirizzo:'Via di prova 12',cedente_comune:'Milano',cedente_cap:'20100'};
    finto.dati['fattura_ricevuta_ordini[]']=[{importo:100,purchase_orders:{id:'o1',oda_number:'ODA-100',orders:{id:'c1',order_code:'C-1'}}},{importo:75.49,purchase_orders:{id:'o2',oda_number:'ODA-200',orders:{id:'c2',order_code:'C-2'}}}];
    finto.dati['orders[]']=[{id:'c1',order_code:'C-1'},{id:'c2',order_code:'C-2'}];
    apri();
    const dati=await screen.findByLabelText('Dati del fornitore');
    expect(dati.closest('.ricevuta-testata')).not.toBeNull();
    expect(dati).toHaveTextContent('P.IVA IT01234567890');
    expect(dati).toHaveTextContent('Via di prova 12');
    expect(screen.getByRole('link',{name:/ODA-100.*100,00/})).toBeVisible();
    expect(screen.getByRole('link',{name:/ODA-200.*75,49/})).toBeVisible();
    expect(screen.getByRole('group',{name:'Azioni della fattura'}).closest('.ricevuta-testata-riga')).not.toBeNull();
  });
  it("mostra targhe e DDT sulla riga corrispondente, precisione XML, causale e altri riferimenti nel popup", async () => {
    finto.dati.fatture_ricevute=conXml();
    apri();
    const tabella=within(await screen.findByRole('table',{name:'Cosa fattura'}));
    const righe=tabella.getAllByRole('row').slice(1);
    expect(righe[0]).toHaveTextContent('Manutenzione');
    expect(righe[0]).toHaveTextContent('AA000AA');
    expect(righe[0]).toHaveTextContent('DDT-DIECI');
    expect(righe[0]).not.toHaveTextContent('BB111BB');
    expect(righe[1]).toHaveTextContent('BB111BB');
    expect(righe[1]).toHaveTextContent('DDT-DUE');
    expect(righe[1]).not.toHaveTextContent('DDT-DIECI');
    expect(righe[0]).toHaveTextContent('1,12345678 h.');
    expect(screen.getByRole('table',{name:'Documenti di trasporto'})).toHaveTextContent('18-11-2026');
    expect(screen.getByText('CAUSALE ORIGINALE')).toBeVisible();
    const dettagli=screen.getByText(/Altri dati presenti nell’XML/).closest('details')!;
    fireEvent.click(within(dettagli).getByText(/Altri dati presenti/));
    expect(dettagli).toHaveTextContent('xml@example.test');
  });
  it("espone in testata le azioni e rende consultabili beneficiario, banca e dati XML aggiuntivi",async()=>{
    const pagamento='<DatiPagamento><CondizioniPagamento>TP02</CondizioniPagamento><DettaglioPagamento><Beneficiario>BENEFICIARIO ORIGINALE</Beneficiario><ModalitaPagamento>MP12</ModalitaPagamento><IBAN>IT60X0542811101000000123456</IBAN><IstitutoFinanziario>BANCA DEL FORNITORE</IstitutoFinanziario><DataScadenzaPagamento>2026-11-30</DataScadenzaPagamento><ImportoPagamento>434.32</ImportoPagamento></DettaglioPagamento></DatiPagamento>';
    finto.dati.fatture_ricevute={...conXml(),xml_raw:XML_DETTAGLI.replace('</FatturaElettronicaBody>',pagamento+'</FatturaElettronicaBody>')};
    apri();
    const azioni=within(await screen.findByRole('group',{name:'Azioni della fattura'}));
    expect(azioni.getByRole('button',{name:'Versione completa e stampa'})).toBeVisible();
    expect(azioni.getByRole('button',{name:'Scarica il file originale'})).toBeVisible();
    expect(azioni.getByRole('button',{name:'Confronta con DDT e ordini'})).toBeVisible();
    fireEvent.click(screen.getByText('Dati del documento e pagamenti XML'));
    const originale=screen.getByRole('table',{name:'Dati di pagamento'});
    expect(originale).toHaveTextContent('BENEFICIARIO ORIGINALE');
    expect(originale).toHaveTextContent('BANCA DEL FORNITORE');
    expect(originale).toHaveTextContent('IT60X0542811101000000123456');
  });
  // 23/11/2026: prima il riepilogo spariva e al suo posto si apriva il popup dei pagamenti.
  it("«Pagamenti e residuo» apre i pagamenti dentro il riepilogo, che resta aperto",async()=>{
    finto.dati.fatture_ricevute={...FIC,company_cost_id:'c1'};
    finto.dati.company_costs={id:'c1',amount:356};
    finto.rpc.mockImplementation(async(name:string)=>({data:name==='dettaglio_pagamento_costo'?{id:'c1',company_id:'co',nome:'Costo c1',totale:434.32,pagato:0,residuo:434.32,da_verificare:false,puo_registrare_pagamento:true,puo_togliere_pagamento:true,movimenti:[]}:null,error:null}));
    apri();
    fireEvent.click(await screen.findByRole('button',{name:'Pagamenti e residuo'}));
    // Il pannello è dentro la sezione dei pagamenti del riepilogo: un dialogo solo, la fattura resta lì.
    const sezione=within(screen.getByLabelText('Pagamenti della fattura'));
    expect(await sezione.findByRole('button',{name:'Registra pagamento'})).toBeVisible();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.getByRole('button',{name:'Chiudi riepilogo'})).toBeVisible();
    expect(screen.queryByRole('button',{name:'Vedi movimenti e registra pagamento'})).toBeNull();
    // «Chiudi» del pannello lo richiude, e il riepilogo resta.
    fireEvent.click(sezione.getByRole('button',{name:'Chiudi'}));
    await waitFor(()=>expect(screen.getByRole('button',{name:'Vedi movimenti e registra pagamento'})).toBeVisible());
    expect(screen.getByRole('button',{name:'Chiudi riepilogo'})).toBeVisible();
  });
  it("mantiene la quota in compilazione passando al fornitore e impedisce di aprire un'altra fattura", async () => {
    finto.dati.fatture_ricevute = { ...FIC, company_cost_id: "c1" };
    finto.dati.company_costs = { id: "c1", amount: 356 };
    finto.contesto = [
      { ...FIC, scadenze: [], residuoFattura: 434.32, pagatoFattura: 0 },
      { ...FIC, id: "f2", numero_fattura: "1290", scadenze: [], residuoFattura: 434.32, pagatoFattura: 0 },
    ];
    finto.rpc.mockImplementation(async (name: string) => ({ data: name === "dettaglio_pagamento_costo"
      ? { id: "c1", company_id: "co", nome: "Costo c1", totale: 434.32, pagato: 0, residuo: 434.32, da_verificare: false, puo_registrare_pagamento: true, movimenti: [] }
      : null, error: null }));
    apri();
    fireEvent.click(await screen.findByRole("button", { name: "Pagamenti e residuo" }));
    fireEvent.click(await screen.findByRole("button", { name: "Registra pagamento" }));
    fireEvent.change(screen.getByLabelText("Importo"), { target: { value: "123.45" } });
    fireEvent.click(screen.getByRole("button", { name: "Totale fornitore" }));
    fireEvent.click(screen.getByRole("button", { name: "Apri fattura 1290" }));
    expect(screen.getByText(/n\. 1288/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Questa fattura" }));
    expect(screen.getByLabelText("Importo")).toHaveValue("123.45");
    expect(screen.getByRole("button", { name: "Conferma pagamento" })).toBeVisible();
  });
  it("il residuo deriva dai movimenti effettivi anche quando le rate risultano ancora aperte",async()=>{
    finto.dati.fatture_ricevute={...FIC,company_cost_id:'c1'};
    finto.dati.company_costs={id:'c1',amount:356};
    finto.dati['rate_fornitori[]']=[{id:'r1',numero:1,stato:'da_pagare',importo:434.32,scadenza:'2026-11-30'}];
    finto.rpc.mockImplementation(async(name:string)=>({data:name==='dettaglio_pagamento_costo'?{id:'c1',company_id:'co',totale:434.32,pagato:100,residuo:334.32,da_verificare:false,movimenti:[]}:null,error:null}));
    finto.dati.saldoFattura={id:'f1',dovuto:434.32,pagato:100,residuo:334.32};
    apri();
    expect(await screen.findByText('Parziale')).toBeVisible();
    const stato=within(screen.getByLabelText('Situazione dei pagamenti'));
    expect(stato.getByText('100,00 €')).toBeVisible();
    expect(stato.getByText('334,32 €')).toBeVisible();
    expect(screen.queryByRole('button',{name:'Segna pagata la rata 1'})).toBeNull();
  });

  it("conserva anche righe XML assenti nell’importazione, senza associarle per posizione", async () => {
    finto.dati.fatture_ricevute={...conXml(),righe:[(FIC.righe as object[])[0]]};
    apri();
    const extra=await screen.findByRole('region',{name:'Ulteriori righe XML'});
    expect(extra).toHaveTextContent('AA000AA');
    expect(extra).toHaveTextContent('BB111BB');
    const tabella=screen.getByRole('table',{name:'Cosa fattura'});
    expect(tabella).not.toHaveTextContent('AA000AA');
  });

  it("non mostra dati di un altro corpo quando l’indice del lotto non esiste", async () => {
    finto.dati.fatture_ricevute={...conXml(),indice_corpo:1};
    apri();
    await screen.findByText(/I dettagli dell’XML non sono leggibili/);
    expect(screen.queryByText('AA000AA')).toBeNull();
    expect(screen.queryByText('CAUSALE ORIGINALE')).toBeNull();
  });
  it("senza XML mostra righe, IVA ricavata e totale; niente «versione completa»", async () => {
    apri();
    expect((await screen.findAllByText("CEMENTO 32,5 R SACCO 25 KG")).length).toBeGreaterThan(0);
    expect(screen.getByText(/IVA 22% su/)).toBeTruthy();
    expect(within(screen.getByLabelText("Importi del documento")).getByText("434,32 €")).toBeTruthy();
    expect(screen.queryByText(/Versione completa/)).toBeNull();
  });

  it("mostra subito conto, macrocommessa, commessa, magazzino e residuo sull’imponibile", async () => {
    finto.dati.fatture_ricevute = { ...FIC, company_cost_id: "c1", imponibile_totale: 100, totale_documento: 122 };
    finto.dati.company_costs = { id: "c1", amount: 100, category: "trasporti", quota_magazzino: 15,
      allocations: [{ order_id: "g", pct: 50, importo: 50 }, { order_id: "o", pct: 25 }] };
    finto.dati["orders[]"] = [{ id: "g", order_code: "G-1", workflow_kind: "generale" }, { id: "o", order_code: "C-1" }];
    apri();
    const box = within(await screen.findByRole("table", { name: "Quote per destinazione" }));
    expect(await screen.findByRole("combobox", { name: "Conto di costo" })).toHaveTextContent("trasporti");
    for (const nome of [/Macrocommessa · G-1.*50%.*50,00/, /Commessa · C-1.*25%.*25,00/, /Magazzino.*15%.*15,00/, /Costo generale.*10%.*10,00/]) {
      expect(box.getByRole("row", { name: nome })).toBeVisible();
    }
  });

  it("somma le quote di due ordini di acquisto della stessa commessa", async () => {
    finto.dati.fatture_ricevute = { ...FIC, imponibile_totale: 100 };
    finto.dati["fattura_ricevuta_ordini[]"] = [20, 30].map((importo, i) => ({
      importo, purchase_orders: { id: "po" + i, oda_number: "ODA-" + i, orders: { id: "o", order_code: "C-1" } },
    }));
    apri();
    const box = within(await screen.findByRole("table", { name: "Quote per destinazione" }));
    expect(box.getByRole("row", { name: /Commessa · C-1.*50%.*50,00/ })).toBeVisible();
  });

  it("riassume lo stato in una riga di chip sotto la testata (11/12/2026)", async () => {
    apri();
    const chip = await screen.findByRole("list", { name: "Stato" });
    expect(within(chip).getByText("Nei costi: Non ancora contabilizzata")).toBeInTheDocument();
    expect(within(chip).getByText(/^Verifica: /)).toBeInTheDocument();
  });
  it("chip: scadenza passata in rosso con «Scaduta»; pagamento da fare", async () => {
    finto.dati["rate_fornitori[]"] = [{ id: "r1", numero: 1, stato: "da_pagare", scadenza: "2025-10-10", importo: 120, updated_at: "2025-09-01T10:00:00Z" }];
    apri();
    const chip = within(await screen.findByRole("list", { name: "Stato" }));
    const scad = await chip.findByText(/Scadenza pagamento: 10 ott 2025 · Scaduta/);
    expect(scad).toHaveAttribute("data-tono", "critico");
    expect(chip.getByText(/^Pagamento: /)).toBeInTheDocument();
  });
  it("chip: una nota di credito non ha chip di pagamento né di scadenza", async () => {
    finto.dati.fatture_ricevute = { ...FIC, tipo_documento: "TD04" };
    apri();
    const chip = within(await screen.findByRole("list", { name: "Stato" }));
    expect(chip.queryByText(/^Pagamento: /)).toBeNull();
    expect(chip.queryByText(/^Scadenza pagamento: /)).toBeNull();
  });
  it("chip: senza il permesso sui costi non compare nessun chip di stato", async () => {
    finto.canViewCosts = false;
    apri();
    await screen.findByText("A cosa è collegata");
    expect(screen.queryByRole("list", { name: "Stato" })).toBeNull();
  });
  it("mostra la prima rata ancora aperta, anche se scaduta, con importo e Ri.Ba.", async () => {
    finto.dati["rate_fornitori[]"] = [
      { numero: 1, stato: "pagata", scadenza: "2026-09-10", pagata_il: "2026-09-12" },
      { numero: 2, stato: "da_pagare", scadenza: "2026-10-10", importo: 125, metodo: "MP12" },
      { numero: 3, stato: "da_pagare", scadenza: "2026-12-10", importo: 250 },
    ];
    apri();
    const label = await screen.findByText("Prossima scadenza");
    expect(label.nextElementSibling).toHaveTextContent("10 ott 2026 · 125,00 € · Ri.Ba.");
  });
  it("non ancora contabilizzata: «Pagamenti e residuo» la contabilizza e apre lo stesso pannello, niente «Segna pagata»", async () => {
    // 23/11/2026: le fatture senza costo mostravano il vecchio «Segna pagata» (rata per rata o
    // tutto), quelle contabilizzate il pannello con residuo e banca. Adesso è uno solo.
    finto.dati["rate_fornitori[]"] = [
      { id:"r1", numero:1, stato:"da_pagare", scadenza:"2025-10-10", importo:120, metodo:"MP12", updated_at:"2025-09-01T10:00:00Z" },
    ];
    finto.rpc.mockImplementation(async (name: string, args?: Record<string, unknown>) => {
      if (name === "contabilizza_fattura_ricevuta") {
        expect(args).toEqual({ p_fattura_id: "f1" });
        finto.dati.fatture_ricevute = { ...FIC, stato: "contabilizzata", company_cost_id: "c1" };
        finto.dati.company_costs = { id: "c1", amount: 356 };
        return { data: { esito: "creato", company_cost_id: "c1" }, error: null };
      }
      if (name === "dettaglio_pagamento_costo") return { data: { id: "c1", company_id: "co", nome: "Costo c1", totale: 434.32, pagato: 0, residuo: 434.32, da_verificare: false, puo_registrare_pagamento: true, puo_togliere_pagamento: true, movimenti: [] }, error: null };
      return { data: null, error: null };
    });
    apri();
    expect(await screen.findByText(/viene contabilizzata/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Segna pagata la rata 1" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Segna pagata/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Contabilizza e apri il pannello" }));
    const sezione = within(screen.getByLabelText("Pagamenti della fattura"));
    expect(await sezione.findByRole("button", { name: "Registra pagamento" })).toBeVisible();
    expect(finto.rpc).toHaveBeenCalledWith("contabilizza_fattura_ricevuta", { p_fattura_id: "f1" });
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
  });
  it("nota di credito non contabilizzata: nessun pannello dei pagamenti", async () => {
    finto.dati.fatture_ricevute = { ...FIC, tipo_documento: "TD04" };
    apri();
    await screen.findByText("Pagamenti e residuo");
    expect(screen.queryByRole("button", { name: "Vedi movimenti e registra pagamento" })).toBeNull();
    expect(finto.rpc).not.toHaveBeenCalledWith("contabilizza_fattura_ricevuta", expect.anything());
  });
  it("mostra la data effettiva della singola rata anche senza piano XML", async () => {
    finto.dati["rate_fornitori[]"] = [{ numero: 2, pagata_il: "2026-11-17" }];
    apri();
    expect(await screen.findByText(/Rata 2 · pagata il 17 nov 2026/)).toBeTruthy();
  });
  it("mostra una rata richiamata senza proporla come prossima da pagare", async () => {
    finto.dati["rate_fornitori[]"] = [
      { id: "r1", numero: 1, stato: "richiamata", scadenza: "2026-10-10", importo: 120, updated_at: "2026-09-01T10:00:00Z" },
      { id: "r2", numero: 2, stato: "da_pagare", scadenza: "2026-12-10", importo: 80, updated_at: "2026-09-01T10:00:00Z" },
    ];
    apri();
    expect(await screen.findByText("Richiamata")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Segna pagata la rata 1" })).toBeNull();
    expect(screen.getByText("Scadenza pagamento").nextElementSibling).toHaveTextContent("10 dic 2026");
  });

  it("collega il fornitore della stessa partita IVA, con le altre fatture del cedente", async () => {
    apri();
    fireEvent.click(await screen.findByText(/Collega a Edilmateriali Rossi/));
    await waitFor(() => expect(finto.rpc).toHaveBeenCalledWith("collega_fornitore_ricevute", {
      p_company_id: "co", p_invoice_ids: ["f1", "f2"], p_supplier_id: "s1",
    }));
  });

  it("accetta la commessa suggerita dall'AI", async () => {
    apri();
    await screen.findByText("L'AI suggerisce");
    fireEvent.click(screen.getByRole("button", { name: "Collega" }));
    await waitFor(() => expect(finto.rpc).toHaveBeenCalledWith("commessa_collega_fattura_ricevuta", { p_fattura_id: "f1", p_order_id: "o9" }));
  });

  it("con l'ordine d'acquisto la commessa non si sceglie qui", async () => {
    finto.dati.fatture_ricevute = { ...FIC, purchase_order_id: "po1" };
    finto.dati.purchase_orders = { id: "po1", oda_number: "ODA-118", orders: { id: "o1", order_code: "C-2026-033" } };
    apri();
    await screen.findByText("ODA-118");
    expect(screen.getByText("C-2026-033")).toBeTruthy();
    expect(screen.queryByText("Scegli commessa")).toBeNull();
    expect(screen.queryByText("L'AI suggerisce")).toBeNull();
  });
});


describe("stato di lettura all’apertura", () => {
  it("aprire il riepilogo basta; la scelta manuale resta fino alla prossima apertura", async () => {
    finto.dati.fatture_ricevute = {...FIC,stato:"non_letta",da_leggere:null,note_interne:"Nota del cliente"};
    finto.rpc.mockImplementation(async (name:string,args:{p_da_leggere?:boolean})=>{
      if(name==="fatture_ricevute_lettori")return {data:{f1:[{id:"u1",nome:"Daniela Prova",il:"2026-12-14T09:00:00Z"}]},error:null};
      if(name!=="fattura_ricevuta_lettura"&&name!=="fattura_ricevuta_aperta")return {data:null,error:null};
      const unread=name==="fattura_ricevuta_aperta"?false:args.p_da_leggere!;
      finto.dati.fatture_ricevute={...(finto.dati.fatture_ricevute as object),stato:unread?"non_letta":"letta",da_leggere:unread};
      return {data:{id:"f1",stato:unread?"non_letta":"letta",da_leggere:unread},error:null};
    });
    const chiamate=()=>finto.rpc.mock.calls.filter(c=>c[0]==="fattura_ricevuta_lettura"||c[0]==="fattura_ricevuta_aperta").map(c=>c[0]==="fattura_ricevuta_aperta"?"aperta":c[1].p_da_leggere);
    const view=apri();
    await waitFor(()=>expect(finto.rpc).toHaveBeenCalledWith("fattura_ricevuta_aperta",{p_company:"co",p_fattura:"f1"}));
    expect(await screen.findByText(/Letta da Daniela Prova/)).toBeTruthy();
    fireEvent.click(await screen.findByRole("button",{name:"Segna come non letta"}));
    await screen.findByRole("button",{name:"Segna come letta"});
    expect(chiamate()).toEqual(["aperta",true]);
    view.unmount();apri();await screen.findByRole("button",{name:"Segna come non letta"});
    expect(chiamate()).toEqual(["aperta",true,"aperta"]);
  });
});

it('senza accesso ai costi mostra il medesimo saldo corretto della lista e non conferma le spunte',async()=>{
 finto.canViewCosts=false;finto.dati.fatture_ricevute={...FIC,pagata_il:'2026-11-30'};
 finto.dati.saldoFattura={id:'f1',dovuto:434.32,pagato:0,residuo:434.32,segnata_non_registrata:434.32};
 apri();expect(await screen.findByText('Segnata, non registrata')).toBeVisible();
 expect(within(screen.getByLabelText('Situazione dei pagamenti')).getAllByText('434,32 €')).toHaveLength(2);
 expect(finto.rpc.mock.calls.some(c=>c[0]==='dettaglio_pagamento_costo')).toBe(false);
 expect(screen.queryByText('Pagata il 30/11/2026')).toBeNull();
});
it('senza saldo autorizzato non inventa un pagamento dal flag della fattura',async()=>{
 finto.canViewCosts=false;finto.dati.fatture_ricevute={...FIC,pagata_il:'2026-11-30'};
 apri();expect((await screen.findAllByText('Da verificare')).length).toBeGreaterThan(0);expect(screen.queryByText('Pagata il 30/11/2026')).toBeNull();
});
it.each([0,1])('rimozione della spunta richiede fonte canonica e nessun movimento: %s movimenti',async(n)=>{
 finto.dati.fatture_ricevute={...FIC,pagata_il:'2026-11-30',company_cost_id:'cost1'};
 finto.dati.company_costs={id:'cost1',name:'Costo sintetico',amount:434.32};
 finto.dati.saldoFattura={id:'f1',dovuto:434.32,pagato:0,residuo:434.32,segnata_non_registrata:434.32};
 finto.rpc.mockImplementation(async(name:string)=>({data:name==='dettaglio_pagamento_costo'?{id:'cost1',company_id:'co',totale:434.32,pagato:0,residuo:434.32,da_verificare:true,movimenti:Array.from({length:n},()=>({id:'pn',importo:10,fonte:'prima_nota'})),scadenze:[]}:null,error:null as null}));
 apri();await screen.findByText('Segnata, non registrata');
 await waitFor(()=>expect(finto.rpc).toHaveBeenCalledWith('dettaglio_pagamento_costo',{p_costo:'cost1'}));
 if(n===0)await screen.findByRole('button',{name:/Togli il pagamento/});else expect(screen.queryByRole('button',{name:/Togli il pagamento/})).not.toBeInTheDocument();
});

it("mostra l'incoerenza del piano senza trasformare la differenza in saldo",async()=>{
  finto.dati.fatture_ricevute = {...FIC,netto_a_pagare:0,piano_pagamento:[{importo:0,scadenza:null}]};
  apri();
  expect(await screen.findByText(/Il piano indica zero/)).toBeInTheDocument();
});

it("avverte quando il totale proviene da un calcolo e manca nel corpo XML",async()=>{
  finto.dati.fatture_ricevute = {...conXml(),xml_raw:XML_DETTAGLI.replace("<ImportoTotaleDocumento>434.32</ImportoTotaleDocumento>","")};
  apri();
  expect(await screen.findByText(/Totale non dichiarato/)).toBeInTheDocument();
});
