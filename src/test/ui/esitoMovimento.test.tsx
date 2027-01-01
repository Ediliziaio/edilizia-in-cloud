import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
const mock = vi.hoisted(() => ({ rpc: vi.fn(), toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("sonner", () => ({ toast: mock.toast }));
vi.mock("@/lib/finance/bankWorkspace", async (o) => ({ ...(await o<object>()), bankRpc: mock.rpc }));
vi.mock("@/lib/finance/bankExternalPayments", () => ({ syncBankExternalPayments: async (): Promise<string[]> => [] }));
import { AlternativeEsito, BadgeEsito, RigaEsitoMovimento, confermabile, type EsitoMovimentoDati } from "@/components/tesoreria/EsitoMovimento";

const movimento = { id: "tx", amount: -7800, currency: "EUR", booking_date: "2026-11-13", links: { remaining: 7800 } } as never;
const esito: EsitoMovimentoDati = {
  esito: "scelta", natura: "parziale", motivi: ["Controparte corrispondente"], mancanti: [], conflitti: [],
  candidati: [
    { chiave: "a", forza: "media", motivi: ["Pagamento parziale: resteranno 1160.00 €"], righe: [{ tipo: "scadenza", id: "s1", titolo: "Manodopera e ponteggio", residuo: 8960, quota: 7800 }] },
    { chiave: "b", forza: "debole", motivi: ["Giroconto"], righe: [{ tipo: "movimento", id: "m2", titolo: "Giroconto IVA", residuo: 7800, quota: 7800 }] },
  ],
};

beforeEach(() => { vi.clearAllMocks(); mock.rpc.mockResolvedValue({}); });

describe("esito del motore nel popup del movimento", () => {
  it("verifica anche una scadenza e permette di indicare una distinta non rilevata", async () => {
    const fatto = vi.fn();
    render(<QueryClientProvider client={new QueryClient()}><AlternativeEsito company="c" movement={movimento} esito={esito} puoAbbinare onAbbinato={fatto} /></QueryClientProvider>);
    expect(screen.getByText("2 alternative")).toBeInTheDocument();
    // Il giroconto non si conferma da qui: è un movimento, non una fattura o una scadenza.
    expect(screen.getByText("a mano")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Verifica Manodopera e ponteggio" }));
    fireEvent.click(screen.getByRole("button", { name: "Usa una distinta Ri.Ba." }));
    fireEvent.change(screen.getByLabelText("Numero distinta"), {target:{value:"54321"}});
    fireEvent.change(screen.getByLabelText("Prova verificata"), {target:{value:"Riga 2 documento 12/A"}});
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", {name:"Registra abbinamento"}));
    await waitFor(() => expect(fatto).toHaveBeenCalled());
    expect(mock.rpc).toHaveBeenCalledWith("tes_conferma_verificata", {
      p_fonte:"distinta", p_riferimento:"54321", p_dettaglio:"Riga 2 documento 12/A", p_residuo:7800,
      p_company: "c", p_tx: "tx", p_rows: [{ tipo: "scadenza", id: "s1", importo: 7800 }], p_note: null,
    });
  });

  it("si conferma solo con fatture o scadenze e quote positive", () => {
    expect(confermabile(esito.candidati![0])).toBe(true);
    expect(confermabile(esito.candidati![1])).toBe(false);
    expect(confermabile({ ...esito.candidati![0], righe: [{ tipo: "documento", id: "nc", titolo: "NC", residuo: 200, quota: -200 }] })).toBe(false);
  });

  it("scartare chiede il motivo e lo manda al motore", async () => {
    const cambiato = vi.fn();
    render(<RigaEsitoMovimento company="c" movement={movimento} esito={esito} puoScrivere onCambiato={cambiato} />);
    expect(screen.getByText("Da scegliere")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Scarta proposta" }));
    const conferma = screen.getByRole("button", { name: "Scarta" });
    expect(conferma).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Motivo dello scarto"), { target: { value: "Pagato in contanti" } });
    fireEvent.click(conferma);
    await waitFor(() => expect(cambiato).toHaveBeenCalled());
    expect(mock.rpc).toHaveBeenCalledWith("tesoreria_scarta_esito", { p_company: "c", p_tx: "tx", p_motivo: "Pagato in contanti" });
  });

  it("niente etichetta per i movimenti già collegati o con la proposta scartata", () => {
    const { container, rerender } = render(<BadgeEsito esito={{ ...esito, natura: "gia_riconciliato" }} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<BadgeEsito esito={{ ...esito, scartato_at: "2026-11-15" }} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<BadgeEsito esito={{ ...esito, esito: "conflitto" }} />);
    expect(screen.getByText("Conflitto")).toBeInTheDocument();
  });
});

import { erroreSenzaFattura } from "@/components/tesoreria/MovimentoSenzaFattura";
describe("errore di «Senza fattura» detto chiaro", () => {
  it("il debito già registrato dice cosa fare, con l'importo all'italiana", () => {
    const r = erroreSenzaFattura({ code: "23505", message: "Questa uscita salda un debito già registrato («Bolletta ottobre», 1300.00 €): collegala alla scadenza invece di registrare una spesa nuova, così il costo non si conta due volte." });
    expect(r.titolo).toBe("Questa uscita paga un debito che c'è già");
    expect(r.testo).toContain("1.300,00 €");
    expect(r.testo).toContain("scarta la proposta");
  });
  it("un errore tecnico non arriva grezzo", () => {
    const spia = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = erroreSenzaFattura({ code: "23505", message: "duplicate key value violates unique constraint \"x_pkey\"" });
    expect(r.testo).not.toMatch(/duplicate|constraint/);
    spia.mockRestore();
  });
  it("le frasi del database restano com'erano", () => {
    expect(erroreSenzaFattura({ code: "22023", message: "Scrivi di cosa si tratta." }).testo).toBe("Scrivi di cosa si tratta.");
  });
});

describe("conferma con un clic degli esiti unici e verificati", () => {
  it("compare solo per fattura o giroconto «automatico» e chiama tesoreria_conferma_esito", async () => {
    const cambiato = vi.fn();
    const pronto: EsitoMovimentoDati = { ...esito, esito: "automatico", verificato:true, natura: "documento" };
    // un incasso: le uscite «certe» non si confermano da qui (revisione finale, punto 3)
    const incasso = { ...(movimento as object), amount: 7800 } as never;
    const { rerender } = render(<RigaEsitoMovimento company="c" movement={incasso} esito={pronto} puoScrivere onCambiato={cambiato} />);
    fireEvent.click(screen.getByRole("button", { name: "Conferma" }));
    await waitFor(() => expect(cambiato).toHaveBeenCalled());
    expect(mock.rpc).toHaveBeenCalledWith("tesoreria_conferma_esito", { p_company: "c", p_tx: "tx" });
    rerender(<RigaEsitoMovimento company="c" movement={incasso} esito={{ ...pronto, natura: "parziale" }} puoScrivere onCambiato={cambiato} />);
    expect(screen.queryByRole("button", { name: "Conferma" })).not.toBeInTheDocument();
  });
  it("se il database rifiuta, il suo messaggio arriva così com'è", async () => {
    mock.rpc.mockRejectedValueOnce(new Error("Il movimento non ha più un esito «unico e verificato»: aprilo e collegalo a mano"));
    render(<RigaEsitoMovimento company="c" movement={movimento} esito={{ ...esito, esito: "automatico", natura: "giroconto" }} puoScrivere onCambiato={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Conferma" }));
    await waitFor(() => expect(mock.toast.error).toHaveBeenCalledWith("Non confermato", { description: "Il movimento non ha più un esito «unico e verificato»: aprilo e collegalo a mano" }));
  });
});

describe("conferma con un clic: solo incassi e giroconti", () => {
  const certo: EsitoMovimentoDati = { esito: "automatico", verificato:true, natura: "documento", motivi: [], mancanti: [], conflitti: [], candidati: [] };
  it("su un'uscita «certa» il pulsante non c'è; su un incasso sì", () => {
    const { rerender } = render(<RigaEsitoMovimento company="c" movement={{ id: "u", amount: -300, currency: "EUR", links: { remaining: 300 } } as never} esito={certo} puoScrivere onCambiato={() => undefined} />);
    expect(screen.queryByRole("button", { name: "Conferma" })).toBeNull();
    rerender(<RigaEsitoMovimento company="c" movement={{ id: "i", amount: 300, currency: "EUR", links: { remaining: 300 } } as never} esito={certo} puoScrivere onCambiato={() => undefined} />);
    expect(screen.getByRole("button", { name: "Conferma" })).toBeInTheDocument();
  });
});

it("due sole coincidenze di importo non offrono la conferma immediata", () => {
  const candidati = ["12/A","12/B"].map(id => ({
    chiave: id, forza: "debole" as const, motivi: ["Solo l'importo coincide"],
    righe: [{ tipo: "invoice" as const, id, titolo: id, quota: 732, residuo: 732 }],
  }));
  const m = { id:"x", transaction_type:"credit", amount:732, description:"Accredito effetti distinta 12345", links:{remaining:732} } as never;
  render(<QueryClientProvider client={new QueryClient()}><AlternativeEsito company="c" movement={m} esito={{...esito, esito:"da_gestire", natura:"anticipo_fatture", candidati}} puoAbbinare onAbbinato={vi.fn()} /></QueryClientProvider>);
  expect(screen.queryAllByRole("button",{name:/^Conferma/})).toHaveLength(0);
  expect(screen.getAllByText(/distinta/i).length).toBeGreaterThan(0);
});

it("richiede la distinta e lascia in attesa senza scritture se si annulla", async () => {
  const movimento = { id:"x", transaction_type:"credit", amount:732, description:"Accredito effetti distinta 12345", links:{remaining:732} } as never;
  const dati: EsitoMovimentoDati = { ...esito, esito:"da_gestire", natura:"anticipo_fatture", candidati:[
    { chiave:"x", forza:"debole", motivi:["Solo l'importo coincide"], righe:[{ tipo:"invoice", id:"a", titolo:"12/A", quota:732, residuo:732 }] },
  ] };
  render(<QueryClientProvider client={new QueryClient()}><AlternativeEsito company="c" movement={movimento} esito={dati} puoAbbinare onAbbinato={vi.fn()} /></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button",{name:"Verifica 12/A"}));
  expect(screen.getByLabelText("Numero distinta")).toHaveValue("");
  expect(screen.getByRole("button",{name:"Registra abbinamento"})).toBeDisabled();
  fireEvent.click(screen.getByRole("button",{name:"Lascia in attesa"}));
  expect(mock.rpc.mock.calls.some(([nome]) => nome.includes("conferma"))).toBe(false);
});
