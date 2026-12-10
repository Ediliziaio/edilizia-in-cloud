/**
 * «Modulo del rapportino» sulla scheda della commessa (08/12/2026): compare solo dove c'è davvero una scelta, parte
 * da «quello che decide l'azienda» e salva null quando si torna indietro. Più il filtro dei verbali sul cantiere.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { soloModelloScelto } from "@/hooks/useModuliCantiere";

vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s, intlCampo: () => "it-IT" }));
vi.mock("@/components/ui/uniform-select", () => ({
  UniformSelect: (props: React.SelectHTMLAttributes<HTMLSelectElement>) => <select {...props} />,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const stato: { moduli: { id: string; nome: string; attivo: boolean; predefinito: boolean }[]; scelto: string | null } = {
  moduli: [], scelto: null,
};
const salva = vi.fn();
vi.mock("@/hooks/useModuliCantiere", async () => {
  const vero = await vi.importActual<typeof import("@/hooks/useModuliCantiere")>("@/hooks/useModuliCantiere");
  return {
    soloModelloScelto: vero.soloModelloScelto,
    useModuliAzienda: () => ({ data: stato.moduli }),
    useModuloScelto: () => ({ data: stato.scelto }),
    useScegliModulo: () => ({ mutate: salva, isPending: false }),
  };
});

import { ModuloRapportinoCommessa } from "@/components/orders/ModuloRapportinoCommessa";

const modulo = (id: string, nome: string, attivo = true) => ({ id, nome, attivo, predefinito: false });

describe("Modulo del rapportino sulla commessa", () => {
  beforeEach(() => { stato.moduli = []; stato.scelto = null; salva.mockClear(); });

  it("non si vede con un modulo solo e nessuna scelta", () => {
    stato.moduli = [modulo("a", "Standard")];
    const { container } = render(<ModuloRapportinoCommessa orderId="o1" companyId="c1" puoModificare />);
    expect(container).toBeEmptyDOMElement();
  });

  it("si vede con due moduli e parte da «quello che decide l'azienda»", () => {
    stato.moduli = [modulo("a", "Standard"), modulo("b", "Scavi")];
    render(<ModuloRapportinoCommessa orderId="o1" companyId="c1" puoModificare />);
    const select = screen.getByLabelText("Modulo del rapportino") as HTMLSelectElement;
    expect(select.value).toBe("");
    expect(select.options[0].textContent).toContain("Quello che decide l");
    expect(Array.from(select.options).map(o => o.textContent)).toContain("Scavi");
  });

  it("salva l'id scelto e torna a null con l'opzione vuota", () => {
    stato.moduli = [modulo("a", "Standard"), modulo("b", "Scavi")];
    const { rerender } = render(<ModuloRapportinoCommessa orderId="o1" companyId="c1" puoModificare />);
    fireEvent.change(screen.getByLabelText("Modulo del rapportino"), { target: { value: "b" } });
    expect(salva.mock.calls[0][0]).toBe("b");
    stato.scelto = "b";
    rerender(<ModuloRapportinoCommessa orderId="o1" companyId="c1" puoModificare />);
    fireEvent.change(screen.getByLabelText("Modulo del rapportino"), { target: { value: "" } });
    expect(salva.mock.calls[1][0]).toBeNull();
  });

  it("si vede anche con un modulo solo se questa commessa ne ha già uno forzato", () => {
    stato.moduli = [modulo("a", "Standard")];
    stato.scelto = "a";
    render(<ModuloRapportinoCommessa orderId="o1" companyId="c1" puoModificare />);
    expect(screen.getByLabelText("Modulo del rapportino")).toBeTruthy();
  });

  it("uno spento non si propone, ma se è quello scelto resta in elenco", () => {
    stato.moduli = [modulo("a", "Standard"), modulo("b", "Vecchio", false), modulo("c", "Scavi")];
    render(<ModuloRapportinoCommessa orderId="o1" companyId="c1" puoModificare />);
    expect(Array.from((screen.getByLabelText("Modulo del rapportino") as HTMLSelectElement).options).map(o => o.value))
      .toEqual(["", "a", "c"]);
    stato.scelto = "b";
    render(<ModuloRapportinoCommessa orderId="o2" companyId="c1" puoModificare />);
    const valori = screen.getAllByLabelText("Modulo del rapportino").map(s => Array.from((s as HTMLSelectElement).options).map(o => o.value));
    expect(valori[1]).toEqual(["", "a", "b", "c"]);
  });

  it("senza il permesso di modificare la commessa il selettore è spento", () => {
    stato.moduli = [modulo("a", "Standard"), modulo("b", "Scavi")];
    render(<ModuloRapportinoCommessa orderId="o1" companyId="c1" puoModificare={false} />);
    expect((screen.getByLabelText("Modulo del rapportino") as HTMLSelectElement).disabled).toBe(true);
  });
});

describe("Verbali offerti sul cantiere", () => {
  const modelli = [{ id: "v1", nome: "Consegna" }, { id: "v2", nome: "Sospensione" }];

  it("con un modello risolto si offre solo quello", () => {
    expect(soloModelloScelto(modelli, { id: "v2" })).toEqual([modelli[1]]);
  });

  it("senza risoluzione restano tutti (azienda senza scelte = come oggi)", () => {
    expect(soloModelloScelto(modelli, null)).toEqual(modelli);
  });

  it("un id risolto che il capo non vede non svuota l'elenco", () => {
    expect(soloModelloScelto(modelli, { id: "sconosciuto" })).toEqual(modelli);
  });
});
