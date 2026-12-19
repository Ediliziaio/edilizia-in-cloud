/**
 * Intervento che non è un cantiere (29/11/2026): assistenza, ritiro, acquisto,
 * sopralluogo. Prima i pulsanti creavano un titolo e basta; qui si controlla
 * che dove, quando, note e persone arrivino davvero nell'intervento.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NuovoInterventoLibero, type GenereLibero } from "@/components/programmazione/NuovoInterventoLibero";

vi.mock("@/components/shared/CampoIndirizzo", () => ({
  CampoIndirizzo: ({ id, value, onChange }: { id?: string; value: string; onChange: (t: string) => void }) => (
    <input id={id} aria-label="Dove si va" value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));

const vista = (genere: GenereLibero, testo = "Ritirare la guaina da Brico") => {
  cleanup();
  const onAggiungi = vi.fn();
  render(<NuovoInterventoLibero genere={genere} testo={testo} onAggiungi={onAggiungi} onIndietro={vi.fn()} />);
  return onAggiungi;
};

afterEach(cleanup);

describe("NuovoInterventoLibero", () => {
  it("parte dal testo già scritto e dal tipo scelto nel popover", () => {
    vista("ritiro");
    expect(screen.getByLabelText("Cosa fare")).toHaveValue("Ritirare la guaina da Brico");
    expect(screen.getByRole("button", { name: /Ritiro in magazzino/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("porta nell'intervento la via, l'ora, le note e quante persone servono", () => {
    const onAggiungi = vista("ritiro");
    fireEvent.change(screen.getByLabelText("Dove si va"), { target: { value: "Viale Cremona 100, Pavia" } });
    fireEvent.change(screen.getByLabelText("Ora d'inizio"), { target: { value: "07:30" } });
    fireEvent.change(screen.getByLabelText("Ora di fine"), { target: { value: "08:15" } });
    fireEvent.change(screen.getByLabelText("Cosa sapere"), { target: { value: "Chiedere di Luca" } });
    fireEvent.change(screen.getByLabelText("Persone necessarie"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi alla giornata" }));
    expect(onAggiungi).toHaveBeenCalledWith("commissione", "Ritirare la guaina da Brico", expect.objectContaining({
      indirizzo: "Viale Cremona 100, Pavia", inizio: "07:30", fine: "08:15", momento: null,
      note: "Chiedere di Luca", servono: 2,
    }));
  });

  it("«dopo il cantiere» resta senza orario, e un orario toglie il momento", () => {
    const onAggiungi = vista("acquisto");
    fireEvent.click(screen.getByRole("button", { name: "Dopo il cantiere" }));
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi alla giornata" }));
    expect(onAggiungi).toHaveBeenCalledWith("commissione", expect.any(String), expect.objectContaining({ inizio: null, momento: "dopo" }));

    fireEvent.change(screen.getByLabelText("Ora d'inizio"), { target: { value: "17:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi alla giornata" }));
    expect(onAggiungi).toHaveBeenLastCalledWith("commissione", expect.any(String), expect.objectContaining({ inizio: "17:00", momento: null }));
  });

  it("ogni genere porta il tipo giusto: il sopralluogo non è «altro»", () => {
    for (const [genere, tipo] of [["assistenza", "manutenzione"], ["sopralluogo", "sopralluogo"], ["altro", "altro"]] as const) {
      const onAggiungi = vista(genere, "");
      fireEvent.click(screen.getByRole("button", { name: "Aggiungi alla giornata" }));
      expect(onAggiungi.mock.calls[0][0], genere).toBe(tipo);
    }
  });

  it("senza titolo usa il nome del tipo, così la scheda non nasce senza nome", () => {
    const onAggiungi = vista("assistenza", "");
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi alla giornata" }));
    expect(onAggiungi.mock.calls[0][1]).toBe("Assistenza");
  });

  it("si può cambiare tipo dentro il modulo, senza tornare indietro", () => {
    const onAggiungi = vista("ritiro");
    fireEvent.click(screen.getByRole("button", { name: /Assistenza o manutenzione/ }));
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi alla giornata" }));
    expect(onAggiungi.mock.calls[0][0]).toBe("manutenzione");
  });
});
