/**
 * Aprendo una commessa si legge quello che si vede (24/12/2026).
 *
 * Le finestre chiuse chiedevano i loro dati insieme alla pagina: archivio delle condizioni, modelli di fasi, feste,
 * calendario Google, dati per la fattura, note… Ora li chiedono quando servono, o appena il puntatore arriva sul loro
 * pulsante. Queste prove tengono fermi i due lati: chiuse non chiedono niente, e aperte non perdono niente.
 */
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Risposta = { data: unknown; error: unknown };
const db = vi.hoisted(() => ({
  letture: [] as string[],
  righe: {} as Record<string, unknown>,
  guaste: new Set<string>(),
  google: null as null | Promise<{ data: unknown; error: unknown }>,
  invio: vi.fn(async (_funzione: string, _dati: unknown) => ({ data: {}, error: null as unknown })),
  appuntamento: vi.fn(),
  mobile: false,
}));
vi.mock("@/integrations/supabase/client", () => {
  const from = (tabella: string) => {
    let colonne = "";
    const q: Record<string, unknown> = {};
    for (const m of ["eq", "in", "or", "is", "not", "order", "limit"]) q[m] = () => q;
    q.select = (c: string) => { colonne = c; return q; };
    const rispondi = async (una: boolean): Promise<Risposta> => {
      db.letture.push(`${tabella}(${colonne})`);
      if (db.guaste.has(tabella)) return { data: null, error: { message: "lettura non riuscita" } };
      const righe = db.righe[tabella];
      return { data: una ? righe ?? null : righe ? [righe].flat() : [], error: null };
    };
    q.maybeSingle = () => rispondi(true);
    q.then = (ok: (r: Risposta) => unknown, ko: (e: unknown) => unknown) => rispondi(false).then(ok, ko);
    return q;
  };
  return {
    supabase: {
      from,
      rpc: (nome: string) => { db.letture.push(`rpc ${nome}`); return db.google ?? Promise.resolve({ data: null, error: null }); },
      functions: { invoke: db.invio },
    },
  };
});
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" }, effectiveCompany: { id: "c1" } }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => db.mobile }));
vi.mock("@/components/telephony/SoftphoneProvider", () => ({ useSoftphoneOptional: (): null => null }));
vi.mock("@/components/contacts/QuickContactSendDialog", () => ({ QuickContactSendDialog: (): null => null }));
vi.mock("@/components/appointments/AppointmentDialog", () => ({
  AppointmentDialog: ({ open }: { open: boolean }) => { db.appuntamento(open); return open ? <p>Editor appuntamento</p> : null; },
}));

import { LinkedAppointments } from "@/components/appointments/LinkedAppointments";
import { OrderFilesDialog } from "@/components/orders/OrderFilesDialog";
import { OrderQuickActions } from "@/components/orders/OrderQuickActions";
import { useCalendarioCantiere } from "@/hooks/useCalendarioCantiere";
import { useCondizioniArchivio } from "@/hooks/useCondizioniArchivio";
import { useContractWorkflowProfile } from "@/hooks/useContractWorkflowProfile";
import { useFinestraPigra } from "@/hooks/useFinestraPigra";
import { useGoogleCalendarSync } from "@/hooks/useGoogleCalendarSync";
import { useImpostazioniAvvio } from "@/hooks/useImpostazioniAvvio";
import { useModelliFasi } from "@/hooks/useModelliFasi";
import { usePesoMediaFasi } from "@/hooks/usePesoMediaFasi";
import { useRiferimentiPaCommessa } from "@/hooks/useRiferimentiPaCommessa";
import { queryKeys } from "@/lib/queryKeys";

const cliente = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const dentro = (qc = cliente()) => ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>;
const lettureDi = (tabella: string) => db.letture.filter((l) => l.startsWith(`${tabella}(`));

beforeEach(() => { db.letture.length = 0; db.righe = {}; db.guaste.clear(); db.google = null; db.mobile = false; vi.clearAllMocks(); });
afterEach(cleanup);

describe("una finestra si monta quando serve", () => {
  function Prova({ aperta }: { aperta: boolean }) {
    const finestra = useFinestraPigra(aperta);
    return <><button onPointerEnter={finestra.prepara}>Apri</button>{finestra.montata && <p>{aperta ? "aperta" : "pronta"}</p>}</>;
  }
  it("chiusa non c'è; col puntatore sul pulsante è pronta; chiudendola resta, per l'uscita e la riapertura", () => {
    const { rerender } = render(<Prova aperta={false} />);
    expect(screen.queryByText("pronta")).toBeNull();
    fireEvent.pointerEnter(screen.getByRole("button", { name: "Apri" }));
    expect(screen.getByText("pronta")).toBeInTheDocument();
    rerender(<Prova aperta />);
    expect(screen.getByText("aperta")).toBeInTheDocument();
    rerender(<Prova aperta={false} />);
    expect(screen.getByText("pronta")).toBeInTheDocument();
  });
  it("aperta senza passare dal pulsante (tocco, scorciatoia) c'è subito", () => {
    const { rerender } = render(<Prova aperta={false} />);
    rerender(<Prova aperta />);
    expect(screen.getByText("aperta")).toBeInTheDocument();
  });
});

describe("le letture delle finestre chiuse", () => {
  const casi: Array<[string, (serve: boolean) => unknown, string[]]> = [
    ["l'archivio delle condizioni", useCondizioniArchivio, ["condizioni_clausole", "condizioni_modelli"]],
    ["i modelli di fasi", useModelliFasi, ["work_phase_templates", "work_phase_template_phases", "work_phase_template_subphases", "company_fasi_settings"]],
    ["le chiusure dell'azienda", (serve) => useCalendarioCantiere(2026, serve), ["hr_festivita"]],
    ["il peso delle fasi", usePesoMediaFasi, ["company_fasi_settings"]],
  ];
  it.each(casi)("%s: chiusa non chiede niente, aperta chiede tutto", async (_nome, hook, tabelle) => {
    const { rerender } = renderHook(({ serve }) => hook(serve), { wrapper: dentro(), initialProps: { serve: false } });
    await act(async () => { await Promise.resolve(); });
    expect(db.letture).toEqual([]);
    rerender({ serve: true });
    await waitFor(() => { for (const tabella of tabelle) expect(lettureDi(tabella)).toHaveLength(1); });
  });
  it("mentre le chiusure arrivano lo si sa: le date delle fasi non si calcolano senza", async () => {
    const { result } = renderHook(() => useCalendarioCantiere(2026), { wrapper: dentro() });
    expect(result.current.chiusureInLettura).toBe(true);
    await waitFor(() => expect(result.current.chiusureInLettura).toBe(false));
  });
});

describe("la riga delle impostazioni si legge una volta sola", () => {
  const useEntrambi = () => ({ profilo: useContractWorkflowProfile(), avvio: useImpostazioniAvvio() });
  it("profilo dei contratti e impostazioni di avvio dalla stessa lettura, con gli stessi valori di prima", async () => {
    db.righe.company_fasi_settings = {
      modello_fasi_predefinito: "m1", controlli_avvio: ["date", "fasi"], tipi_lavoro: ["bagno"], misure_regola: { bagno: "definitive" },
      contract_workflow_profile: "manutenzione_stradale_su_ordine",
    };
    const { result } = renderHook(useEntrambi, { wrapper: dentro() });
    await waitFor(() => expect(result.current.profilo.data).toBe("manutenzione_stradale_su_ordine"));
    expect(result.current.avvio).toMatchObject({ modelloFasi: "m1", controlli: ["date", "fasi"], tipiLavoro: ["bagno"], misureRegola: { bagno: "definitive" }, erroreLettura: false });
    expect(lettureDi("company_fasi_settings")).toHaveLength(1);
  });
  it("senza riga il profilo è quello normale; una lettura fallita resta un errore, non «profilo normale»", async () => {
    const vuota = renderHook(useEntrambi, { wrapper: dentro() });
    await waitFor(() => expect(vuota.result.current.profilo.data).toBe("standard"));
    db.guaste.add("company_fasi_settings");
    const guasta = renderHook(useEntrambi, { wrapper: dentro() });
    await waitFor(() => expect(guasta.result.current.profilo.isError).toBe(true));
    expect(guasta.result.current.profilo.data).toBeUndefined();
    expect(guasta.result.current.avvio.erroreLettura).toBe(true);
  });
});

describe("i riferimenti PA usano la commessa già a schermo", () => {
  const riga = { id: "o1", company_id: "c1", customer_id: "cliente", riferimenti_pa_attivi: true };
  const chiave = [...queryKeys.orders.detail("o1"), "c1", "u1"];
  beforeEach(() => { db.righe.anagrafiche_native = { tipo_cliente: "PA", tipo_soggetto: "pa" }; });
  const pagina = (nellaPagina: boolean) => () => {
    const ordine = useQuery({ queryKey: chiave, queryFn: async () => riga, staleTime: 120_000 });
    return useRiferimentiPaCommessa(ordine.data ? "o1" : null, nellaPagina);
  };
  it("nella pagina non la richiede, e risponde come chi la chiede", async () => {
    const chiesta = renderHook(pagina(false), { wrapper: dentro() });
    await waitFor(() => expect(chiesta.result.current.data).toBeDefined());
    expect(lettureDi("orders")).toHaveLength(1);
    db.righe.orders = riga;
    db.letture.length = 0;
    const servita = renderHook(pagina(false), { wrapper: dentro() });
    const giaLetta = renderHook(pagina(true), { wrapper: dentro() });
    await waitFor(() => { expect(servita.result.current.data).toBeDefined(); expect(giaLetta.result.current.data).toBeDefined(); });
    expect(lettureDi("orders")).toHaveLength(1);
    expect(giaLetta.result.current.data).toEqual(servita.result.current.data);
    expect(giaLetta.result.current.data).toMatchObject({ attivi: true, customerId: "cliente" });
  });
  it("dopo un salvataggio la riga a schermo può essere vecchia: si richiede al server", async () => {
    const qc = cliente();
    const { result } = renderHook(pagina(true), { wrapper: dentro(qc) });
    await waitFor(() => expect(result.current.data?.attivi).toBe(true));
    expect(lettureDi("orders")).toHaveLength(0);
    db.righe.orders = { ...riga, riferimenti_pa_attivi: false };
    await act(async () => { await qc.invalidateQueries({ queryKey: ["order-riferimenti-pa", "o1"] }); });
    await waitFor(() => expect(result.current.data?.attivi).toBe(false));
    expect(lettureDi("orders")).toHaveLength(1);
  });
  it("una commessa da rileggere non vale come risposta", async () => {
    const qc = cliente();
    qc.setQueryData(chiave, riga);
    await qc.invalidateQueries({ queryKey: chiave });
    db.righe.orders = { ...riga, riferimenti_pa_attivi: false };
    const { result } = renderHook(() => useRiferimentiPaCommessa("o1", true), { wrapper: dentro(qc) });
    await waitFor(() => expect(result.current.data?.attivi).toBe(false));
    expect(lettureDi("orders")).toHaveLength(1);
  });
});

describe("Google Calendar, chiesto quando si apre l'appuntamento", () => {
  it.each([[true, 1], [false, 0]])("chi salva prima della risposta la aspetta (collegata: %s)", async (collegata, invii) => {
    let rispondi: (r: Risposta) => void = () => undefined;
    db.google = new Promise((ok) => { rispondi = ok; });
    const { result } = renderHook(() => useGoogleCalendarSync(), { wrapper: dentro() });
    expect(result.current.collegamentoInLettura).toBe(true);
    const invio = result.current.pushEvent("a1");
    expect(db.invio).not.toHaveBeenCalled();
    await act(async () => { rispondi({ data: collegata, error: null }); await invio; });
    expect(db.invio).toHaveBeenCalledTimes(invii);
    if (collegata) expect(db.invio).toHaveBeenCalledWith("google-calendar-sync", { body: { action: "push-event", companyId: "c1", appointmentId: "a1" } });
    expect(db.letture.filter((l) => l === "rpc company_has_google_calendar_connection")).toHaveLength(1);
  });
  it("la finestra dell'appuntamento non c'è finché non ci si arriva", async () => {
    render(<LinkedAppointments orderId="o1" />, { wrapper: dentro() });
    await screen.findByText("Nessun appuntamento aperto.");
    expect(db.appuntamento).not.toHaveBeenCalled();
    const nuovo = screen.getByRole("button", { name: "Nuovo appuntamento" });
    fireEvent.pointerEnter(nuovo);
    expect(db.appuntamento).toHaveBeenLastCalledWith(false);
    fireEvent.click(nuovo);
    expect(screen.getByText("Editor appuntamento")).toBeInTheDocument();
  });
});

describe("le azioni rapide avvisano prima del clic", () => {
  const base = { orderId: "o1", orderCode: "ORD-1", companyId: "c1", customer: null as null, getPdfBlob: async (): Promise<null> => null,
    onOpenFiles: vi.fn(), onOpenNotes: vi.fn(), onCreateInvoice: vi.fn() };
  const avvisi = () => ({ files: vi.fn(), notes: vi.fn(), invoice: vi.fn() });
  it("sul computer, passando sul pulsante", () => {
    const anticipa = avvisi();
    render(<OrderQuickActions {...base} anticipa={anticipa} />, { wrapper: dentro() });
    fireEvent.pointerEnter(screen.getByRole("button", { name: "Crea fattura" }));
    expect(anticipa.invoice).toHaveBeenCalled();
    expect(base.onCreateInvoice).not.toHaveBeenCalled();
  });
  it("con la fatturazione spenta non prepara niente", () => {
    const anticipa = avvisi();
    render(<OrderQuickActions {...base} anticipa={anticipa} invoiceDisabled invoiceHint="Fatturazione non attiva" />, { wrapper: dentro() });
    fireEvent.pointerEnter(screen.getByRole("button", { name: "Crea fattura" }));
    expect(anticipa.invoice).not.toHaveBeenCalled();
  });
  it("nel menu, quando la voce è sotto il puntatore o la tastiera", async () => {
    db.mobile = true;
    const anticipa = avvisi();
    render(<OrderQuickActions {...base} anticipa={anticipa} />, { wrapper: dentro() });
    fireEvent.keyDown(screen.getByRole("button", { name: "Altre azioni" }), { key: "Enter" });
    const note = await screen.findByRole("menuitem", { name: "Note interne" });
    act(() => note.focus());
    expect(anticipa.notes).toHaveBeenCalled();
    expect(base.onOpenNotes).not.toHaveBeenCalled();
  });
});

describe("«Documenti» mentre gli allegati degli articoli arrivano", () => {
  const base = { open: true, onOpenChange: vi.fn(), fatture: [] as never[], documenti: [] as never[], items: [] as never[], onDownloadFattura: vi.fn(), onDownloadOrderPdf: vi.fn() };
  it("dice che sta caricando, non che non ce ne sono", () => {
    const { rerender } = render(<OrderFilesDialog {...base} inLettura />, { wrapper: dentro() });
    expect(screen.getByRole("status")).toHaveTextContent("Caricamento…");
    expect(screen.queryByText("Nessun altro allegato o documento fiscale")).toBeNull();
    rerender(<OrderFilesDialog {...base} />);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByText("Nessun altro allegato o documento fiscale")).toBeInTheDocument();
  });
});

describe("la pagina della commessa", () => {
  const pagina = readFileSync("src/pages/azienda/OrderDetail.tsx", "utf8");
  it("monta le finestre che leggono da sé solo quando servono", () => {
    expect(pagina).toMatch(/\{finestraNote\.montata && <OrderNotesDialog\b/);
    expect(pagina).toMatch(/\{finestraFattura\.montata && <CreaFatturaDialog\b/);
    expect(pagina).toMatch(/\{campiAggiuntivi\.montata && <EntityCustomFieldsSection\b/);
  });
  it("chiede contatori, allegati degli articoli e invii delle fatture solo per le schede che li mostrano", () => {
    expect(pagina).toContain('useConteggiCommessa(id, companyId, !!order && (schedaServe("cantiere") || schedaServe("articoli")))');
    expect(pagina).toContain('schedaServe("articoli") || filesOpen || inArrivo.has("documenti")');
    expect(pagina).toContain('permissions.canViewBilling && schedaServe("finanza")');
  });
  it("a misura gli incassi vengono dai crediti: finché non arrivano non si mostra zero", () => {
    expect(pagina).toContain("const installmentsPending = rateInLettura || importiFinanziari.isLoading;");
    expect(pagina).toMatch(/queryKey:\['commessa-importi-finanziari',companyId,id\],enabled:[^\n]*order\.valorizzazione==='a_misura'/);
  });
  it("«Crea fattura» aspetta IBAN, regime e condizioni dell'azienda, che ora si leggono con la finestra", () => {
    const fattura = readFileSync("src/components/orders/CreaFatturaDialog.tsx", "utf8");
    expect(fattura).toContain("const datiAziendaInArrivo = !!aziendaInLettura || !!condizioniAzienda.caricamento;");
    expect(fattura).toMatch(/disabled=\{[^}\n]*datiAziendaInArrivo/);
    expect(fattura).toMatch(/if \(datiAziendaInArrivo \|\|/);
  });
});
