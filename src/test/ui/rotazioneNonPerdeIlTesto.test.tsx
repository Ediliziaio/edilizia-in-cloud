/**
 * Girare il telefono (o aprire un pieghevole) passa dalla testata da telefono a quella da computer: la pagina sotto deve
 * restare la stessa. Il 01/01/2027 nel profilo azienda il modulo si rifaceva da capo e si perdeva ciò che si era scritto.
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Users } from "lucide-react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { TestataConSezioni } from "@/components/orders/TestataScheda";
import { BarraGruppo } from "@/components/impostazioni/BarraImpostazioni";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { useIsMobile } from "@/hooks/use-mobile";

const larga = window.innerWidth;
const gira = (w: number) => act(() => { Object.defineProperty(window, "innerWidth", { value: w, configurable: true }); window.dispatchEvent(new Event("resize")); });
afterEach(() => gira(larga));

function Gruppo() {
  const telefono = useIsMobile();
  return <BarraGruppo label="Schede" nascosta={telefono} voci={[{ to: "/a", label: "A", attiva: true }, { to: "/b", label: "B", attiva: false }]}><input aria-label="Nome" defaultValue="" /></BarraGruppo>;
}

const casi = {
  "testata di una pagina": <TestataConSezioni pagina titolo="Profilo"><input aria-label="Nome" defaultValue="" /></TestataConSezioni>,
  "testata con le sezioni": <TestataConSezioni titolo="Rapportini" sezioni={<span>Sezioni</span>}><input aria-label="Nome" defaultValue="" /></TestataConSezioni>,
  "pagina dell'area azienda": <PaginaAzienda titolo="Clienti" icona={Users}><input aria-label="Nome" defaultValue="" /></PaginaAzienda>,
  "pagina di un gruppo delle impostazioni": <TestataConSezioni pagina titolo="Listino"><Gruppo /></TestataConSezioni>,
};

describe("girando il telefono il testo scritto resta", () => {
  it.each(Object.entries(casi))("%s", (_, pagina) => {
    gira(390);
    render(<MemoryRouter>{pagina}</MemoryRouter>);
    const campo = screen.getByLabelText("Nome");
    fireEvent.change(campo, { target: { value: "scritto a metà" } });
    for (const w of [844, 390, 1180, 390]) {
      gira(w);
      expect(screen.getByLabelText("Nome")).toBe(campo);
      expect(campo).toHaveValue("scritto a metà");
    }
  });
});
