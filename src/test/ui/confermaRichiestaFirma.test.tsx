import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { RichiediFirmaDialog } from "@/components/fea/RichiediFirmaDialog";

const invia = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useRichiediFirma", () => ({
  useRichiediFirma: () => ({ mutate: invia, isPending: false }),
}));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (key: string) => key }));

it("mostra il destinatario prima di inviare e conserva le correzioni", () => {
  render(<RichiediFirmaDialog open onOpenChange={vi.fn()} tipo_documento="sessione"
    documento_id="10000000-0000-4000-8000-000000000001"
    default_nome="Nome Prova" default_email="prima@example.invalid" />);
  fireEvent.click(screen.getByRole("button", { name: "Controlla i dati" }));
  expect(screen.getByText("prima@example.invalid")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Modifica" }));
  fireEvent.change(screen.getByLabelText(/Email firmatario/), { target: { value: "dopo@example.invalid" } });
  fireEvent.click(screen.getByRole("button", { name: "Controlla i dati" }));
  expect(screen.getByText("dopo@example.invalid")).toBeTruthy();
  expect(invia).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Invia richiesta firma" }));
  expect(invia).toHaveBeenCalledTimes(1);
  expect(invia.mock.calls[0][0].signer_email).toBe("dopo@example.invalid");
});
