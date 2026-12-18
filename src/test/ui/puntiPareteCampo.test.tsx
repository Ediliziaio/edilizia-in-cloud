import "@testing-library/jest-dom/vitest";
import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FieldRenderer } from "@/components/surveys/engine/FieldRenderer";
import type { FieldDefinition } from "@/types/surveys";

afterEach(cleanup);

const punti: FieldDefinition = {
  key: "punti_idraulici", label: "Attacchi e scarichi", type: "wall_points", width: 12,
  options: [{ value: "attacco_calda", label: "Attacco acqua calda" }, { value: "scarico", label: "Scarico" }],
};

function Campo({ field, visto }: { field: FieldDefinition; visto: (v: unknown) => void }) {
  const [valori, setValori] = useState<Record<string, unknown>>({});
  return (
    <FieldRenderer
      field={field}
      value={valori[field.key]}
      allValues={valori}
      onChange={(k, v) => { visto(v); setValori((p) => ({ ...p, [k]: v })); }}
    />
  );
}

describe("campo «punti su parete»", () => {
  it("un tocco sul tipo aggiunge il punto; parete, distanza, altezza e stato si salvano come dati", () => {
    const visto = vi.fn();
    render(<Campo field={punti} visto={visto} />);
    fireEvent.click(screen.getByRole("button", { name: "Scarico" }));
    expect(visto).toHaveBeenLastCalledWith([{ tipo: "scarico", parete: null, distanza: null, altezza: null, stato: "esistente" }]);

    fireEvent.change(screen.getByLabelText("Scarico 1: parete"), { target: { value: "B" } });
    fireEvent.change(screen.getByLabelText("Scarico 1: distanza dallo spigolo sinistro in cm"), { target: { value: "42" } });
    fireEvent.change(screen.getByLabelText("Scarico 1: altezza dal pavimento in cm"), { target: { value: "50,5" } });
    fireEvent.change(screen.getByLabelText("Scarico 1: stato"), { target: { value: "da_spostare" } });
    // jsdom scarta «50,5» in un campo numerico: il valore resta vuoto, e vuoto vuol dire «non misurato».
    expect(visto).toHaveBeenLastCalledWith([{ tipo: "scarico", parete: "B", distanza: 42, altezza: null, stato: "da_spostare" }]);

    fireEvent.click(screen.getByRole("button", { name: "Attacco acqua calda" }));
    fireEvent.change(screen.getByLabelText("Attacco acqua calda 2: altezza dal pavimento in cm"), { target: { value: "110" } });
    expect(visto.mock.lastCall![0]).toHaveLength(2);
    expect(visto.mock.lastCall![0][1]).toMatchObject({ tipo: "attacco_calda", altezza: 110 });

    fireEvent.click(screen.getByRole("button", { name: "Togli Scarico 1" }));
    expect(visto).toHaveBeenLastCalledWith([{ tipo: "attacco_calda", parete: null, distanza: null, altezza: 110, stato: "esistente" }]);
    expect(screen.queryByLabelText("Scarico 1: parete")).not.toBeInTheDocument();
  });

  it("un valore salvato male non rompe la scheda", () => {
    render(<FieldRenderer field={punti} value={"non un elenco"} allValues={{}} onChange={vi.fn()} />);
    expect(screen.getByRole("group", { name: "Aggiungi un punto" })).toBeInTheDocument();
  });

  it("telefono ed e-mail aprono la tastiera giusta; due misure brevi stanno affiancate sul telefono", () => {
    const { container } = render(
      <div>
        <FieldRenderer field={{ key: "tel", label: "Telefono", type: "text", input_mode: "tel" }} value="" allValues={{}} onChange={vi.fn()} />
        <FieldRenderer field={{ key: "mail", label: "E-mail", type: "text", input_mode: "email" }} value="" allValues={{}} onChange={vi.fn()} />
        <FieldRenderer field={{ key: "nome", label: "Nome", type: "text" }} value="" allValues={{}} onChange={vi.fn()} />
        <FieldRenderer field={{ key: "a", label: "Parete A", type: "dimension", unit: "cm", width: 3, mobile_width: 6 }} value={null} allValues={{}} onChange={vi.fn()} />
        <FieldRenderer field={{ key: "b", label: "Parete B", type: "dimension", unit: "cm", width: 3 }} value={null} allValues={{}} onChange={vi.fn()} />
      </div>,
    );
    expect(screen.getByLabelText("Telefono")).toHaveAttribute("type", "tel");
    expect(screen.getByLabelText("E-mail")).toHaveAttribute("inputmode", "email");
    expect(screen.getByLabelText("Nome")).toHaveAttribute("type", "text");
    const colonne = [...container.firstElementChild!.children].map((c) => c.className);
    expect(colonne[3]).toContain("max-md:col-span-6");
    expect(colonne[4]).not.toContain("max-md:col-span-6");
  });
});
