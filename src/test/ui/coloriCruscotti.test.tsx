import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AndamentoAnno } from "@/components/cruscotto/economico/AndamentoAnno";
import { SoldiInArrivo } from "@/components/cruscotto/economico/SoldiInArrivo";
import { FontiLead } from "@/components/cruscotto/marketing/FontiLead";
import { ProgrammaOperativo } from "@/components/regia/ProgrammaOperativo";
import { TINTA_DI } from "@/lib/cruscotto/tinte";
import type { RigaCanale } from "@/lib/cruscotto/marketing";
import { italiano } from "@/lib/campo/lingua/traduttore";
import { numeriInCima } from "@/pages/azienda/ComeStiamoAndando";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

afterEach(cleanup);
const nel = (ui: ReactNode) => <MemoryRouter>{ui}</MemoryRouter>;
const niente = (): void => {};
const tintaDi = (nome: string) => screen.getAllByText(nome).map((x) => x.closest(".dato")).find(Boolean)!.className.match(/tinta-di-(\w+)/)?.[1];
const pallino = (dentro: HTMLElement) => dentro.querySelector<HTMLElement>("[style*='background']")!.style.background;

describe("lo stesso argomento ha lo stesso colore nel riquadro e nel grafico", () => {
  it("Economico: acquisito e incassato", () => {
    render(nel(
      <>
        {Object.entries(numeriInCima({
          t: italiano,
          dati: { finance: { revenueThisMonth: 100, revenuePrevMonth: 50, collectedInPeriod: 40, collectedPrevPeriod: 10 }, financeError: null, vendutoError: null, companyTargets: null, isLoading: false } as never,
          periodo: "Ultimi 30 giorni", scaduto: { totale: 5, quanti: 1, caricando: false, fontiMancanti: [] },
          margini: { dati: null, caricando: false, errore: false }, conAcquisito: true, conMargini: true, onAcquisito: niente,
        })).map(([id, numero]) => <div key={id}>{numero}</div>)}
        <AndamentoAnno mesi={[{ key: "2026-12", mese: "dic", acquisito: 100, incassato: 40 }]} conAcquisito attesa={false} errore={false} onRiprova={niente} />
      </>,
    ));
    const legenda = within(screen.getByRole("region", { name: /Andamento/ })).getAllByRole("listitem");
    for (const [voce, nome, tema] of [[0, "Acquisito", "acquisito"], [1, "Incassato", "incassato"]] as const) {
      expect(tintaDi(nome)).toBe(TINTA_DI[tema]);
      expect(pallino(legenda[voce])).toBe(`var(--tinta-${TINTA_DI[tema]})`);
    }
    expect(new Set(["Acquisito", "Incassato", "Scaduto da incassare", "Margine cantieri"].map(tintaDi)).size).toBe(4);
  });

  it("Economico: quello che entra ha il colore dell'incassato, quello che esce un altro", () => {
    render(nel(<SoldiInArrivo colonne={[{ id: "30", entrate: 10, uscite: 4, resta: 6, saldo: null }] as never} attesa={false} nonLetto={false} onRiprova={niente} />));
    const [entra, esce] = screen.getAllByRole("listitem");
    expect(pallino(entra)).toBe(`var(--tinta-${TINTA_DI.incassato})`);
    expect(pallino(esce)).not.toBe(pallino(entra));
  });

  it("Operativo: cantieri, consegne e appuntamenti del programma", () => {
    const pronta = { status: "ready" } as never;
    render(nel(<ProgrammaOperativo eventi={[]} fonti={{ lavoro: pronta, merce: pronta, appuntamento: pronta }} oggi="2026-12-23" />));
    for (const [nome, tema] of [["Cantieri", "lavori"], ["Consegne", "consegne"], ["Appuntamenti", "appuntamenti"]] as const) {
      expect(pallino(screen.getByRole("button", { name: nome }))).toBe(`var(--tinta-${TINTA_DI[tema]})`);
    }
  });
});

describe("da dove arrivano i lead", () => {
  const riga = (nome: string, lead: number, altro: Partial<RigaCanale> = {}): RigaCanale => ({ id: nome, nome, lead, contratti: 0, costoPerLead: null, ...altro });
  const colori = () => Object.fromEntries(screen.getAllByRole("listitem").map((li) => [li.getAttribute("data-voce"), pallino(li)]));

  it("dice quanti lead, che parte sono del totale e quanti contratti hanno dato", () => {
    render(nel(<FontiLead righe={[riga("Meta", 6, { contratti: 2 }), riga("Sito", 3), riga("Volantini", 0, { spesaAVuoto: 80 })]} url={(fonte) => `/contatti?fonte=${fonte}`} />));
    const voci = screen.getAllByRole("listitem");
    expect(voci[0]).toHaveTextContent("Meta");
    expect(voci[0]).toHaveTextContent("67%");
    expect(voci[0]).toHaveTextContent("2 contratti");
    expect(within(voci[0]).getByRole("link")).toHaveAttribute("href", "/contatti?fonte=Meta");
    // speso senza un lead: niente contatti da aprire
    expect(within(voci[2]).queryByRole("link")).toBeNull();
    // un pezzo d'anello per ogni fonte che ha portato qualcuno, e il totale in mezzo
    expect(document.querySelectorAll("circle[data-fetta]")).toHaveLength(2);
    expect(screen.getByRole("img")).toHaveAccessibleName(/9/);
  });

  it("cambiando periodo ogni fonte tiene il suo colore; le altre insieme sono grigie", () => {
    const { rerender } = render(nel(<FontiLead righe={[riga("Meta", 6), riga("Sito", 3), riga("altre", 2, { altre: 4 })]} />));
    const prima = colori();
    rerender(nel(<FontiLead righe={[riga("Sito", 9), riga("Fiera", 4), riga("Meta", 1)]} />));
    const dopo = colori();
    expect(dopo.Sito).toBe(prima.Sito);
    expect(dopo.Meta).toBe(prima.Meta);
    expect(new Set(Object.values(dopo)).size).toBe(3);
    expect(prima.altre).not.toContain("--tinta-");
  });

  it("chi non ha una fonte scritta non ruba un colore a una fonte vera", () => {
    render(nel(<FontiLead righe={[riga("Non specificata", 15), riga("Meta", 6)]} url={() => "/contatti"} />));
    const voci = screen.getAllByRole("listitem");
    expect(voci[0]).toHaveTextContent("Senza fonte");
    expect(within(voci[0]).queryByRole("link")).toBeNull();
    expect(pallino(voci[0])).not.toContain("--tinta-");
    expect(pallino(voci[1])).toBe("var(--tinta-blu)");
  });
});
