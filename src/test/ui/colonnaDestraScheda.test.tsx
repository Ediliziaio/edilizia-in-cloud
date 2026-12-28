/** La colonna destra delle schede si chiude a ogni larghezza da computer, senza perdere quello che si scrive nel diario. */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { HardHat, Mail } from "lucide-react";
import { afterEach, describe, expect, it } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ColonneScheda } from "@/components/clients/ColonneScheda";

function Prova() {
  const [aperto, setAperto] = useState(true);
  const [attiva, setAttiva] = useState("ordini");
  return (
    <TooltipProvider>
      <ColonneScheda sezioni={[{ key: "ordini", icona: HardHat, label: "Commesse", conteggio: 2 }, { key: "email", icona: Mail, label: "Email" }]}
        attiva={attiva} onCambia={setAttiva} aperto={aperto} onAperto={setAperto}
        anagrafica={<p>Dati</p>} diario={<textarea aria-label="Nota" />}>
        <p>Sezione {attiva}</p>
      </ColonneScheda>
    </TooltipProvider>
  );
}
const largo = (px: number) => { Object.defineProperty(window, "innerWidth", { configurable: true, value: px }); };
afterEach(() => { cleanup(); largo(1024); });

describe.each([1280, 1600])("la colonna destra a %i px", (px) => {
  it("si chiude, lascia il diario con quello che si stava scrivendo e si riapre sulla sezione scelta", () => {
    largo(px);
    render(<Prova />);
    expect(screen.getByText("Sezione ordini")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Nota"), { target: { value: "a metà" } });
    fireEvent.click(screen.getByRole("button", { name: "Chiudi la colonna" }));
    expect(screen.queryByText(/Sezione/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Chiudi la colonna" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Nota")).toHaveValue("a metà");
    expect(screen.getByLabelText("Nota").closest(".hidden")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Email" }));
    expect(screen.getByText("Sezione email")).toBeInTheDocument();
    expect(screen.getByLabelText("Nota")).toHaveValue("a metà");
  });
});

it("da telefono non c'è niente da chiudere", () => {
  largo(400);
  render(<Prova />);
  expect(screen.queryByRole("button", { name: "Chiudi la colonna" })).not.toBeInTheDocument();
});
