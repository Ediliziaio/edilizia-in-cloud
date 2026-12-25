import { changeFormControl } from "@/test/helpers/changeFormControl";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CostoLavorazioneEditor } from "@/components/settings/CostoLavorazioneEditor";
import { leggiCostoLavorazione } from "@/lib/tariffe/costoLavorazione";
afterEach(cleanup);
const ufficiale = { provincia: "Milano", anno: 2026, costi: { comune: 28.76, specializzato: 34.52 } };
function Editor({ unita = "pz", confronto = false, senzaProvincia = false }: { unita?: string; confronto?: boolean; senzaProvincia?: boolean }) {
  const [value, setValue] = useState(leggiCostoLavorazione(null));
  const [manuale, setManuale] = useState("80");
  return <CostoLavorazioneEditor value={value} onChange={setValue} costoManuale={manuale} onCostoManuale={setManuale} unita={unita} costoUfficiale={confronto ? ufficiale : null} mancaProvincia={senzaProvincia} dipendenti={[{ id: "1", first_name: "Operatore", last_name: "Demo", costo_orario: 30 }]} />;
}
describe("Scelta del costo di esecuzione", () => {
  it("calcola e conserva i due scenari quando si cambia modalità", () => {
    render(<Editor />);
    fireEvent.click(screen.getByRole("button", { name: "Squadra interna" }));
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi operatore / qualifica" }));
    changeFormControl(screen.getByLabelText("Numero operatori 1"), { target: { value: "2" } });
    changeFormControl(screen.getByLabelText("Ore per operatore 1"), { target: { value: "3" } });
    changeFormControl(screen.getByLabelText("Costo orario operatore 1"), { target: { value: "25" } });
    expect(screen.getByRole("status")).toHaveTextContent("150,00");
    fireEvent.click(screen.getByRole("button", { name: "Confronta le altre modalità" }));
    changeFormControl(screen.getByLabelText("Costo subappalto"), { target: { value: "120" } });
    fireEvent.click(screen.getByRole("button", { name: "Subappalto" }));
    expect(screen.getByRole("status")).toHaveTextContent("120,00");
    fireEvent.click(screen.getByRole("button", { name: "Squadra interna" }));
    expect(screen.getByRole("status")).toHaveTextContent("150,00");
    fireEvent.click(screen.getByRole("button", { name: "Costo diretto" }));
    expect(screen.getByRole("status")).toHaveTextContent("80,00");
  });
  it("copia solo il costo orario scelto dall'anagrafica", () => {
    render(<Editor />);
    fireEvent.click(screen.getByRole("button", { name: "Squadra interna" }));
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi operatore / qualifica" }));
    changeFormControl(screen.getByLabelText("Dipendente per operatore 1"), { target: { value: "1" } });
    expect(screen.getByLabelText("Nome operatore 1")).toHaveValue("Operatore Demo");
    expect(screen.getByLabelText("Costo orario operatore 1")).toHaveValue("30");
    expect(screen.getByRole("status")).toHaveTextContent("Completa i dati");
  });
  it("mostra il costo ufficiale, avvisa se si è sotto e lo copia con un tocco", () => {
    render(<Editor confronto />);
    expect(screen.queryByText(/Costo ufficiale a Milano/)).toBeNull(); // 80 € al pezzo non sono un costo orario
    fireEvent.click(screen.getByRole("button", { name: "Squadra interna" }));
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi operatore / qualifica" }));
    changeFormControl(screen.getByLabelText("Costo orario operatore 1"), { target: { value: "20" } });
    expect(screen.getByRole("note")).toHaveTextContent("8,76");
    fireEvent.click(screen.getByRole("button", { name: /^Operaio specializzato/ }));
    expect(screen.getByLabelText("Costo orario operatore 1")).toHaveValue("34,52");
    expect(screen.getByLabelText("Nome operatore 1")).toHaveValue("Operaio specializzato");
    expect(screen.queryByRole("note")).toBeNull();
  });
  it("sulle voci a ore confronta anche il costo diretto", () => {
    render(<Editor confronto unita="h" />);
    fireEvent.click(screen.getByRole("button", { name: /^Operaio comune/ }));
    expect(screen.getByLabelText("Costo diretto")).toHaveValue("28,76");
  });
  it("senza provincia dice dove inserirla, e solo dove il confronto servirebbe", () => {
    render(<Editor senzaProvincia />);
    expect(screen.queryByRole("link")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Squadra interna" }));
    const collegamento = screen.getByRole("link", { name: "Inseriscila nel profilo" });
    expect(collegamento).toHaveAttribute("href", "/azienda/impostazioni/profilo");
    expect(collegamento).toHaveAttribute("target", "_blank");
  });
});
