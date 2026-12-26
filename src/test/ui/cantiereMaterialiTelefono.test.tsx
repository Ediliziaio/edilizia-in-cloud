/** Cantiere e Materiali da telefono: aperta solo la fase di oggi, il resto a un tocco. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DistintaLavorazioni } from "@/components/orders/DistintaLavorazioni";
import { faseDiOggi } from "@/lib/orders/distintaLavorazioni";
import type { Sottofase } from "@/lib/orders/sottofasi";
import { setupRadixMenus } from "@/test/helpers/radixMenus";
setupRadixMenus();

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda-1" }, user: { id: "utente-1" } }) }));
vi.mock("@tanstack/react-query", () => ({ useQuery: () => ({ data: [] as unknown[], isLoading: false, isError: false }) }));

const fasi = [
  { id: "f0", name: "Demolizioni", percentuale: 100, status: "completata" },
  { id: "f1", name: "Murature", percentuale: 64, status: "in_corso" },
  { id: "f2", name: "Impianti", percentuale: 10, status: "in_corso" },
];
const sotto = (id: string, phase_id: string, name: string): Sottofase => ({ id, phase_id, name, position: 0, peso: 1, fatta: false, fatta_il: null, data_fine: null });
const sottofasiDi = new Map([["f0", [sotto("s0", "f0", "Rimozione pavimenti")]], ["f1", [sotto("s1", "f1", "Controparete")]], ["f2", [sotto("s2", "f2", "Tubazione")]]]);
const azioni = {
  onAssegna: vi.fn(), onSegna: vi.fn(), onAvanza: vi.fn(), onSegnaTutte: vi.fn(), onPianifica: vi.fn(), onPianificaTutte: vi.fn(), onDateFase: vi.fn(),
  onDalleVoci: vi.fn(), onAggiungi: vi.fn(), onRinomina: vi.fn(), onRiordina: vi.fn(), onElimina: vi.fn(), onApriScheda: vi.fn(),
} as unknown as React.ComponentProps<typeof DistintaLavorazioni>;
const mostra = (extra: Partial<React.ComponentProps<typeof DistintaLavorazioni>> = {}) => render(
  <DistintaLavorazioni {...azioni} fasi={fasi} sottofasiDi={sottofasiDi} voci={[]} economiaDi={new Map([["f1", { venduto: 900, costoPrevisto: 400, costoConsuntivo: 77 }]])}
    chiDi={new Map()} squadre={[]} persone={[]} ditte={[]} puoSquadre assegnaInCorso={false} vedeVenduto vedeCosti vedeMargini puoModificare oggi="2026-11-04" {...extra} />);

const larga = window.innerWidth;
afterEach(() => { cleanup(); vi.clearAllMocks(); window.innerWidth = larga; });

describe("Lavorazioni da telefono", () => {
  beforeEach(() => { window.innerWidth = 390; });

  it("si apre solo la fase di oggi e il nome apre e chiude le altre", () => {
    mostra();
    expect(screen.getByText("Controparete")).toBeInTheDocument();
    expect(screen.queryByText("Tubazione")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Apri le voci di Impianti" }));
    expect(screen.getByText("Tubazione")).toBeInTheDocument();
  });

  it("le fasi finite stanno sotto una riga chiusa, e cercando si trovano lo stesso", () => {
    mostra();
    expect(screen.queryByText("Demolizioni")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "1 fase completata" }));
    expect(screen.getByText("Demolizioni")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "1 fase completata" }));
    fireEvent.change(screen.getByLabelText("Cerca nella distinta"), { target: { value: "rimozione" } });
    expect(screen.getByText("Rimozione pavimenti")).toBeInTheDocument();
  });

  it("le caselle compaiono solo con «Seleziona» e spariscono con «Fine»", async () => {
    mostra();
    expect(screen.queryAllByRole("checkbox", { name: /^Seleziona/ })).toHaveLength(0);
    fireEvent.pointerDown(screen.getByRole("button", { name: "Altri strumenti" }), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Seleziona" }));
    expect(screen.getAllByRole("checkbox", { name: /^Seleziona/ }).length).toBeGreaterThan(1);
    fireEvent.click(screen.getByRole("button", { name: "Fine" }));
    expect(screen.queryAllByRole("checkbox", { name: /^Seleziona/ })).toHaveLength(0);
  });

  it("chi non vede gli importi non trova nemmeno la striscia", () => {
    mostra({ vedeVenduto: false, vedeCosti: false, vedeMargini: false });
    expect(screen.queryByText("Imponibile")).not.toBeInTheDocument();
    expect(screen.queryByText("Consuntivo")).not.toBeInTheDocument();
  });

  it("la scheda della fase si apre dal fondo delle sue voci", () => {
    mostra();
    fireEvent.click(screen.getByRole("button", { name: "Apri la scheda" }));
    expect(azioni.onApriScheda).toHaveBeenCalledWith("f1");
  });
});

describe("Lavorazioni da computer", () => {
  it("a 768 px restano le caselle, tutte le fasi in corso aperte e le finite al loro posto", () => {
    window.innerWidth = 768;
    mostra();
    expect(screen.getAllByRole("checkbox", { name: /^Seleziona/ }).length).toBeGreaterThan(3);
    expect(screen.getByText("Controparete")).toBeInTheDocument();
    expect(screen.getByText("Tubazione")).toBeInTheDocument();
    expect(screen.getByText("Demolizioni")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "1 fase completata" })).not.toBeInTheDocument();
  });
});

describe("faseDiOggi", () => {
  const f = (id: string, status: string, percentuale = 0, end_date: string | null = null) => ({ id, status, percentuale, end_date });
  it("in corso o scaduta, poi la prima da finire, poi nessuna", () => {
    expect(faseDiOggi([f("a", "completata", 100), f("b", "da_iniziare"), f("c", "in_corso")], "2026-11-04")).toBe("c");
    expect(faseDiOggi([f("a", "da_iniziare"), f("b", "da_iniziare", 0, "2026-11-01")], "2026-11-04")).toBe("b");
    expect(faseDiOggi([f("a", "da_iniziare", 100), f("b", "da_iniziare")], "2026-11-04")).toBe("b");
    expect(faseDiOggi([f("a", "completata", 100)], "2026-11-04")).toBeNull();
  });
});
