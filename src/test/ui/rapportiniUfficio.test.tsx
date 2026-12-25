import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RapportiniUfficio } from "@/components/orders/RapportiniUfficio";
import { setupRadixMenus } from "@/test/helpers/radixMenus";
setupRadixMenus();

/** Le tendine del rapportino sono il menu della piattaforma: si aprono e si sceglie una voce. */
async function scegli(tendina: string, voce: string | RegExp) {
  fireEvent.keyDown(screen.getByRole("combobox", { name: tendina }), { key: "ArrowDown" });
  fireEvent.click(await screen.findByRole("option", { name: voce }));
}

// La griglia delle sottofasi legge anche campo_quantita_sottofasi al montaggio: una chiamata in più
// rispetto a ufficio_crea_rapportini, che le prove sotto distinguono per nome.
const stato = vi.hoisted(() => ({ rpc: vi.fn(async (fn: string) => (fn === "campo_quantita_sottofasi" ? { data: [], error: null } : { data: 2, error: null })) }));
const chiamataCrea = () => stato.rpc.mock.calls.find(([fn]) => fn === "ufficio_crea_rapportini") as unknown as [string, Record<string, unknown>] | undefined;
// Ditte e articoli della commessa: una ditta collegata a un subappaltatore, un articolo.
const db = vi.hoisted(() => {
  const righe = (t: string) => t === "article_families" ? [{ id: "fam", nome: "Malta rapida", codice: "M45", unit_of_measure: "kg" }]
    : t === "order_external_teams"
    ? [{ team: { name: "Edil Savoca", subappaltatore_id: "sub9" } }]
    : [{ id: "i1", name: "Cemento", unita_misura: "q" }];
  const from = (t: string) => {
    const risposta = () => Promise.resolve({ data: righe(t), error: null });
    const q: Record<string, unknown> = {};
    Object.assign(q, { select: () => q, eq: () => q, order: () => q, is: () => q, range: risposta, limit: risposta, then: (ok: (v: unknown) => void) => risposta().then(ok) });
    return q;
  };
  return { from };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: stato.rpc, from: db.from, storage: { from: () => ({}) } } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "c1" } }) }));
vi.mock("@/hooks/useMezzi", () => ({
  useMezzi: () => ({ data: [{ id: "m1", nome: "Betoniera", targa: null }, { id: "m2", nome: "Furgone", targa: "AB123CD" }] }),
  useMezziDellaCommessa: () => ({ data: [{ mezzo_id: "m1" }] }),
}));
vi.mock("@/hooks/useOrderWorkPhases", () => ({ useOrderWorkPhases: () => ({
  phases: [{ id: "f1", name: "Impianti", percentuale: 0, assignments: [{ employee_id: "e1" }] }],
  unassigned: [] as Array<{ employee_id: string }>,
  employees: [{ id: "e1", label: "Mario Rossi" }, { id: "e2", label: "Luca Bianchi" }],
}) }));
vi.mock("@/hooks/useSottofasi", () => ({ useSottofasi: () => ({ perFase: new Map([["f1", [{ id: "s1", name: "Tracce", peso: 1, fatta: false }, { id: "s2", name: "Cavi", peso: 1, fatta: false }]]]) }) }));
vi.mock("@/hooks/useAccessiCommessa", () => ({
  useAccessiCommessa: () => ({ data: [{ user_id: "u9", role_type: "employee", is_capocantiere: true, profile: { first_name: "Marco", last_name: "Operaio" } }] }),
  nomeAccesso: (a: { profile: { first_name: string; last_name: string } }) => `${a.profile.first_name} ${a.profile.last_name}`,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const modulo = vi.hoisted(() => ({ schema: undefined as unknown }));
vi.mock("@/hooks/useModuliCantiere", async () => {
  const { SCHEMA_COME_OGGI } = await import("../../../supabase/functions/_shared/moduliCantiere");
  return { useModuloRapportino: () => ({ schema: modulo.schema ?? SCHEMA_COME_OGGI, isLoading: false, isError: false }) };
});
afterEach(() => { cleanup(); modulo.schema = undefined; });

describe("Rapportini dall'ufficio", () => {
  it("due giorni con fasi e sottofasi, a nome del capocantiere: una sola chiamata", async () => {
    render(<QueryClientProvider client={new QueryClient()}><RapportiniUfficio orderId="o1" /></QueryClientProvider>);
    fireEvent.click(screen.getByRole("button", { name: "Scrivi rapportini" }));
    fireEvent.change(screen.getByLabelText("Giorno del rapportino 1"), { target: { value: "2026-10-27" } });
    await scegli("A nome di, rapportino 1", /Marco Operaio/);
    fireEvent.change(screen.getByLabelText("Cosa si è fatto, rapportino 1"), { target: { value: "Tracce al piano terra" } });
    fireEvent.click(await screen.findByRole("button", { name: "Impianti" }));
    fireEvent.click(screen.getByRole("button", { name: "Tracce: finita" }));
    fireEvent.change(screen.getByLabelText("Cavi: percentuale raggiunta oggi"), { target: { value: "30" } });
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi un altro giorno" }));
    expect(screen.getByLabelText("Giorno del rapportino 2")).toHaveValue("2026-10-28");
    // Senza descrizione non parte e lo dice.
    fireEvent.click(screen.getByRole("button", { name: "Salva 2 rapportini" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Scrivi cosa si è fatto (giorno 2).");
    expect(chiamataCrea()).toBeUndefined();
    fireEvent.change(screen.getByLabelText("Cosa si è fatto, rapportino 2"), { target: { value: "Cavi" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva 2 rapportini" }));
    await waitFor(() => expect(chiamataCrea()).toBeDefined());
    const [, args] = chiamataCrea() as unknown as [string, { p_order_id: string; p_rapportini: Array<Record<string, unknown>> }];
    expect(args.p_rapportini).toHaveLength(2);
    expect(args.p_rapportini[0]).toMatchObject({ data_lavoro: "2026-10-27", autore: "u9", descrizione: "Tracce al piano terra",
      fasi_lavorate: [{ phase_id: "f1", percentuale: 65, sottofasi_fatte: ["s1"], sottofasi_lavorate: ["s2"] }] });
    expect(args.p_rapportini[1]).toMatchObject({ data_lavoro: "2026-10-28", autore: "u9", descrizione: "Cavi" });
  });

  it("aggiunge dal listino senza inventare ordini o movimenti di magazzino", async () => {
    stato.rpc.mockClear();
    render(<QueryClientProvider client={new QueryClient()}><RapportiniUfficio orderId="o1" /></QueryClientProvider>);
    fireEvent.click(screen.getByRole("button", { name: "Scrivi rapportini" }));
    fireEvent.change(screen.getByLabelText("Cosa si è fatto, rapportino 1"), { target: { value: "Ripristino" } });
    await waitFor(() => expect(document.querySelector('option[value="Malta rapida · M45"]')).not.toBeNull());
    fireEvent.change(screen.getByLabelText("Listino o nuovo materiale"), { target: { value: "M45" } });
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi alla giornata" }));
    fireEvent.change(screen.getByLabelText("Malta rapida: quantità"), { target: { value: "2,5" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva il rapportino" }));
    await waitFor(() => expect(chiamataCrea()).toBeDefined());
    const [, args] = chiamataCrea() as unknown as [string, { p_rapportini: Array<Record<string, unknown>> }];
    expect(args.p_rapportini[0].materiali_usati).toEqual([{ nome: "Malta rapida", quantita: 2.5, unita: "kg", article_family_id: "fam" }]);
  });

  it("come in cantiere: chi ha lavorato con le ore, mezzi usati, materiali, meteo", async () => {
    stato.rpc.mockClear();
    render(<QueryClientProvider client={new QueryClient()}><RapportiniUfficio orderId="o1" /></QueryClientProvider>);
    fireEvent.click(screen.getByRole("button", { name: "Scrivi rapportini" }));
    fireEvent.change(screen.getByLabelText("Cosa si è fatto, rapportino 1"), { target: { value: "Getto solaio" } });
    await scegli("Meteo, rapportino 1", "Pioggia");
    // Chi è sulla commessa entra con 8 ore, poi si correggono.
    fireEvent.click(screen.getByRole("button", { name: /Chi lavora sulle fasi scelte|Tutti quelli della commessa/ }));
    fireEvent.change(screen.getByLabelText("Mario Rossi: ore"), { target: { value: "6,5" } });
    await scegli("Aggiungi persona", "Edil Savoca");
    await scegli("Aggiungi mezzo", "Betoniera");
    fireEvent.change(screen.getByLabelText("Betoniera: ore (facolt.)"), { target: { value: "4" } });
    await scegli("Aggiungi materiale", "Cemento");
    fireEvent.change(screen.getByLabelText("Cemento: quantità"), { target: { value: "3" } });
    expect(screen.getByText("14,5 ore")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Salva il rapportino" }));
    await waitFor(() => expect(chiamataCrea()).toBeDefined());
    const [, args] = chiamataCrea() as unknown as [string, { p_rapportini: Array<Record<string, unknown>> }];
    expect(args.p_rapportini[0]).toMatchObject({
      meteo: "pioggia",
      presenze: [{ employee_id: "e1", nome: "Mario Rossi", ore: 6.5 }, { subappaltatore_id: "sub9", nome: "Edil Savoca", ore: 8 }],
      mezzi_usati: [{ mezzo_id: "m1", nome: "Betoniera", ore: 4 }],
      materiali_usati: [{ nome: "Cemento", quantita: 3, unita: "q", order_item_id: "i1" }],
    });
  });

  it("più giorni insieme: lo stesso lavoro su ogni giorno feriale del periodo", async () => {
    stato.rpc.mockClear();
    render(<QueryClientProvider client={new QueryClient()}><RapportiniUfficio orderId="o1" /></QueryClientProvider>);
    fireEvent.click(screen.getByRole("button", { name: "Scrivi rapportini" }));
    fireEvent.change(screen.getByLabelText("Cosa si è fatto, rapportino 1"), { target: { value: "Posa cartongesso" } });
    fireEvent.click(screen.getByRole("button", { name: /Tutti quelli della commessa/ }));
    fireEvent.click(screen.getByRole("button", { name: "Più giorni insieme" }));
    fireEvent.change(screen.getByLabelText("Periodo dal"), { target: { value: "2026-10-19" } });
    fireEvent.change(screen.getByLabelText("Periodo al"), { target: { value: "2026-10-25" } });
    // 19-23 ottobre, lunedì-venerdì: cinque giorni nuovi, sabato e domenica no.
    fireEvent.click(screen.getByRole("button", { name: "Crea 5 giorni" }));
    expect(screen.getByLabelText("Giorno del rapportino 6")).toHaveValue("2026-10-23");
    expect(screen.getByLabelText("Cosa si è fatto, rapportino 6")).toHaveValue("Posa cartongesso");
    expect(screen.getByLabelText("Mario Rossi: ore", { selector: "section[aria-label='Rapportino 6'] input" })).toHaveValue("8");
  });

  it("le parti spente non si chiedono e i campi propri si salvano", async () => {
    stato.rpc.mockClear();
    modulo.schema = {
      formato: 1, blocchi: { fasi: false, materiali: false, mezzi: false, foto: false, straordinario: true, avanzamento: true },
      campi: [{ chiave: "pezzi", etichetta: "Pezzi posati", tipo: "number", obbligatorio: true, chi: "capo", ditte: "tutti", quando: "sempre", livello: "rapportino", stampa: "interno" }],
    };
    render(<QueryClientProvider client={new QueryClient()}><RapportiniUfficio orderId="o1" /></QueryClientProvider>);
    fireEvent.click(screen.getByRole("button", { name: "Scrivi rapportini" }));
    for (const t of ["Fasi lavorate", "Mezzi e attrezzature", "Attrezzature", "Materiali usati", "Foto"]) expect(screen.queryByText(t)).toBeNull();
    fireEvent.change(screen.getByLabelText("Cosa si è fatto, rapportino 1"), { target: { value: "Posa" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva il rapportino" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Compila Pezzi posati.");
    fireEvent.change(screen.getByLabelText("Pezzi posati"), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva il rapportino" }));
    await waitFor(() => expect(chiamataCrea()).toBeDefined());
    const [, args] = chiamataCrea() as unknown as [string, { p_rapportini: Array<Record<string, unknown>> }];
    expect(args.p_rapportini[0].campi_extra).toEqual([{ chiave: "pezzi", etichetta: "Pezzi posati", tipo: "number", valore: 4, stampa: "interno" }]);
  });

  it("un campo per fase si compila per ogni fase scelta, senza fasi sul rapportino", async () => {
    stato.rpc.mockClear();
    modulo.schema = { formato: 1, blocchi: { fasi: true, materiali: true, mezzi: true, foto: true, straordinario: true, avanzamento: true },
      campi: [{ chiave: "pz", etichetta: "Pezzi", tipo: "number", obbligatorio: false, chi: "tutti", ditte: "tutti", quando: "sempre", livello: "fase", stampa: "interno" }] };
    render(<QueryClientProvider client={new QueryClient()}><RapportiniUfficio orderId="o1" /></QueryClientProvider>);
    fireEvent.click(screen.getByRole("button", { name: "Scrivi rapportini" }));
    fireEvent.change(screen.getByLabelText("Cosa si è fatto, rapportino 1"), { target: { value: "Posa" } });
    fireEvent.change(screen.getByLabelText("Pezzi"), { target: { value: "1" } });
    fireEvent.click(await screen.findByRole("button", { name: "Impianti" }));
    expect(screen.getAllByText("Impianti").length).toBeGreaterThan(1);
    fireEvent.change(screen.getByLabelText("Pezzi"), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva il rapportino" }));
    await waitFor(() => expect(chiamataCrea()).toBeDefined());
    const [, args] = chiamataCrea() as unknown as [string, { p_rapportini: Array<{ campi_extra: Array<Record<string, unknown>> }> }];
    expect(args.p_rapportini[0].campi_extra).toEqual([expect.objectContaining({ chiave: "pz", valore: 5, phase_id: "f1", fase_nome: "Impianti" })]);
  });
});

describe("La tabella delle lavorazioni (25/12/2026)", () => {
  const apri = async () => {
    stato.rpc.mockClear();
    render(<QueryClientProvider client={new QueryClient()}><RapportiniUfficio orderId="o1" /></QueryClientProvider>);
    fireEvent.click(screen.getByRole("button", { name: "Scrivi rapportini" }));
    return screen.findByRole("button", { name: "Impianti" });
  };

  it("scrivendo su una lavorazione la sua fase risulta lavorata da sé, e svuotandola si rispegne", async () => {
    const fase = await apri();
    expect(fase).toHaveAttribute("aria-pressed", "false");
    fireEvent.change(screen.getByLabelText("Cavi: percentuale raggiunta oggi"), { target: { value: "30" } });
    expect(fase).toHaveAttribute("aria-pressed", "true");
    fireEvent.change(screen.getByLabelText("Cavi: percentuale raggiunta oggi"), { target: { value: "" } });
    expect(fase).toHaveAttribute("aria-pressed", "false");
  });

  it("la fase accesa a mano resta accesa, e spegnendola si toglie quello che si era scritto", async () => {
    const fase = await apri();
    fireEvent.click(fase);
    fireEvent.change(screen.getByLabelText("Cavi: percentuale raggiunta oggi"), { target: { value: "30" } });
    fireEvent.change(screen.getByLabelText("Cavi: percentuale raggiunta oggi"), { target: { value: "" } });
    expect(fase).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Tracce: finita" }));
    fireEvent.click(fase);
    expect(fase).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "Tracce: finita" })).toHaveAttribute("aria-pressed", "false");
  });

  it("si cerca per nome e la riga compilata resta anche se si svuota", async () => {
    await apri();
    fireEvent.change(screen.getByLabelText("Cerca una lavorazione"), { target: { value: "cav" } });
    expect(screen.queryByText("Tracce")).toBeNull();
    fireEvent.change(screen.getByLabelText("Cavi: percentuale raggiunta oggi"), { target: { value: "30" } });
    fireEvent.click(screen.getByRole("button", { name: /^Compilate/ }));
    expect(screen.queryByText("Tracce")).toBeNull();
    fireEvent.change(screen.getByLabelText("Cavi: percentuale raggiunta oggi"), { target: { value: "" } });
    expect(screen.getByLabelText("Cavi: percentuale raggiunta oggi")).toBeInTheDocument();
  });

  it("le ore si correggono con − e +, a mezz'ora", async () => {
    await apri();
    fireEvent.click(screen.getByRole("button", { name: /Tutti quelli della commessa/ }));
    fireEvent.click(screen.getByRole("button", { name: "Mario Rossi: più ore" }));
    expect(screen.getByLabelText("Mario Rossi: ore")).toHaveValue("8,5");
  });
});
