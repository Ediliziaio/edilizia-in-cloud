import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProspettiDialog } from "@/components/planimetrie/ProspettiDialog";
import type { TaglioNominato } from "../../../shared/planimetrie/proiezioni.ts";
import bilocale from "../../../shared/planimetrie/esempi/bilocale.json";
import type { StatoPianta } from "../../../shared/planimetrie/modello.ts";
const stato = bilocale.livelli[0].fatto as StatoPianta;
afterEach(cleanup);

describe("scelta visuale di prospetti e sezioni", () => {
  it("mantiene selezionato il nuovo taglio mentre il documento salva nome e geometria", async () => {
    const salva = vi.fn();
    function Harness() {
      const [tagli, setTagli] = useState<TaglioNominato[] | undefined>();
      return <ProspettiDialog aperto onChiudi={() => {}} titolo="Casa" stato={stato} nord={30} tagli={tagli} onTagliChange={nuove => { salva(nuove); setTagli(nuove); }} />;
    }
    render(<Harness />);
    fireEvent.click(screen.getByRole("radio", { name: "Sezioni" }));
    fireEvent.click(screen.getByRole("button", { name: "Nuova" }));
    expect(screen.getByLabelText("Nome della sezione")).toHaveValue("B-B");
    fireEvent.change(screen.getByLabelText("Nome della sezione"), { target: { value: "Taglio cucina" } });
    expect(screen.getByLabelText("Nome della sezione")).toHaveValue("Taglio cucina");
    fireEvent.change(screen.getByLabelText("Inclinazione (°)"), { target: { value: "35" } });
    fireEvent.change(screen.getByLabelText("Spostamento (cm)"), { target: { value: "70" } });
    const taglio = salva.mock.lastCall![0][1];
    expect(taglio.nome).toBe("Taglio cucina");
    const { p1, p2 } = taglio.taglio;
    expect(Math.atan2(p2.y-p1.y,p2.x-p1.x)*180/Math.PI).toBeCloseTo(35);
    expect(screen.getByLabelText("Spostamento (cm)")).toHaveValue(70);
    fireEvent.click(screen.getByRole("button", { name: "Inverti sguardo" }));
    expect(salva.mock.lastCall![0][1].taglio.inverti).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "A-A" }));
    await waitFor(() => expect(screen.getByLabelText("Nome della sezione")).toHaveValue("A-A"));
  });
  it("permette azimut libero e mostra quando il nord geografico manca", () => {
    render(<ProspettiDialog aperto onChiudi={() => {}} titolo="Casa" stato={stato} />);
    expect(screen.getByText(/Nord geografico non impostato/)).toBeVisible();
    fireEvent.click(screen.getByRole("radio", { name: "Direzione libera" }));
    fireEvent.change(screen.getByLabelText("Azimut dell'osservatore (°)"), { target: { value: "37" } });
    expect(screen.getByRole("img", { name: "Prospetto · azimut 37,0°" })).toBeVisible();
  });
});
