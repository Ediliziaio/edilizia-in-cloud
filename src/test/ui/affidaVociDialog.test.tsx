/**
 * «Assegna lavorazioni»: si spuntano voci o una fase intera, ogni riga ha ditta, quantità e prezzo, e si
 * confermano tutte insieme con affida_righe. Una quota già assegnata si cambia o si toglie; una a contratto
 * non si tocca; le voci piene non si scelgono; un rifiuto o una risposta persa non fanno perdere le righe.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAffidamentiCommessa } from "@/hooks/useAffidamentiCommessa";
import { AuthContext } from "@/contexts/AuthContext";
import { AffidaVociDialog } from "@/components/orders/AffidaVociDialog";

const finto = vi.hoisted(() => {
  const affidamenti: Array<Record<string, unknown>> = [
    { id: "q1", voce_id: "v2", subappaltatore_id: "bianchi", quantita: 420, prezzo_unitario: 8, origine_prezzo: "listino_ditta", comprende: "posa", stato: "a_contratto" },
  ];
  const ditte: Array<Record<string, unknown>> = [
    { id: "rossi", ragione_sociale: "Rossi srl", is_active: true },
    { id: "bianchi", ragione_sociale: "Bianchi srl", is_active: true },
  ];
  const catena = (tabella: string) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const c: any = {};
    for (const m of ["select", "eq", "order", "limit"]) c[m] = () => c;
    let from = 0, to = Infinity;
    c.range = (inizio: number, fine: number) => { from = inizio; to = fine; return c; };
    const righe = tabella === "subappalto_affidamenti" ? affidamenti : tabella === "subappaltatori" ? ditte : [];
    c.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve({ data: righe.slice(from, to + 1), error: null as null }).then(ok, ko);
    return c;
  };
  const risposte: Array<() => Promise<{ data: unknown; error: unknown }>> = [];
  const rpc = vi.fn(async (nome: string, dati: Record<string, unknown>): Promise<{ data: unknown; error: unknown }> => {
    if (nome === "affidamento_prezzi_proposti") return { data: dati.p_subappaltatore === "bianchi"
      ? [{ voce_id: "v3", prezzo: 9.5, origine: "listino_ditta" }] : [{ voce_id: "v3", prezzo: 11, origine: "costo_aziendale" }], error: null };
    return risposte.shift()?.() ?? { data: { affidate: (dati.p_righe as unknown[] | undefined)?.length ?? 1, gia_registrata: false }, error: null };
  });
  return { catena, rpc, affidamenti, risposte };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (t: string) => finto.catena(t), rpc: finto.rpc } }));
const avvisi = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast: avvisi }));
// Il menu della commessa (Radix) aperto dentro la finestra in jsdom va in ciclo: qui una tendina semplice,
// con la stessa etichetta e gli stessi valori.
vi.mock("@/components/orders/OfficeSelect", () => ({
  OfficeSelect: ({ label, value, onValueChange, options }: { label: string; value: string; onValueChange: (v: string) => void; options: Array<{ value: string; label: string }> }) => (
    <select aria-label={label} value={value} onChange={(e) => onValueChange(e.target.value)}>
      <option value="">—</option>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}));

afterEach(() => { cleanup(); finto.rpc.mockClear(); finto.risposte.length = 0; localStorage.clear(); });

const voci = [
  { id: "v1", phase_id: "f1", descrizione: "Intonaco civile", unita: "mq", quantita: 420, importo: 11970, costo_materiali: 3 },
  { id: "v2", phase_id: "f1", descrizione: "Rasatura", unita: "mq", quantita: 420, importo: 6030, costo_materiali: 0 },
  { id: "v3", phase_id: "f2", descrizione: "Massetto", unita: "mq", quantita: 100, importo: 2500, costo_materiali: 5, costo_manodopera: 10 },
];
const fasi = [{ id: "f1", name: "Intonaci", position: 1 }, { id: "f2", name: "Sottofondi", position: 2 }];

const utente = { user: { id: "u1" } } as unknown as React.ContextType<typeof AuthContext>;
function apri(altro: Partial<React.ComponentProps<typeof AffidaVociDialog>> = {}) {
  const cambio = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthContext.Provider value={utente}>
        <AffidaVociDialog orderId="o1" companyId="az" voci={voci} fasi={fasi} onChiudi={vi.fn()} onCambio={cambio} {...altro} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return cambio;
}
const spunta = async (nome: string) => fireEvent.click(await screen.findByRole("checkbox", { name: nome }));
const scegliDitta = (pulsante: RegExp, ditta: RegExp) => {
  fireEvent.click(screen.getByRole("button", { name: pulsante }));
  fireEvent.click(screen.getByRole("option", { name: ditta }));
};
const scrivi = (campo: string, valore: string) => fireEvent.change(screen.getByRole("textbox", { name: campo }), { target: { value: valore } });
const conferma = () => fireEvent.click(screen.getByRole("button", { name: "Conferma assegnazione" }));
const pronta = () => waitFor(() => expect(screen.getByRole("button", { name: "Conferma assegnazione" })).toBeEnabled());
const inviate = () => finto.rpc.mock.calls.filter(([n]) => n === "affida_righe").map(([, d]) => d.p_righe);

describe("Assegna lavorazioni", () => {
  it("legge tutte le attività oltre la prima pagina del server", async () => {
    const iniziali = finto.affidamenti.length;
    finto.affidamenti.push(...Array.from({ length: 1005 }, (_, i) => ({ ...finto.affidamenti[0], id: `extra-${i}`, attivita: `Attività ${i}` })));
    try {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const { result } = renderHook(() => useAffidamentiCommessa("o1"), { wrapper: ({ children }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider> });
      await waitFor(() => expect(result.current.data).toHaveLength(1005 + iniziali));
      expect(result.current.data?.at(-1)?.id).toBe("extra-1004");
    } finally { finto.affidamenti.splice(iniziali); }
  });
  it("affida un’altra attività su una voce già completa e mantiene il limite della stessa attività", async () => {
    finto.affidamenti.push({ id: "montaggio", voce_id: "v1", subappaltatore_id: "rossi", attivita: "Montaggio", quantita: 420, prezzo_unitario: 4, origine_prezzo: "manuale", comprende: "posa", stato: "bozza" });
    try {
      apri();
      const attivita = await screen.findByLabelText("Attività da affidare");
      fireEvent.change(attivita, { target: { value: "MONTAGGIO" } });
      expect(screen.getByRole("checkbox", { name: "Scegli Intonaco civile" })).toBeDisabled();
      fireEvent.change(attivita, { target: { value: "Noleggio" } });
      await spunta("Scegli Intonaco civile");
      scegliDitta(/^Ditta: /, /Bianchi/);
      await pronta(); conferma();
      await waitFor(() => expect(inviate()).toEqual([[expect.objectContaining({ voce_id: "v1", subappaltatore_id: "bianchi", attivita: "Noleggio", quantita: 420, prezzo: null, gia_affidata: 0 })]]));
      // Anche se il filtro è Noleggio, la quota di Montaggio visibile resta modificabile.
      fireEvent.click(screen.getByRole("button", { name: "Quota di Rossi srl su Intonaco civile · Montaggio" }));
      fireEvent.change(screen.getByLabelText("Prezzo"), { target: { value: "5,50" } });
      fireEvent.click(screen.getByRole("button", { name: "Salva" }));
      await waitFor(() => expect(finto.rpc).toHaveBeenCalledWith("affidamento_modifica", expect.objectContaining({ p_id: "montaggio", p_prezzo: 5.5 })));
    } finally { finto.affidamenti.pop(); }
  });
  it("assegna le nuove voci alla ditta del contratto e prosegue alla variante dopo la conferma del server", async () => {
    const prosegui = vi.fn();
    apri({ dittaFissa: { id: "rossi", nome: "Rossi srl" }, onAffidate: prosegui });
    await spunta("Scegli Intonaco civile");
    expect(screen.queryByRole("button", { name: /^Ditta/ })).not.toBeInTheDocument();
    await pronta(); conferma();
    await waitFor(() => expect(inviate()).toEqual([[expect.objectContaining({ subappaltatore_id: "rossi", voce_id: "v1" })]]));
    await waitFor(() => expect(prosegui).toHaveBeenCalledOnce());
  });
  it("riepilogo e stato delle voci: la quota a contratto non si cambia, la voce piena non si sceglie", async () => {
    apri();
    expect(await screen.findByText("Intonaco civile")).toBeInTheDocument();
    expect(screen.getByText("2 voci su 3")).toBeInTheDocument();
    const quota = screen.getByRole("button", { name: "Quota di Bianchi srl su Rasatura" });
    expect(quota).toBeDisabled();
    expect(quota.textContent).toMatch(/a contratto/);
    expect(screen.getByRole("checkbox", { name: "Scegli Rasatura" })).toBeDisabled();
  });

  it("tre gesti: ditta, fase intera (solo le voci libere), conferma", async () => {
    const cambio = apri();
    await screen.findByText("Intonaco civile");
    scegliDitta(/^Ditta: /, /Rossi/);
    await spunta("Scegli tutte le voci libere di Intonaci");
    await pronta(); conferma();
    await waitFor(() => expect(inviate()).toEqual([[{ voce_id: "v1", subappaltatore_id: "rossi", quantita: 420, prezzo: null, comprende: "posa", attivita: "", gia_affidata: 0, gia_ditta: 0 }]]));
    await waitFor(() => expect(cambio).toHaveBeenCalled());
  });

  it("caso B: la stessa voce divisa tra due ditte in un solo invio, coi prezzi e lo scostamento", async () => {
    apri();
    await spunta("Scegli Massetto");
    scegliDitta(/^Ditta, Massetto/, /Rossi/);
    scrivi("Quantità, Massetto", "60"); scrivi("Prezzo, Massetto", "8");
    fireEvent.click(screen.getByRole("button", { name: /^Dividi con un’altra ditta/ }));
    expect(screen.getByRole("textbox", { name: "Quantità, Massetto, riga 2" })).toHaveValue("40");
    scegliDitta(/^Ditta, Massetto, riga 2/, /Bianchi/);
    // Il listino della ditta riempie il prezzo da solo; 60 × 8 + 40 × 9,50 = 860 contro 100 × 10 = 1.000.
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Prezzo, Massetto, riga 2" })).toHaveValue("9,50"));
    expect(screen.getByLabelText("Riepilogo dell’assegnazione").textContent).toMatch(/860,00.*-140,00.*-14%/);
    await pronta(); conferma();
    await waitFor(() => expect(inviate()).toHaveLength(1));
    expect(inviate()[0]).toEqual([
      expect.objectContaining({ subappaltatore_id: "rossi", quantita: 60, prezzo: 8 }),
      expect.objectContaining({ subappaltatore_id: "bianchi", quantita: 40, prezzo: 9.5 }),
    ]);
  });

  it("il nostro costo si propone ma non si spaccia per il prezzo della ditta", async () => {
    apri();
    await spunta("Scegli Massetto");
    scegliDitta(/^Ditta, Massetto/, /Rossi/);
    const usa = await screen.findByRole("button", { name: /Usa il nostro costo previsto/ });
    expect(screen.getByRole("textbox", { name: "Prezzo, Massetto" })).toHaveValue("");
    expect(screen.getByLabelText("Riepilogo dell’assegnazione")).toHaveTextContent("1 senza prezzo");
    fireEvent.click(usa);
    expect(screen.getByRole("textbox", { name: "Prezzo, Massetto" })).toHaveValue("11,00");
  });

  it("oltre il residuo la riga lo dice e non parte niente", async () => {
    apri();
    await spunta("Scegli Massetto");
    scegliDitta(/^Ditta, Massetto/, /Rossi/);
    scrivi("Quantità, Massetto", "101");
    expect(screen.getByRole("alert")).toHaveTextContent("ne restano 100 mq");
    await pronta(); conferma();
    expect(inviate()).toHaveLength(0);
  });

  it("il rifiuto del database sta sulla riga e i dati restano", async () => {
    apri();
    await spunta("Scegli Massetto");
    scegliDitta(/^Ditta, Massetto/, /Rossi/);
    scrivi("Quantità, Massetto", "77");
    finto.risposte.push(async () => ({ data: null, error: { code: "40001", message: "Restano 30 mq.", details: JSON.stringify({ voce_id: "v3", residuo: 30 }) } }));
    await pronta(); conferma();
    expect(await screen.findByText("Restano 30 mq.")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Quantità, Massetto" })).toHaveValue("77");
  });

  it("risposta persa: si rimanda lo stesso invio, identico", async () => {
    apri();
    await spunta("Scegli Massetto");
    scegliDitta(/^Ditta, Massetto/, /Rossi/);
    finto.risposte.push(async () => { throw new TypeError("Failed to fetch"); });
    await pronta(); conferma();
    fireEvent.click(await screen.findByRole("button", { name: "Riprova l’invio" }));
    await waitFor(() => expect(inviate()).toHaveLength(2));
    expect(inviate()[1]).toEqual(inviate()[0]);
  });

  it("la bozza si salva senza chiamare il database e si riprende", async () => {
    const chiudi = vi.fn();
    apri({ onChiudi: chiudi });
    await spunta("Scegli Massetto");
    scrivi("Quantità, Massetto", "12,5");
    fireEvent.click(screen.getAllByRole("button", { name: /^(Close|Chiudi)$/ }).at(-1)!);
    expect(chiudi).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Salva bozza" }));
    expect(chiudi).toHaveBeenCalledOnce();
    expect(inviate()).toHaveLength(0);
    cleanup(); apri();
    expect(await screen.findByText(/Bozza ripresa/)).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Quantità, Massetto" })).toHaveValue("12,5");
  });

  it("con una voce sola basta scegliere la ditta", async () => {
    apri({ voci: [voci[2]] });
    await screen.findByRole("checkbox", { name: "Scegli Massetto" });
    expect(screen.queryByRole("textbox", { name: "Cerca voce o fase" })).toBeNull();
    scegliDitta(/^Ditta/, /Bianchi/);
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Quantità, Massetto" })).toHaveValue("100"));
    await pronta(); conferma();
    await waitFor(() => expect(inviate()).toHaveLength(1));
    expect(inviate()[0]).toMatchObject([{ voce_id: "v3", subappaltatore_id: "bianchi", quantita: 100, prezzo: 9.5 }]);
  });

  it("aprendo una voce sola la bozza delle altre voci resta", async () => {
    const salva = async () => { await pronta(); fireEvent.click(screen.getByRole("button", { name: "Salva bozza" })); cleanup(); };
    const posa = { ...voci[2], id: "v4", descrizione: "Posa" }, tutte = [...voci, posa];
    apri({ voci: tutte }); await spunta("Scegli Massetto"); scrivi("Quantità, Massetto", "12,5"); await salva();
    apri({ voci: [posa] }); await spunta("Scegli Posa"); scrivi("Quantità, Posa", "7"); await salva();
    apri({ voci: tutte });
    expect(await screen.findByRole("textbox", { name: "Quantità, Massetto" })).toHaveValue("12,5");
    expect(screen.getByRole("textbox", { name: "Quantità, Posa" })).toHaveValue("7");
    cleanup();
    // Scartando da una voce si scarta la sua riga, non quelle delle altre.
    apri({ voci: [posa] }); fireEvent.click(await screen.findByRole("button", { name: "Scarta bozza" })); cleanup();
    apri({ voci: tutte });
    expect(await screen.findByRole("textbox", { name: "Quantità, Massetto" })).toHaveValue("12,5");
    expect(screen.queryByRole("textbox", { name: "Quantità, Posa" })).toBeNull();
  });

  it("«Richiedi offerte» passa le voci scelte e non assegna", async () => {
    const richiedi = vi.fn();
    apri({ onRichiediOfferte: richiedi });
    await spunta("Scegli Massetto");
    fireEvent.click(screen.getByRole("button", { name: "Richiedi offerte" }));
    expect(richiedi).toHaveBeenCalledWith(["v3"]);
    expect(inviate()).toHaveLength(0);
  });

  it("solo senza ditta nasconde le voci già piene", async () => {
    apri();
    await screen.findByText("Rasatura");
    fireEvent.click(screen.getByRole("switch", { name: "Solo le voci senza ditta" }));
    expect(screen.queryByText("Rasatura")).not.toBeInTheDocument();
    const intonaci = screen.getByRole("region", { name: "Intonaci" });
    expect(within(intonaci).getByText("Intonaco civile")).toBeInTheDocument();
  });

  it("il prezzo di una quota va al centesimo: 12,345 non si salva (11/11/2026)", async () => {
    finto.affidamenti.push({ id: "q9", voce_id: "v3", subappaltatore_id: "rossi", quantita: 100, prezzo_unitario: null, origine_prezzo: "manuale", comprende: "posa", stato: "bozza" });
    try {
      apri();
      fireEvent.click(await screen.findByRole("button", { name: "Quota di Rossi srl su Massetto" }));
      fireEvent.change(screen.getByLabelText("Prezzo"), { target: { value: "12,345" } });
      fireEvent.click(screen.getByRole("button", { name: "Salva" }));
      await waitFor(() => expect(avvisi.error).toHaveBeenCalledWith(expect.stringMatching(/al centesimo/)));
      expect(finto.rpc).not.toHaveBeenCalledWith("affidamento_modifica", expect.anything());
      fireEvent.change(screen.getByLabelText("Prezzo"), { target: { value: "12,35" } });
      fireEvent.click(screen.getByRole("button", { name: "Salva" }));
      await waitFor(() => expect(finto.rpc).toHaveBeenCalledWith("affidamento_modifica", expect.objectContaining({ p_id: "q9", p_prezzo: 12.35 })));
    } finally {
      finto.affidamenti.pop();
    }
  });
});
