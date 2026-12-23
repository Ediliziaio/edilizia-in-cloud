/**
 * Una dashboard è una fila di blocchi: qui come si vedono. Vale per le quattro del Cruscotto e per
 * quelle create da chi le usa, che possono mescolare numeri e riquadri di aree diverse.
 */
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Blocchi } from "@/components/dashboard/Blocchi";
import type { AreePronte } from "@/components/dashboard/AreeInUso";
import { blocchiStandard, type Blocco } from "@/lib/cruscotto/blocchi";
import type { IdScheda } from "@/lib/cruscotto/pannelli";

const m = vi.hoisted(() => ({ telefono: false }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => m.telefono }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const P = ({ children }: { children: string }) => <p>{children}</p>;
const economico = {
  numeri: { acquisito: <P>Acquisito 100</P>, incassato: <P>Incassato 80</P>, margine: false as const, fatturato: <P>Fatturato 50</P> },
  pannelli: { andamento: <P>Grafico</P>, "da-guardare": <P>Elenco</P>, soldi: <P>Soldi</P>, margini: false as const, generali: <P>Tabella</P> },
};
const marketing = { numeri: { lead: <P>Lead 12</P> }, pannelli: { canali: <P>Canali</P> } };
const aree = (pronte: AreePronte["pronte"], inArrivo: IdScheda[] = []): AreePronte => ({ pronte, metriche: {}, inArrivo: (chi) => inArrivo.includes(chi as IdScheda) });
const testi = () => [...document.querySelectorAll("p")].map((x) => x.textContent);

const numero = (area: IdScheda, id: string) => ({ id: `${area}:${id}`, area, numero: id });
const area = (a: IdScheda, riquadro: string, altro: Partial<Blocco> = {}): Blocco => ({ tipo: "area", id: `${a}:${riquadro}`, area: a, riquadro, ...altro } as Blocco);

beforeEach(() => { m.telefono = false; });
afterEach(cleanup);

describe("i blocchi di una dashboard", () => {
  it("stanno nell'ordine salvato; quelli che chi guarda non può vedere non lasciano buchi", () => {
    render(<Blocchi blocchi={blocchiStandard("economico")} aree={aree({ economico })} />);
    expect(testi()).toEqual(["Acquisito 100", "Incassato 80", "Grafico", "Elenco", "Soldi", "Tabella"]);
    cleanup();
    render(<Blocchi blocchi={[area("economico", "generali"), area("economico", "soldi"), area("economico", "da-guardare")]} aree={aree({ economico })} />);
    expect(testi()).toEqual(["Tabella", "Soldi", "Elenco"]);
  });

  it("dal telefono restano solo i riquadri da telefono", () => {
    m.telefono = true;
    render(<Blocchi blocchi={blocchiStandard("economico")} aree={aree({ economico })} />);
    expect(testi()).toEqual(["Acquisito 100", "Incassato 80", "Elenco"]);
  });

  it("numeri di aree diverse stanno nello stesso riquadro, col suo titolo", () => {
    const blocchi: Blocco[] = [
      { tipo: "numeri", id: "n1", titolo: "Il lunedì", voci: [numero("economico", "incassato"), numero("marketing", "lead")] },
      { tipo: "numeri", id: "n2", titolo: "", voci: [numero("marketing", "lead")] },
    ];
    render(<Blocchi blocchi={blocchi} aree={aree({ economico, marketing })} />);
    const [primo, secondo] = screen.getAllByRole("region");
    expect(primo).toHaveAccessibleName(/^Il lunedì/);
    expect(within(primo).getByText("Incassato 80")).toBeInTheDocument();
    expect(within(primo).getByText("Lead 12")).toBeInTheDocument();
    // L'IVA si scrive una volta, e solo se c'è un importo che la contiene.
    expect(primo).toHaveAccessibleName(/IVA inclusa/);
    expect(secondo).toHaveAccessibleName("In sintesi");
  });

  it("un'area ancora in lettura tiene il posto, col suo nome, e gli altri si vedono già", () => {
    const blocchi = [area("economico", "soldi"), area("marketing", "canali")];
    const { rerender } = render(<Blocchi blocchi={blocchi} aree={aree({ economico }, ["marketing"])} />);
    expect(screen.getByText("Soldi")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Da dove arrivano i lead" })).toHaveAttribute("aria-busy", "true");
    rerender(<Blocchi blocchi={blocchi} aree={aree({ economico, marketing })} />);
    expect(testi()).toEqual(["Soldi", "Canali"]);
  });

  it("un titolo si vede solo se sotto c'è qualcosa", () => {
    const blocchi: Blocco[] = [
      { tipo: "titolo", id: "t1", titolo: "Vendite" }, area("marketing", "canali"),
      { tipo: "titolo", id: "t2", titolo: "Margini" }, area("economico", "margini"),
    ];
    render(<Blocchi blocchi={blocchi} aree={aree({ economico, marketing })} />);
    expect(screen.getByRole("heading", { name: "Vendite" })).toBeInTheDocument();
    expect(screen.queryByText("Margini")).not.toBeInTheDocument();
  });
});

describe("quando non c'è niente da mostrare lo dice, e dice perché", () => {
  it("vuota, senza accesso, o fatta per il computer", () => {
    render(<Blocchi blocchi={[]} aree={aree({})} />);
    expect(screen.getByText("Questa dashboard è vuota: aggiungi i riquadri che ti servono da «Modifica».")).toBeInTheDocument();
    cleanup();
    render(<Blocchi blocchi={[area("economico", "margini")]} aree={aree({ economico })} />);
    expect(screen.getByText("Non hai accesso ai dati di questa dashboard.")).toBeInTheDocument();
    cleanup();
    m.telefono = true;
    render(<Blocchi blocchi={[area("economico", "soldi")]} aree={aree({ economico })} />);
    expect(screen.getByText("Questa dashboard si guarda dal computer.")).toBeInTheDocument();
  });
});
