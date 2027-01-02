import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { annoMesiScadenzario } from "@/lib/finance/annoMesiScadenzario";
import { ScegliPeriodo, leggiMese, presetMese } from "@/components/scadenzario/NavigatoreMese";
import { RiepilogoPeriodo } from "@/components/scadenzario/RiepilogoPeriodo";
import { StrisciaMesi } from "@/components/scadenzario/StrisciaMesi";
import type { RiepilogoPeriodo as Riepilogo } from "@/lib/finance/riepilogoPeriodoTipi";

afterEach(cleanup);
const s = (n: number, importo: number) => ({ n, importo });
const riepilogo: Riepilogo = {
  entrate: { totale: s(4, 1000), saldato: s(1, 200), aperto: s(3, 800), scaduto: s(1, 300) },
  uscite: { totale: s(2, 500), saldato: s(2, 500), aperto: s(0, 0), scaduto: s(0, 0) },
  arretrato: { entrate: s(2, 700), uscite: s(1, 90) },
  linguette: { aperte: 3, tutte: 6, da_incassare: 3, da_pagare: 0, scadute: 1, pagate: 3 },
  troncato: false,
};

describe("Navigatore del mese", () => {
  it("legge e sposta i mesi anche oltre l'anno", () => {
    expect(leggiMese(presetMese(2026, 11))).toEqual({ anno: 2026, mese: 11 });
    expect(leggiMese("30gg")).toBeNull();
  });
  const base = { preset: "mese:2026-12", anno: "2026", annoVista: 2026, dal: "2026-12-01", al: "2026-12-31", onPeriodo: vi.fn(), onDate: vi.fn() };
  it("un bottone solo: le date stanno dentro, non accanto", () => {
    const onPeriodo = vi.fn(), onDate = vi.fn();
    render(<ScegliPeriodo {...base} onPeriodo={onPeriodo} onDate={onDate} />);
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.queryByLabelText("Da")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Scegli il periodo: Dicembre 2026" }));
    fireEvent.change(screen.getByLabelText("Da"), { target: { value: "2026-12-10" } });
    expect(onDate).toHaveBeenCalledWith("2026-12-10", "2026-12-31");
    fireEvent.click(screen.getByRole("button", { name: "Tutto il 2026" }));
    expect(onPeriodo).toHaveBeenCalledWith("", "2026");
  });
  it("con le date a mano il bottone le scrive", () => {
    render(<ScegliPeriodo {...base} preset="custom" dal="2026-12-10" al="2027-01-10" />);
    expect(screen.getByRole("button")).toHaveTextContent("10/12/2026 – 10/01/2027");
  });
});

describe("Riepilogo del periodo", () => {
  it("incassi e pagamenti separati, col già fatto sul totale, e ogni numero è un filtro", () => {
    const onScegli = vi.fn();
    render(<RiepilogoPeriodo riepilogo={riepilogo} attivo="incassare" conArretrato onScegli={onScegli}
      settimana={{ incassare: s(1, 250), pagare: s(2, 90), troncato: false, oggi: 0 }} />);
    const incassare = screen.getByRole("button", { name: /^Da incassare/ });
    expect(incassare).toHaveAttribute("aria-pressed", "true");
    expect(incassare).toHaveTextContent(/800.*300.*scaduti.*Incassati 200.*su 1\.?000/);
    expect(screen.getByRole("button", { name: /^Da pagare/ })).toHaveTextContent(/Pagati 500.*su 500/);
    expect(screen.getByRole("button", { name: /^Arretrato/ })).toHaveTextContent(/700.*90/);
    for (const nome of [/^Da incassare/, /^Da pagare/, /^Saldo netto atteso/, /^Arretrato/, /^Questa settimana/]) fireEvent.click(screen.getByRole("button", { name: nome }));
    expect(onScegli.mock.calls.map((c) => c[0])).toEqual(["incassare", "pagare", "saldo", "arretrato", "settimana"]);
  });
  it("mentre carica non scrive numeri; saldo, arretrato e settimana restano spenti", () => {
    render(<RiepilogoPeriodo riepilogo={undefined} attivo={null} conArretrato onScegli={vi.fn()} />);
    expect(screen.queryByText(/€/)).toBeNull();
    for (const nome of [/^Saldo netto atteso/, /^Arretrato/, /^Questa settimana/]) expect(screen.getByRole("button", { name: nome })).toBeDisabled();
  });
  it("senza inizio periodo l'arretrato è spento; se i numeri sono parziali lo dice", () => {
    render(<RiepilogoPeriodo riepilogo={{ ...riepilogo, arretrato: null, troncato: true }} attivo={null} conArretrato={false} onScegli={vi.fn()} />);
    expect(screen.getByRole("button", { name: /Arretrato/ })).toBeDisabled();
    expect(screen.getAllByText("parziale").length).toBeGreaterThan(0);
  });
  it("mentre arrivano i numeri nuovi quelli vecchi si attenuano, ma il filtro funziona", () => {
    const onScegli = vi.fn();
    render(<RiepilogoPeriodo riepilogo={riepilogo} attivo={null} conArretrato inAggiornamento onScegli={onScegli} />);
    screen.getAllByRole("button").forEach((b) => expect(b).toHaveAttribute("aria-busy", "true"));
    fireEvent.click(screen.getByRole("button", { name: /^Da pagare/ }));
    expect(onScegli).toHaveBeenCalledWith("pagare");
  });
  it("senza cifre, in attesa o in errore, incassi e pagamenti si filtrano lo stesso", () => {
    const onScegli = vi.fn();
    const { rerender } = render(<RiepilogoPeriodo riepilogo={undefined} attivo={null} conArretrato onScegli={onScegli} />);
    fireEvent.click(screen.getByRole("button", { name: /^Da incassare/ }));
    rerender(<RiepilogoPeriodo riepilogo={undefined} inErrore attivo={null} conArretrato onScegli={onScegli} />);
    fireEvent.click(screen.getByRole("button", { name: /^Da pagare/ }));
    expect(onScegli.mock.calls.map((c) => c[0])).toEqual(["incassare", "pagare"]);
  });
  it("«Personalizzato» senza date dice di scegliere le date", () => {
    render(<RiepilogoPeriodo riepilogo={undefined} attivo={null} conArretrato={false} inAttesaDate onScegli={vi.fn()} />);
    expect(screen.getAllByText("Scegli le date").length).toBeGreaterThan(0);
    expect(screen.queryByText(/€/)).toBeNull();
  });
  it("saldo netto atteso e settimana, senza verde", () => {
    const { container } = render(<RiepilogoPeriodo riepilogo={riepilogo} attivo="saldo" conArretrato onScegli={vi.fn()}
      settimana={{ incassare: s(1, 250), pagare: s(2, 90), troncato: false, oggi: 0 }} />);
    expect(screen.getByRole("button", { name: /^Saldo netto atteso/ })).toHaveTextContent("+800 €");
    expect(screen.getByRole("button", { name: /^Questa settimana/ })).toHaveTextContent(/Incassare250.*Pagare90/);
    expect(container.innerHTML).not.toMatch(/emerald|green/);
  });
  it("la settimana non letta lo dice e non si preme", () => {
    render(<RiepilogoPeriodo riepilogo={riepilogo} attivo={null} conArretrato settimanaInErrore onScegli={vi.fn()} />);
    const b = screen.getByRole("button", { name: /^Questa settimana/ });
    expect(b).toBeDisabled();
    expect(b).toHaveTextContent("Non disponibile");
  });
});

describe("Striscia dei mesi", () => {
  const mesi = Array.from({ length: 12 }, (_, i) => ({ entrate: i === 0 ? 1000 : 0, uscite: i === 11 ? 2500 : 0 }));
  const base = { anno: 2026, mesi, meseScelto: 12, annoScelto: false, onMese: vi.fn(), onAnno: vi.fn(), onCambiaAnno: vi.fn() };
  it("dodici mesi, il totale dell'anno e il cambio d'anno", () => {
    const onMese = vi.fn(), onAnno = vi.fn(), onCambiaAnno = vi.fn();
    render(<StrisciaMesi {...base} onMese={onMese} onAnno={onAnno} onCambiaAnno={onCambiaAnno} />);
    expect(screen.getByRole("button", { name: /^Dicembre 2026: entrate 0,00.*uscite 2\.?500,00/ })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: /^Gennaio 2026/ }));
    expect(onMese).toHaveBeenCalledWith(1);
    fireEvent.click(screen.getByRole("button", { name: /^Tutto il 2026: entrate 1\.?000,00.*uscite 2\.?500,00/ }));
    expect(onAnno).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Anno successivo" }));
    expect(onCambiaAnno).toHaveBeenCalledWith(2027);
  });
  it("il totale dice che gli importi senza data non ci sono", () => {
    render(<StrisciaMesi {...base} senzaData={27} />);
    expect(screen.getByRole("button", { name: /^Tutto il 2026.*Non comprende 27 importi senza data/ })).toBeTruthy();
  });
  it("in attesa o in errore non scrive cifre, ma i mesi si scelgono lo stesso", () => {
    const { rerender } = render(<StrisciaMesi {...base} mesi={undefined} />);
    expect(screen.queryByText(/€/)).toBeNull();
    expect(screen.getAllByText("…").length).toBeGreaterThan(0);
    rerender(<StrisciaMesi {...base} mesi={undefined} inErrore />);
    expect(screen.queryByText("…")).toBeNull();
    screen.getAllByRole("button").forEach((b) => expect(b).toBeEnabled());
  });
});

it("allinea grafico e striscia al periodo effettivo anche con un anno precedente in memoria", () => {
  expect(annoMesiScadenzario({ from: "2025-12-01", to: "2025-12-31" }, "2027")).toBe(2025);
  expect(annoMesiScadenzario({ from: null, to: "2025-12-31" }, "all")).toBe(2025);
  expect(annoMesiScadenzario({ from: "2026-12-01", to: "2027-01-31" }, "2027")).toBe(2026);
  expect(annoMesiScadenzario(null, "all")).toBeNull();
});
