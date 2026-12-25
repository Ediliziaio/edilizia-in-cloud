import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ClipboardList } from "lucide-react";
import { MemoryRouter } from "react-router-dom";
import { Dato, FasciaNumeri, tonoDaClasse } from "@/components/shared/FasciaNumeri";
import { KpiMobili } from "@/components/mobile/FiltriMobile";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { NumeriSezione } from "@/components/orders/SezioneCommessa";

afterEach(cleanup);
const voce = (nome: string) => screen.getByText(nome).closest<HTMLElement>(".dato")!;

describe("La fascia dei numeri", () => {
  it("ogni riepilogo passa dalla stessa fascia e dalla stessa voce", () => {
    const { container } = render(<MemoryRouter>
      <OperationalSummary label="Uno" title="Uno" icon={ClipboardList}><OperationalSummaryMetric label="Primo" value={1} /></OperationalSummary>
      <NumeriPagina numeri={[{ nome: "Secondo", valore: 2 }]} />
      <KpiMobili voci={[{ label: "Terzo", valore: 3 }]} />
      <NumeriSezione etichetta="Quattro" voci={[{ nome: "Quarto", valore: 4 }]} />
    </MemoryRouter>);
    expect(container.querySelectorAll(".fascia-dati")).toHaveLength(4);
    for (const nome of ["Primo", "Secondo", "Terzo", "Quarto"]) expect(voce(nome).parentElement).toHaveClass("fascia-dati-voci");
  });

  it("il nome accorciato resta leggibile intero, con la spiegazione", () => {
    render(<FasciaNumeri><Dato nome="Costi servizi · mese" valore="57,21 €" spiega="Esclusa l'IVA" /></FasciaNumeri>);
    expect(voce("Costi servizi · mese")).toHaveAttribute("title", "Costi servizi · mese · Esclusa l'IVA");
  });

  it("arancio e rosso solo se c'è qualcosa da guardare: uno zero resta blu", () => {
    render(<FasciaNumeri>
      <Dato nome="Scaduti" valore={0} tono="urgente" /><Dato nome="Da pagare" valore="0,00 €" tono="fare" />
      <Dato nome="In ritardo" valore={2} tono="urgente" /><Dato nome="In arrivo" valore={5} tono="urgente" inAttesa />
    </FasciaNumeri>);
    expect(voce("Scaduti")).not.toHaveAttribute("data-tono");
    expect(voce("Da pagare")).not.toHaveAttribute("data-tono");
    expect(voce("In ritardo")).toHaveAttribute("data-tono", "urgente");
    expect(voce("In arrivo")).not.toHaveAttribute("data-tono");
    expect(screen.queryByText("5")).toBeNull();
    expect(tonoDaClasse("text-red-700")).toBe("urgente");
    expect(tonoDaClasse("text-amber-600")).toBe("fare");
    expect(tonoDaClasse("text-emerald-600")).toBeUndefined();
  });

  it("una voce che filtra è un pulsante col suo stato, una che porta altrove è un collegamento", () => {
    const click = vi.fn();
    render(<MemoryRouter><FasciaNumeri><Dato nome="Aperte" valore={7} attivo onClick={click} /><Dato nome="Fatture" valore={3} to="/fatture" /></FasciaNumeri></MemoryRouter>);
    const filtro = screen.getByRole("button", { name: "Aperte 7", pressed: true });
    fireEvent.click(filtro);
    expect(click).toHaveBeenCalledOnce();
    expect(screen.getByRole("link", { name: /Fatture/ })).toHaveAttribute("href", "/fatture");
  });
});
