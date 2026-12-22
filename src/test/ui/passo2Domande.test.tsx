import type { ComponentType } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import StepRistrutturazione from "@/pages/azienda/ristrutturazione/RistrutturazioneWizard/StepImmobile";
import StepPiscine from "@/pages/azienda/piscine/PiscineWizard/StepImmobile";
import StepBagni from "@/pages/azienda/bagni/BagniWizard/StepImmobile";
import StepPavimenti from "@/pages/azienda/pavimenti/PavimentiWizard/StepImmobile";
import StepTetti from "@/pages/azienda/tetti/TettiWizard/StepImmobile";
import { specialita } from "@/lib/moduli-vendita/settori";
import type { SalesIntervention } from "@/lib/moduli-vendita/areas";

const costruisciDatiEdile = vi.hoisted(() => vi.fn((o: unknown) => o));
vi.mock("@/components/preventivi/pdf/adattatoreEdile", () => ({ costruisciDatiEdile }));
vi.mock("@/components/preventivi/pdf/DocumentoEdilePDF", () => ({ DocumentoEdilePDF: (): null => null }));
import { PiscinePDF } from "@/components/piscine/PiscinePDF";

type Passo = ComponentType<{ form: object; onChange: (k: string, v: unknown) => void; model?: SalesIntervention }>;
const modello = (id: string) => ({ id, title: id, name: id, desc: "", description: "" }) as unknown as SalesIntervention;
const apri = (P: unknown, form: object = {}, id?: string) => {
  const Passo = P as Passo; const onChange = vi.fn();
  const vista = render(<Passo form={form} onChange={onChange} model={id ? modello(id) : undefined} />);
  return { onChange, rifai: (f: object) => vista.rerender(<Passo form={f} onChange={onChange} model={id ? modello(id) : undefined} />) };
};
afterEach(cleanup);

describe("passo 2: domande adatte al lavoro", () => {
  it("bagni, pavimenti e piscine non chiedono anno e piani", () => {
    for (const P of [StepBagni, StepPavimenti, StepPiscine]) {
      apri(P);
      expect(screen.queryByLabelText("Anno di costruzione")).toBeNull();
      expect(screen.queryByLabelText("Piani")).toBeNull();
      cleanup();
    }
    apri(StepTetti);
    expect(screen.getByLabelText("Anno di costruzione")).toBeInTheDocument();
    expect(screen.getByLabelText("Piani")).toBeInTheDocument();
  });

  it("un valore già scritto resta visibile e non sparisce mentre lo si cancella", () => {
    const { onChange, rifai } = apri(StepBagni, { immobile_anno: 1975, immobile_piani: 2 });
    const anno = screen.getByLabelText("Anno di costruzione");
    expect(anno).toHaveValue("1975");
    fireEvent.change(anno, { target: { value: "" } });
    expect(onChange).toHaveBeenLastCalledWith("immobile_anno", null);
    rifai({ immobile_anno: null, immobile_piani: 2 });
    expect(screen.getByLabelText("Anno di costruzione")).toHaveValue("");
  });

  it("l'anno si salva solo quando è intero, e un anno assurdo viene detto", () => {
    const { onChange } = apri(StepTetti);
    const anno = screen.getByLabelText("Anno di costruzione");
    for (const v of ["1", "19", "197"]) fireEvent.change(anno, { target: { value: v } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.blur(anno);
    expect(screen.getByRole("alert")).toHaveTextContent(/Scrivi un anno tra 1000 e/);
    fireEvent.change(anno, { target: { value: "1975" } });
    expect(onChange).toHaveBeenCalledWith("immobile_anno", 1975);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("tende da sole: niente superficie, vani, altezza, anno, piani né calcolatore", () => {
    apri(StepRistrutturazione, {}, "tende-sole");
    for (const nome of [/Superficie/, /vani/, /Altezza/, /Anno/, /Piani/]) expect(screen.queryByLabelText(nome)).toBeNull();
    expect(screen.queryByText("Calcolatore superfici")).toBeNull();
    expect(screen.getByText("Tipo immobile")).toBeInTheDocument();
  });

  it("tende da sole con dati vecchi: restano correggibili", () => {
    apri(StepRistrutturazione, { immobile_superficie_mq: 85, numero_vani: 4 }, "tende-sole");
    expect(screen.getByLabelText("Superficie (m²)")).toBeInTheDocument();
    expect(screen.getByLabelText("N. vani")).toHaveValue(4);
  });

  it("ristrutturazione normale: tutte le domande, una volta sola", () => {
    apri(StepRistrutturazione);
    for (const nome of ["Superficie (m²)", "N. vani", "Altezza media (m)", "Anno di costruzione", "Piani"])
      expect(screen.getAllByLabelText(nome)).toHaveLength(1);
  });

  it("lavoro specialistico a m²: torna la superficie", () => {
    const id = specialita.find((s) => s.unit === "mq")!.id;
    apri(StepRistrutturazione, {}, id);
    expect(screen.getByLabelText("Superficie dell'intervento (m²)")).toBeInTheDocument();
    expect(screen.queryByText("Tipo immobile")).toBeNull();
  });
});

it("PDF piscine: «Profondità media: 150 cm» e mai i piani", () => {
  const progetto = Object.freeze({ immobile_piani: 150, tipo_piscina: "skimmer" });
  render(<PiscinePDF {...({ progetto, template: {}, company: null, capitoli: [], totali: {}, media: [] } as unknown as Parameters<typeof PiscinePDF>[0])} />);
  const dati = costruisciDatiEdile.mock.calls[0][0] as { progetto: { immobile_piani: unknown }; schedaModulo: unknown[] };
  expect(dati.progetto.immobile_piani).toBeNull();
  expect(dati.schedaModulo).toContainEqual({ etichetta: "Profondità media", valore: "150 cm" });
});
