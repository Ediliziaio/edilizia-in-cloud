import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const stato = vi.hoisted(() => ({ insert: vi.fn(), update: vi.fn(), delete: vi.fn(), errore: null as { message: string } | null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() } }));
const riga = vi.hoisted(() => () => ({ select: () => ({ maybeSingle: async (): Promise<{ data: { id: string }; error: null }> => ({ data: { id: "nuovo-evento" }, error: null }) }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({
  select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { first_name: "Anna", email: "anna@example.test", phone: "", optout_whatsapp: false, optout_email: false } }) }) }),
  insert: (campi: unknown) => { stato.insert(campi); return riga(); },
  update: (campi: unknown) => ({ eq: (_: string, id: string) => { stato.update(campi, id); return riga(); } }),
  delete: () => ({ eq: async (_: string, id: string) => { stato.delete(id); return { error: stato.errore }; } }),
}) } }));
import { toast } from "sonner";
import { PromessaPagamento } from "@/components/admin/settings/PromessaPagamento";
import { SollecitoDialog } from "@/components/admin/settings/SollecitoDialog";
import type { ClienteRegistro } from "@/components/admin/settings/SchedaClienteServizi";
import { RegistroPagamenti } from "@/components/admin/settings/RegistroPagamenti";
import { StoricoSolleciti } from "@/components/admin/settings/StoricoSolleciti";
import { contiPerContratto, type EventoCliente } from "@/components/admin/settings/contiServizi";
import { oggiLocale, type ContrattoRiga } from "@/components/admin/settings/formatoServizi";

vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn(async () => undefined) }, configurable: true });

const contratto = (id: string, extra: Partial<ContrattoRiga> = {}): ContrattoRiga => ({ id, contact_id: "k", company_id: null, cliente_nome: "Alfa", commerciale: null, product_line_id: "l", provvigione_pct: null, provvigione_scaglioni: null, billing_model: "retainer_fisso", ricorrenza: "mensile", importo: 400, stato: "attivo", data_inizio: "2026-10-01", ...extra });
const cliente: ClienteRegistro<ContrattoRiga> = { id: "k", nome: "Alfa", righe: [contratto("c")], attivi: 1, mancanti: 0, alMese: 400, ritardo: 52, promessa: null, sollecitato: "2026-12-01", daSollecitare: true, eventi: [], scadenza: null, conto: { incassatoTot: 0, daIncassare: 1200, inRitardo: 800, scopertoDa: "2026-10-01", registrati: 3 } };
const mese = (periodo: string) => ({ id: periodo, service_client_id: "c", periodo, importo_dovuto: 400, importo_incassato: 0 });
const conQuery = (figlio: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{figlio}</QueryClientProvider>);
const apriSollecito = (extra: Partial<ClienteRegistro<ContrattoRiga>> = {}) => conQuery(<SollecitoDialog cliente={{ ...cliente, ...extra }} onClose={vi.fn()} incassi={new Map([["c", [mese("2026-10-01"), mese("2026-11-01"), mese("2026-12-01")]]])} meseCorrente="2026-12" servizi={new Map()} onFatto={vi.fn()} />);

describe("sollecito", () => {
  beforeEach(() => { vi.clearAllMocks(); stato.errore = null; });

  it("un secondo invio corregge lo stesso sollecito; «Non l'ho mandato» lo toglie", async () => {
    apriSollecito();
    fireEvent.click(screen.getByRole("button", { name: "Copia" }));
    await screen.findByText(/Segnato come sollecitato oggi/);
    expect(stato.insert).toHaveBeenCalledWith(expect.objectContaining({ contact_id: "k", tipo: "sollecito", canale: "copia", incassi: ["2026-10-01", "2026-11-01"], da: "2026-10-01", fino: "2026-11-01", importo: 800 }));
    fireEvent.click(await screen.findByRole("link", { name: "Apri email" }));
    await waitFor(() => expect(stato.update).toHaveBeenCalledWith(expect.objectContaining({ canale: "email" }), "nuovo-evento"));
    expect(stato.insert).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Non l'ho mandato" }));
    await waitFor(() => expect(stato.delete).toHaveBeenCalledWith("nuovo-evento"));
    await waitFor(() => expect(screen.queryByText(/Segnato come sollecitato oggi/)).toBeNull());
  });

  it("due clic di fila fanno un sollecito solo", async () => {
    apriSollecito();
    const copia = screen.getByRole("button", { name: "Copia" });
    fireEvent.click(copia); fireEvent.click(copia);
    await waitFor(() => expect(stato.update).toHaveBeenCalledTimes(1));
    expect(stato.insert).toHaveBeenCalledTimes(1);
  });

  it("dopo una promessa mancata chiede anche il mese in corso", async () => {
    apriSollecito({ promessa: { id: "p", data: "2026-12-10", nota: null, mancata: true } });
    fireEvent.click(screen.getByRole("button", { name: "Copia" }));
    await waitFor(() => expect(stato.insert).toHaveBeenCalledWith(expect.objectContaining({ fino: "2026-12-01", importo: 1200 })));
  });

  it("riaperta lo stesso giorno, il sollecito di prima si può ancora togliere", async () => {
    apriSollecito({ eventi: [{ id: "mattina", contact_id: "k", tipo: "sollecito", giorno: oggiLocale(), incassi: ["2026-10-01"], da: "2026-10-01", fino: "2026-10-01", importo: 400, canale: "copia", promessa_data: null, nota: null, created_at: `${oggiLocale()}T08:00:00Z` }] });
    fireEvent.click(screen.getByRole("button", { name: "Non l'ho mandato" }));
    await waitFor(() => expect(stato.delete).toHaveBeenCalledWith("mattina"));
  });

  it("«Annulla» nell'avviso toglie il sollecito, anche a finestra chiusa", async () => {
    const { unmount } = apriSollecito();
    fireEvent.click(screen.getByRole("button", { name: "Copia" }));
    await screen.findByText(/Segnato come sollecitato oggi/);
    const avviso = vi.mocked(toast.success).mock.calls.at(-1)![1] as unknown as { id: string; action: { onClick: () => void } };
    expect(avviso.id).toBe("sollecito-k");
    unmount();
    avviso.action.onClick();
    await waitFor(() => expect(stato.delete).toHaveBeenCalledWith("nuovo-evento"));
  });

  it("se l'annullamento non riesce lo dice e resta segnato", async () => {
    apriSollecito();
    fireEvent.click(screen.getByRole("button", { name: "Copia" }));
    const annulla = await screen.findByRole("button", { name: "Non l'ho mandato" });
    stato.errore = { message: "Failed to fetch" };
    fireEvent.click(annulla);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("Non annullato"), expect.anything()));
    expect(screen.getByRole("button", { name: "Non l'ho mandato" })).toBeTruthy();
  });
});

describe("data promessa", () => {
  beforeEach(() => { vi.clearAllMocks(); stato.errore = null; });
  const evento = (giorno: string): EventoCliente => ({ id: "p", contact_id: "k", tipo: "promessa", giorno, incassi: ["2026-10-01"], da: "2026-10-01", fino: "2026-12-01", importo: null, canale: null, promessa_data: "2099-01-10", nota: "bonifico", created_at: `${giorno}T10:00:00Z` });
  const apri = (e: EventoCliente | null) => {
    conQuery(<PromessaPagamento contactId="k" eventi={e ? [e] : []} promessa={e && { id: "p", data: "2099-01-10", nota: "bonifico", mancata: false }} scoperti={[mese("2026-10-01"), mese("2026-12-01")]} onFatto={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: e ? "Cambia data" : "Data promessa" }));
  };

  it("salva giorno, nota e mesi a cui si riferisce", async () => {
    apri(null);
    fireEvent.change(await screen.findByLabelText("Quando ha detto che paga"), { target: { value: "2099-01-10" } });
    fireEvent.change(screen.getByLabelText("Nota"), { target: { value: " bonifico " } });
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(stato.insert).toHaveBeenCalledWith(expect.objectContaining({ contact_id: "k", tipo: "promessa", promessa_data: "2099-01-10", nota: "bonifico", incassi: ["2026-10-01", "2026-12-01"], da: "2026-10-01", fino: "2026-12-01" })));
  });

  it("tolta un altro giorno resta nello storico; lo stesso giorno è una correzione", async () => {
    apri(evento("2020-01-01"));
    fireEvent.click(await screen.findByRole("button", { name: "Togli" }));
    await waitFor(() => expect(stato.insert).toHaveBeenCalledWith(expect.objectContaining({ promessa_data: null, nota: null })));
    expect(stato.update).not.toHaveBeenCalled();
    cleanup();
    apri(evento(oggiLocale()));
    fireEvent.click(await screen.findByRole("button", { name: "Togli" }));
    await waitFor(() => expect(stato.update).toHaveBeenCalledWith(expect.objectContaining({ promessa_data: null }), "p"));
  });
});

describe("storico", () => {
  it("mostra gli ultimi due e poi tutti", () => {
    const e = (n: number, extra: Partial<EventoCliente>): EventoCliente => ({ id: String(n), contact_id: "k", tipo: "sollecito", giorno: `2020-01-0${n}`, incassi: ["x"], da: "2019-12-01", fino: "2019-12-01", importo: 400, canale: "whatsapp", promessa_data: null, nota: null, created_at: `2020-01-0${n}T10:00:00Z`, ...extra });
    render(<StoricoSolleciti eventi={[e(1, { canale: "email" }), e(2, { tipo: "promessa", promessa_data: "2020-01-20", nota: "bonifico" }), e(3, {})]} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getAllByRole("listitem")[0].textContent).toMatch(/3 gen 2020Sollecito · WhatsApp · 400\s€ · dic 2019/);
    expect(screen.getByText(/Ha promesso di pagare il 20 gen 2020: bonifico/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mostra tutti (3)" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
  });
});

describe("filtri del registro", () => {
  const giorno = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const incasso = (id: string, service_client_id: string) => ({ id, service_client_id, periodo: "2020-01-01", importo_dovuto: 400, importo_incassato: 0 });
  const evento = (contact_id: string, incassi: string[], g: string): EventoCliente => ({ id: `e-${contact_id}`, contact_id, tipo: "sollecito", giorno: g, incassi, da: "2020-01-01", fino: "2020-01-01", importo: 400, canale: "copia", promessa_data: null, nota: null, created_at: `${g}T10:00:00Z` });
  const contratti = [
    contratto("a1", { contact_id: "a", cliente_nome: "Appena sentito", data_inizio: null }),
    contratto("a2", { contact_id: "a", cliente_nome: "Appena sentito", data_inizio: null, product_line_id: "altro", scadenza: giorno(10) }),
    contratto("b1", { contact_id: "b", cliente_nome: "Sentito da tempo", data_inizio: null, scadenza: giorno(60) }),
  ];
  const apri = (props: { nonAggiornato?: boolean } = {}) => {
    const incassi = [incasso("ia", "a1"), incasso("ib", "b1")];
    const nulla = vi.fn();
    conQuery(<RegistroPagamenti contratti={contratti} incassi={incassi} eventi={[evento("a", ["ia"], giorno(-2)), evento("b", ["ib"], giorno(-7))]} conti={contiPerContratto(incassi, "2026-12")} servizi={[{ id: "l", nome: "Social", colore: null }]} meseCorrente="2026-12" isLoading={false} isError={false} nonAggiornato={!!props.nonAggiornato} onRiprova={nulla} onNuovo={nulla} onFatto={nulla} onNuovoServizio={nulla} onModifica={nulla} onIncassi={nulla} onStato={nulla} onChiudi={nulla} onElimina={nulla} onRinnova={nulla} />);
  };
  const nomi = () => screen.getAllByRole("rowheader").map((r) => r.textContent);
  const scegli = (voce: string) => {
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Situazione del cliente" }), { key: "ArrowDown" });
    fireEvent.click(screen.getByRole("option", { name: voce }));
  };

  it("«Da sollecitare» lascia fuori chi è stato sentito da poco", () => {
    apri();
    scegli("Da sollecitare (1)");
    expect(nomi()).toEqual([expect.stringContaining("Sentito da tempo")]);
  });

  it("«In scadenza» mostra solo chi scade entro trenta giorni", () => {
    apri();
    scegli("In scadenza (1)");
    expect(nomi()).toEqual([expect.stringMatching(/Appena sentito.*scade tra 10 giorni/)]);
  });

  it("se la rilettura non riesce lo dice e tiene i dati", () => {
    apri({ nonAggiornato: true });
    expect(screen.getByRole("status").textContent).toContain("possono essere vecchi");
    expect(nomi()).toHaveLength(2);
  });
});
