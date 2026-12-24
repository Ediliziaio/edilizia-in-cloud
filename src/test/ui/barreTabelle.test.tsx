/**
 * «Le tabelle tutte su una riga, con più colonne e la barra di trascinamento come nelle commesse» (24/12/2026).
 * La barra la mette la cornice dell'area azienda: qui si prova dove compare, dove no e che non se ne vedano due.
 */
import "@testing-library/jest-dom/vitest";
import { readFileSync } from "node:fs";
import { act, cleanup, render, screen } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BarreTabelle } from "@/components/common/BarreTabelle";
import { BarraScorrimentoOrizzontale } from "@/components/common/BarraScorrimentoOrizzontale";

let larga = 1800;
beforeEach(() => {
  vi.useFakeTimers();
  larga = 1800;
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(() => larga);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => 900);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  window.innerWidth = 1440;
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const Pagina = ({ children }: { children: ReactNode }) => <><main id="main-content">{children}</main><BarreTabelle /></>;
const Tabella = ({ classe }: { classe?: string }) => (
  <div style={{ overflowX: "auto" }}><table className={classe}><tbody><tr><td>DEMO2-0150</td></tr></tbody></table></div>
);
const passa = () => act(async () => { await vi.advanceTimersByTimeAsync(300); });
const barre = () => screen.queryAllByRole("scrollbar");

describe("La barra di trascinamento sopra le tabelle larghe", () => {
  it("compare in cima al riquadro quando le colonne non ci stanno", async () => {
    render(<Pagina><Tabella /></Pagina>);
    await passa();
    expect(barre()).toHaveLength(1);
    const riquadro = screen.getByRole("table").parentElement!;
    expect(riquadro.firstElementChild).toHaveClass("posto-barra-tabella");
    expect(riquadro.firstElementChild).toContainElement(barre()[0]);
  });

  it("non compare quando la tabella ci sta", async () => {
    larga = 900;
    render(<Pagina><Tabella /></Pagina>);
    await passa();
    expect(barre()).toHaveLength(0);
  });

  it("compare anche sul telefono, dove le tabelle di resoconto restano tabelle", async () => {
    window.innerWidth = 390;
    render(<Pagina><Tabella /></Pagina>);
    await passa();
    expect(barre()).toHaveLength(1);
  });

  it("lascia stare documenti ed editor", async () => {
    render(<Pagina><Tabella classe="tabella-libera" /><div className="email-html"><Tabella /></div></Pagina>);
    await passa();
    expect(barre()).toHaveLength(0);
  });

  it("chi la barra se la mette da sé non ne riceve una seconda", async () => {
    function ConBarra() {
      const [riquadro, setRiquadro] = useState<HTMLElement | null>(null);
      return <><BarraScorrimentoOrizzontale contenitore={riquadro} /><div ref={setRiquadro} style={{ overflowX: "auto" }}><table><tbody><tr><td>x</td></tr></tbody></table></div></>;
    }
    render(<Pagina><ConBarra /></Pagina>);
    await passa();
    expect(barre()).toHaveLength(1);
    expect(document.querySelector(".posto-barra-tabella")).toBeNull();
  });

  it("se ne va insieme alla tabella", async () => {
    const { rerender } = render(<Pagina><Tabella /></Pagina>);
    await passa();
    rerender(<Pagina><p>Nessuna riga</p></Pagina>);
    await passa();
    expect(barre()).toHaveLength(0);
  });
});

describe("L'aspetto unico delle tabelle", () => {
  const css = readFileSync("src/styles/cornice-azienda.css", "utf8");
  it("sta nella cornice: fondo della scheda, una riga sola, e una via d'uscita per i documenti", () => {
    expect(css).toMatch(/table:not\(\.tabella-libera[^{]*\)\) \{ background-color: hsl\(var\(--card\)\); \}/);
    expect(css).toMatch(/:where\(td, th\) \{ white-space: nowrap; \}/);
  });
  it("mettere i dati in fila non riaccende ciò che a quella larghezza è nascosto", () => {
    // Movimenti di magazzino: la riga per il telefono (lg:hidden) ricompariva accanto alle colonne, e i dati si leggevano due volte.
    for (const [larghezza, classe] of [["768px", "md"], ["1024px", "lg"], ["1280px", "xl"]]) {
      expect(css).toMatch(new RegExp(`@media \\(min-width: ${larghezza}\\) \\{\\n[^\\n]*\\.${classe}\\\\:hidden \\{ display: none !important; \\}`));
    }
  });
  it("una tabella larga non schiaccia la colonna accanto e il testo non esce dalla sua colonna", () => {
    expect(css).toMatch(/:is\(\.grid, \.flex\) > :has\(table\)\) \{ min-width: 0; \}/);
    expect(css).toMatch(/table\.table-fixed:not\([^{]*\{ overflow: hidden; text-overflow: ellipsis; \}/);
  });
  it("il messaggio di una tabella vuota e i dettagli aperti vanno a capo da sé", () => {
    expect(css).toMatch(/:where\(\[colspan\]:only-child\) \{ white-space: normal; \}/);
    const inFila = css.split("\n").filter((r) => /> tr > :is\(td, th\)/.test(r) && /inline-block|display: flex|flex-flow/.test(r));
    expect(inFila.length).toBeGreaterThan(4);
    for (const r of inFila) expect(r).toContain(":not([colspan]:only-child)");
  });
  it("nessun elenco principale colora le righe o la prima colonna", () => {
    for (const f of ["components/scadenzario/ScadenzarioTable", "pages/azienda/TicketsList", "components/forecast/CostsTable", "components/manutenzione/ImpiantiTable"]) {
      expect(readFileSync(`src/${f}.tsx`, "utf8")).not.toMatch(/<TableRow[^>]*bg-(red|amber|orange|blue)-50/);
    }
  });
});
