import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const stato = vi.hoisted(() => ({ righe: null as unknown, costo: null as unknown, rpc: vi.fn(), chiudi: vi.fn(), scelte: 0, condiviso: false, xml: null as string | null, legami: [] as unknown[], merce: {} as unknown }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canManagePurchasing: true, solaLettura: false }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: (f: string, a: unknown) => { stato.rpc(f, a); return Promise.resolve({ data: f === "fattura_voci_merce" ? stato.merce : f === "fattura_crea_bolle" ? { creati: [{ id: "ddt-1", numero: "AB1" }] } : {}, error: null }); },
  from: (t: string) => {
    const q: Record<string, unknown> = {};
    Object.assign(q, { select: () => q, eq: () => q, is:()=>q, order:()=>q, neq: () => Promise.resolve({data: stato.condiviso ? [{id:"altra",tipo_documento:"TD01"}] : [], error:null}), limit:()=>Promise.resolve({data:[],error:null}), maybeSingle: () => Promise.resolve({ data: t === "fatture_ricevute" ? { righe: stato.righe, xml_raw: stato.xml } : stato.costo, error: null }),
      then: (ok: (v: unknown) => unknown) => ok({ data: t === "fattura_ddt" ? stato.legami : t === "fatture_ricevute" && stato.condiviso ? [{id:"altra",tipo_documento:"TD01"}] : [], error: null }) });
    return q;
  },
} }));
vi.mock("@/lib/orders/financialRefresh", () => ({ refreshFinancialQueries: vi.fn() }));
vi.mock("@/components/warehouse/OrderSelectCombobox", () => ({
  OrderSelectCombobox: ({ value, onChange, placeholder }: { value?: string; onChange: (id: string) => void; placeholder?: string }) => (
    <button type="button" aria-label={placeholder} onClick={() => onChange(`c${++stato.scelte}`)}>{value ?? "nessuna"}</button>
  ),
}));
import { CollegaFatturaCommesseDialog } from "@/components/fatturazione/CollegaFatturaCommesseDialog";
import { battiTasti, IMPORTI_BATTUTI, riscrivi } from "../helpers/battiTasti";

const fattura = { id: "f1", numero: "F1", fornitore: "Aluplast", imponibile: 1000, totale: 1220, companyCostId: "k1" };
const mostra = (extra = {}, suImponibile = false) => render(<QueryClientProvider client={new QueryClient()}><CollegaFatturaCommesseDialog suImponibile={suImponibile} companyId="co" onChiudi={stato.chiudi} fattura={{ ...fattura, ...extra }} /></QueryClientProvider>);
beforeEach(() => { vi.clearAllMocks(); stato.righe = null; stato.costo = { order_id: null, allocations: [], quota_magazzino: null, quota_magazzino_righe: null }; stato.scelte = 0; stato.condiviso = false; stato.xml = null; stato.legami = []; stato.merce = {}; });
afterEach(cleanup);

describe("Collegare una fattura alle commesse", () => {
  it("il caso normale: scegli la commessa e salvi, senza importi da scrivere", async () => {
    mostra();
    expect(await screen.findByText(/1\.220,00/)).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Cerca la commessa…" }));
    expect(screen.queryByLabelText("Importo della commessa 1")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(stato.rpc).toHaveBeenCalledWith("fattura_collega_commesse", { p_fattura_id: "f1", p_quote: [{ order_id: "c1", importo: 1000 }], p_magazzino: 0, p_magazzino_righe: null }));
    await waitFor(() => expect(stato.chiudi).toHaveBeenCalled());
  });
  it("dividendo, gli importi hanno l'IVA e l'altra commessa prende il resto; si salva l'imponibile", async () => {
    mostra();
    fireEvent.click(await screen.findByRole("button", { name: "Cerca la commessa…" }));
    fireEvent.click(screen.getByRole("button", { name: "Dividi su un’altra commessa" }));
    expect(screen.getByLabelText("Importo della commessa 1")).toHaveValue("610");
    expect(screen.getByLabelText("Importo della commessa 2")).toHaveValue("610");
    fireEvent.click(screen.getAllByRole("button", { name: "Cerca la commessa…" })[1]);
    fireEvent.change(screen.getByLabelText("Importo della commessa 1"), { target: { value: "244" } });
    expect(screen.getByLabelText("Importo della commessa 2")).toHaveValue("976");
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(stato.rpc).toHaveBeenCalledWith("fattura_collega_commesse", { p_fattura_id: "f1", p_quote: [{ order_id: "c1", importo: 200 }, { order_id: "c2", importo: 800 }], p_magazzino: 0, p_magazzino_righe: null }));
  });
  it("dal riepilogo divide il netto per percentuale e conserva gli importi passando agli euro", async () => {
    mostra({}, true);
    fireEvent.click(await screen.findByRole("button", { name: "Cerca la commessa…" }));
    fireEvent.click(screen.getByRole("button", { name: "Dividi su un’altra commessa" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Cerca la commessa…" })[1]);
    fireEvent.click(screen.getByRole("button", { name: "Percentuali" }));
    fireEvent.change(screen.getByLabelText("Percentuale della commessa 1"), { target: { value: "32,15" } });
    fireEvent.click(screen.getByRole("button", { name: "Importi" }));
    expect(screen.getByLabelText("Importo della commessa 2")).toHaveValue("678,5");
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(stato.rpc).toHaveBeenCalledWith("fattura_collega_commesse", {
      p_fattura_id: "f1", p_quote: [{ order_id: "c1", importo: 321.5 }, { order_id: "c2", importo: 678.5 }], p_magazzino: 0, p_magazzino_righe: null,
    }));
  });
  it("un costo condiviso tra documenti non può essere sovrascritto dalla singola fattura", async () => {
    stato.condiviso = true;
    mostra({}, true);
    await screen.findByText(/raggruppa più fatture/);
    expect(screen.queryByRole("button", { name: "Salva" })).toBeNull();
  });
  it("oltre il totale non si salva", async () => {
    mostra();
    fireEvent.click(await screen.findByRole("button", { name: "Cerca la commessa…" }));
    fireEvent.click(screen.getByRole("button", { name: "Dividi su un’altra commessa" }));
    fireEvent.click(screen.getByRole("button", { name: "Dividi su un’altra commessa" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Cerca la commessa…" })[1]);
    fireEvent.click(screen.getAllByRole("button", { name: "Cerca la commessa…" })[2]);
    fireEvent.change(screen.getByLabelText("Importo della commessa 3"), { target: { value: "5000" } });
    expect(screen.getByRole("alert")).toHaveTextContent("superano");
    expect(screen.getByRole("button", { name: "Salva" })).toBeDisabled();
  });
  it("togliendo la seconda commessa, la prima torna ad avere tutto", async () => {
    mostra();
    fireEvent.click(await screen.findByRole("button", { name: "Cerca la commessa…" }));
    fireEvent.click(screen.getByRole("button", { name: "Dividi su un’altra commessa" }));
    fireEvent.click(screen.getByRole("button", { name: "Togli la commessa 2" }));
    expect(screen.queryByLabelText("Importo della commessa 1")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(stato.rpc).toHaveBeenCalledWith("fattura_collega_commesse", { p_fattura_id: "f1", p_quote: [{ order_id: "c1", importo: 1000 }], p_magazzino: 0, p_magazzino_righe: null }));
  });
  it("bolla per bolla: la fattura dice quali voci sono di quale bolla, e la bolla caricata propone la sua commessa", async () => {
    stato.righe = [
      { numero_linea: 1, descrizione: "CLS RCK35", imponibile: 468 },
      { numero_linea: 2, descrizione: "CLS RCK37", imponibile: 432 },
      { numero_linea: 3, descrizione: "Pompa", imponibile: 100 },
    ];
    stato.xml = `<p:FatturaElettronica xmlns:p="x"><FatturaElettronicaBody><DatiGenerali>
      <DatiDDT><NumeroDDT>2026-DT05-0004727</NumeroDDT><DataDDT>2026-09-15</DataDDT><RiferimentoNumeroLinea>1</RiferimentoNumeroLinea></DatiDDT>
      <DatiDDT><NumeroDDT>2026-DT03-0001841</NumeroDDT><DataDDT>2026-09-16</DataDDT><RiferimentoNumeroLinea>2</RiferimentoNumeroLinea><RiferimentoNumeroLinea>3</RiferimentoNumeroLinea></DatiDDT>
      </DatiGenerali></FatturaElettronicaBody></p:FatturaElettronica>`;
    stato.legami = [{ numero_ddt: "2026-DT05-0004727", data_ddt: "2026-09-15", ddt_ricezione_id: "b1", ddt_ricezione: { order_id: "cantiere" } }];
    mostra();
    fireEvent.click(await screen.findByRole("button", { name: "Bolla per bolla (2)" }));
    expect(screen.getByText("DDT 2026-DT05-0004727")).toBeInTheDocument();
    expect(screen.getByText("dalla bolla caricata")).toBeInTheDocument();
    // La seconda bolla: una scelta per due voci.
    fireEvent.click(screen.getAllByRole("button", { name: "Commessa…" })[1]);
    expect(screen.getByRole("checkbox", { name: /Registra anche la bolla mancante/ })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(stato.rpc).toHaveBeenCalledWith("fattura_collega_commesse", expect.objectContaining({
      p_quote: [expect.objectContaining({ order_id: "cantiere", importo: 468, righe: [1] }), expect.objectContaining({ order_id: "c1", importo: 532, righe: [2, 3] })],
    })));
    // La bolla mai caricata si registra dalla fattura, sulla commessa scelta; quella caricata no.
    await waitFor(() => expect(stato.rpc).toHaveBeenCalledWith("fattura_crea_bolle", { p_fattura: "f1", p_bolle: [{ numero: "2026-DT03-0001841", data: "2026-09-16", order_id: "c1" }] }));
  });
  it("voce per voce: ogni voce va sulla sua commessa", async () => {
    stato.righe = [{ numero_linea: 1, descrizione: "Moduli", imponibile: 700 }, { numero_linea: 2, descrizione: "Trasporto", imponibile: 300 }];
    mostra();
    fireEvent.click(await screen.findByRole("button", { name: "Voce per voce" }));
    const [a, b] = screen.getAllByRole("button", { name: "Commessa…" });
    fireEvent.click(a); fireEvent.click(b);
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(stato.rpc).toHaveBeenCalledWith("fattura_collega_commesse", { p_fattura_id: "f1", p_quote: [{ order_id: "c1", importo: 700, righe: [1] }, { order_id: "c2", importo: 300, righe: [2] }], p_magazzino: 0, p_magazzino_righe: null }));
  });
  it("riparte da com'è, con l'IVA, e si può scollegare", async () => {
    stato.costo = { order_id: null, allocations: [{ order_id: "x", pct: 60, importo: 600 }, { order_id: "y", pct: 40, importo: 400 }] };
    mostra();
    await waitFor(() => expect(screen.getByLabelText("Importo della commessa 2")).toHaveValue("488"));
    fireEvent.click(screen.getByRole("button", { name: "Scollega" }));
    await waitFor(() => expect(stato.rpc).toHaveBeenCalledWith("fattura_collega_commesse", { p_fattura_id: "f1", p_quote: [], p_magazzino: 0, p_magazzino_righe: null }));
  });
  it("una parte resta in magazzino: commesse + magazzino + spese generali = imponibile", async () => {
    mostra();
    fireEvent.click(await screen.findByRole("button", { name: "Cerca la commessa…" }));
    fireEvent.click(screen.getByRole("button", { name: "Una parte resta in magazzino" }));
    // La casella si apre facendo spazio: senza residuo dimezza l'ultima commessa.
    fireEvent.change(screen.getByLabelText("Importo che resta a magazzino"), { target: { value: "220" } });
    fireEvent.change(screen.getByLabelText("Importo della commessa 1"), { target: { value: "610" } });
    // 610 alla commessa + 220 a magazzino su 1.220: i 390 che restano sono spese generali.
    expect(screen.getByText(/Restano .*390,00.* e dal magazzino: vanno nelle spese generali\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(stato.rpc).toHaveBeenCalledWith("fattura_collega_commesse", {
      p_fattura_id: "f1", p_quote: [{ order_id: "c1", importo: 500 }], p_magazzino: 180.33, p_magazzino_righe: null,
    }));
  });
  it("commesse più magazzino oltre il totale non si salva", async () => {
    mostra();
    fireEvent.click(await screen.findByRole("button", { name: "Cerca la commessa…" }));
    fireEvent.click(screen.getByRole("button", { name: "Una parte resta in magazzino" }));
    fireEvent.change(screen.getByLabelText("Importo della commessa 1"), { target: { value: "1220" } });
    fireEvent.change(screen.getByLabelText("Importo che resta a magazzino"), { target: { value: "500" } });
    expect(screen.getByRole("alert")).toHaveTextContent("Commesse e magazzino insieme superano");
    expect(screen.getByRole("button", { name: "Salva" })).toBeDisabled();
  });
  it("voce per voce: una voce può restare a magazzino, e riaprendo si ritrova lì", async () => {
    stato.righe = [{ numero_linea: 1, descrizione: "Moduli", imponibile: 700 }, { numero_linea: 2, descrizione: "Viti avanzate", imponibile: 300 }];
    mostra();
    fireEvent.click(await screen.findByRole("button", { name: "Voce per voce" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Commessa…" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "Manda a magazzino: Viti avanzate" }));
    expect(screen.getByText("Resta a magazzino")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(stato.rpc).toHaveBeenCalledWith("fattura_collega_commesse", {
      p_fattura_id: "f1", p_quote: [{ order_id: "c1", importo: 700, righe: [1] }], p_magazzino: 300, p_magazzino_righe: [2],
    }));
  });
  it("riaprendo una fattura con voci a magazzino, quelle voci sono ancora a magazzino", async () => {
    stato.righe = [{ numero_linea: 1, descrizione: "Moduli", imponibile: 700 }, { numero_linea: 2, descrizione: "Viti avanzate", imponibile: 300 }];
    stato.costo = { order_id: null, allocations: [{ order_id: "x", pct: 70, importo: 700, righe: [1] }], quota_magazzino: 300, quota_magazzino_righe: [2] };
    mostra();
    expect(await screen.findByText("Resta a magazzino")).toBeInTheDocument();
  });
  it("sull'ordine d'acquisto non si salva: la commessa viene da lì", async () => {
    mostra({ purchaseOrderId: "po1" });
    expect(await screen.findByRole("status")).toHaveTextContent("ordine d’acquisto");
    expect(screen.queryByRole("button", { name: "Salva" })).toBeNull();
  });
});

/**
 * La finestra chiede una cosa sola: resta stretta (19/11/2026). Il contenitore operativo di serie è
 * «spazio», 1.280 px, e la regola del foglio di stile batte le classi Tailwind: su un portatile la
 * finestra riempiva lo schermo e «Salva» finiva fuori vista, come nel video di Impresa Vulcano.
 */
describe("l'ampiezza della finestra", () => {
  it("è quella di una conferma, non quella larga di serie", () => {
    const sorgente = readFileSync(
      resolve(process.cwd(), "src/components/fatturazione/CollegaFatturaCommesseDialog.tsx"),
      "utf8",
    );
    expect(sorgente).toMatch(/<DialogContent[^>]*ampiezza="conferma"/);
  });

  describe("voce per voce, entra in magazzino", () => {
    const righe = [
      { numero_linea: 1, descrizione: "Profilo alluminio", quantita: 10, unita_misura: "m", prezzo_unitario: 50, imponibile: 500 },
      { numero_linea: 2, descrizione: "Trasporto", quantita: 1, unita_misura: "servizio", prezzo_unitario: 100, imponibile: 100 },
      { numero_linea: 3, descrizione: "Vite inox", quantita: 100, unita_misura: "pz", prezzo_unitario: 4, imponibile: 400 },
    ];
    const voce = (n: number, stato_: string, bolla: string | null = null) => ({ n, tipo: null as string | null, stato: stato_, bolla_id: bolla ? `b${bolla}` : null, bolla_numero: bolla, riga_bolla: !!bolla });
    it("dice voce per voce cosa ha fatto la bolla, e se la ripartizione la contraddice", async () => {
      stato.righe = righe;
      stato.merce = { bolle: 1, voci: [voce(1, "in_magazzino", "901"), voce(2, "bolla_non_attribuita"), voce(3, "in_cantiere", "901")] };
      mostra();
      fireEvent.click(await screen.findByRole("button", { name: "Voce per voce" }));
      fireEvent.click(screen.getByRole("button", { name: "Manda a magazzino: Profilo alluminio" }));
      fireEvent.click(screen.getByRole("button", { name: "Manda a magazzino: Vite inox" }));
      expect(await screen.findByText("Entrata in magazzino · DDT 901")).toBeInTheDocument();
      expect(screen.getByText("La bolla 901 l'ha consegnata in cantiere: non entra in magazzino")).toBeInTheDocument();
      // il trasporto non è merce, ma non va a magazzino: niente da dire
      expect(screen.queryByText(/Non è merce/)).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Manda a magazzino: Trasporto" }));
      expect(screen.getByText("Non è merce: a magazzino va solo il costo")).toBeInTheDocument();
      expect(screen.queryByText(/Crea anche la bolla/)).toBeNull();
    });
    it("senza bolla propone di crearla dalla fattura, e la crea dopo il salvataggio", async () => {
      stato.righe = righe;
      stato.merce = { bolle: 0, voci: [voce(1, "senza_bolla"), voce(2, "senza_bolla"), voce(3, "senza_bolla")] };
      mostra();
      fireEvent.click(await screen.findByRole("button", { name: "Voce per voce" }));
      expect(screen.queryByText(/Crea anche la bolla/)).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Manda a magazzino: Profilo alluminio" }));
      expect(await screen.findByText("Solo il costo: senza bolla la merce non entra")).toBeInTheDocument();
      expect(screen.getByRole("checkbox")).not.toBeChecked();
      fireEvent.click(screen.getByText(/Crea anche la bolla dalla fattura/));
      for (const b of screen.getAllByRole("button", { name: "Commessa…" })) fireEvent.click(b);
      fireEvent.click(screen.getByRole("button", { name: "Salva" }));
      await waitFor(() => expect(stato.rpc).toHaveBeenCalledWith("fattura_crea_bolle", { p_fattura: "f1" }));
      const ordine = stato.rpc.mock.calls.map((c) => c[0]);
      expect(ordine.indexOf("fattura_collega_commesse")).toBeLessThan(ordine.indexOf("fattura_crea_bolle"));
    });
    it("prepara la ricezione senza salvare quote o creare movimenti al doppio clic", async () => {
      stato.righe = righe;
      stato.merce = { bolle: 0, voci: [voce(1, "senza_bolla"), voce(2, "senza_bolla")] };
      mostra();
      const bottone = await screen.findByRole("button", { name: "Ricevi merce" });
      fireEvent.click(bottone);
      fireEvent.click(bottone);
      expect(await screen.findByRole("link", { name: /Verifica consegna AB1/ })).toHaveAttribute("href", "/azienda/ddt/ddt-1?conferma=1");
      expect(stato.rpc.mock.calls.filter(([nome]) => nome !== "fattura_voci_merce")).toEqual([["fattura_crea_bolle", { p_fattura: "f1" }]]);
      expect(stato.chiudi).not.toHaveBeenCalled();
    });
    it("senza consenso esplicito registra solo la quota economica", async () => {
      stato.righe = righe;
      stato.merce = { bolle: 0, voci: [voce(1, "senza_bolla"), voce(2, "senza_bolla"), voce(3, "senza_bolla")] };
      mostra();
      fireEvent.click(await screen.findByRole("button", { name: "Cerca la commessa…" }));
      fireEvent.click(screen.getByRole("button", { name: "Una parte resta in magazzino" }));
      expect(await screen.findByRole("checkbox")).not.toBeChecked();
      fireEvent.click(screen.getByRole("button", { name: "Salva" }));
      await waitFor(() => expect(stato.chiudi).toHaveBeenCalled());
      expect(stato.rpc).not.toHaveBeenCalledWith("fattura_crea_bolle", expect.anything());
    });
  });
});

it.each([true, false])("Spese generali da Collega, già assegnata = %s", async (assegnata) => {
  const scegli = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}>
    <CollegaFatturaCommesseDialog companyId="co" onChiudi={stato.chiudi} fattura={fattura}
      speseGenerali={{ sigla: "SG", assegnata, scegli }} />
  </QueryClientProvider>);
  fireEvent.click(await screen.findByRole("button", { name: "SG · Spese generali" }));
  expect(scegli).toHaveBeenCalledTimes(assegnata ? 0 : 1);
  expect(stato.rpc).not.toHaveBeenCalledWith("fattura_collega_commesse", expect.anything());
});

it("riapre la riga unica su tre cantieri e mantiene tutti i riferimenti al salvataggio", async () => {
  stato.righe = [{ numero_linea: 7, descrizione: "Posa", imponibile: 1000 }];
  const quote = [333.33,333.33,333.34].map((importo,i)=>({order_id:"c"+(i+1),importo,righe:[7]}));
  stato.costo = { order_id:null, allocations:quote.map(q=>({...q,pct:q.importo/10})) };
  mostra({},true);
  expect(await screen.findByText(/La stessa voce/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Salva"}));
  await waitFor(()=>expect(stato.rpc).toHaveBeenCalledWith("fattura_collega_commesse",expect.objectContaining({p_quote:quote})));
});

// Un tasto alla volta (23/12/2026): «1.250» metteva 1,25 € sulla prima commessa e tutto il resto sull'altra.
describe("Importi e percentuali scritti a mano", () => {
  const unaCommessa = async () => {
    mostra({ imponibile: 5000, totale: 6100 }, true);
    fireEvent.click(await screen.findByRole("button", { name: "Cerca la commessa…" }));
  };
  const dueCommesse = async (unita?: "Percentuali") => {
    await unaCommessa();
    fireEvent.click(screen.getByRole("button", { name: "Dividi su un’altra commessa" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Cerca la commessa…" })[1]);
    if (unita) fireEvent.click(screen.getByRole("button", { name: unita }));
  };
  const conMagazzino = async () => {
    await unaCommessa();
    fireEvent.click(screen.getByRole("button", { name: "Una parte resta in magazzino" }));
    return screen.getByLabelText("Importo che resta a magazzino");
  };
  /** Seleziona tutto e scrive sopra: svuotata, la casella del magazzino si toglie. */
  const scriviSopra = (campo: HTMLElement, testo: string) => {
    fireEvent.change(campo, { target: { value: testo[0] } });
    battiTasti(campo, testo.slice(1));
  };
  const salvato = async (dati: Record<string, unknown>) => {
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(stato.rpc).toHaveBeenCalledWith("fattura_collega_commesse", expect.objectContaining(dati)));
  };
  const nonSiLegge = (campo: HTMLElement) => {
    fireEvent.blur(campo);
    expect(campo).toHaveValue("12o");
    expect(campo).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("Numero non valido")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salva" })).toBeDisabled();
  };

  it.each(IMPORTI_BATTUTI)("«%s» sulla prima commessa vale %s, il resto va sull'altra", async (scritto, letto) => {
    await dueCommesse();
    const campo = screen.getByLabelText("Importo della commessa 1");
    riscrivi(campo, scritto);
    expect(campo).toHaveValue(scritto);
    await salvato({ p_quote: [{ order_id: "c1", importo: letto }, { order_id: "c2", importo: 5000 - letto }] });
  });

  it("«12,5» per cento è un ottavo", async () => {
    await dueCommesse("Percentuali");
    const campo = screen.getByLabelText("Percentuale della commessa 1");
    riscrivi(campo, "12,5");
    expect(campo).toHaveValue("12,5");
    await salvato({ p_quote: [{ order_id: "c1", importo: 625 }, { order_id: "c2", importo: 4375 }] });
  });

  it("a magazzino «1.250» vale 1250", async () => {
    scriviSopra(await conMagazzino(), "1.250");
    riscrivi(screen.getByLabelText("Importo della commessa 1"), "3.750");
    await salvato({ p_quote: [{ order_id: "c1", importo: 3750 }], p_magazzino: 1250 });
  });

  it("un importo che non si legge ferma il salvataggio, e nelle percentuali non diventa «NaN»", async () => {
    await dueCommesse();
    const campo = screen.getByLabelText("Importo della commessa 1");
    riscrivi(campo, "12o");
    nonSiLegge(campo);
    fireEvent.click(screen.getByRole("button", { name: "Percentuali" }));
    expect(screen.getByLabelText("Percentuale della commessa 1")).toHaveValue("");
  });

  it("una percentuale che non si legge resta lì, anche uscendo dal campo", async () => {
    await dueCommesse("Percentuali");
    const campo = screen.getByLabelText("Percentuale della commessa 1");
    riscrivi(campo, "12o");
    nonSiLegge(campo);
  });

  it("a magazzino un importo che non si legge non vale zero: ferma il salvataggio", async () => {
    const campo = await conMagazzino();
    scriviSopra(campo, "12o");
    nonSiLegge(campo);
  });
});
