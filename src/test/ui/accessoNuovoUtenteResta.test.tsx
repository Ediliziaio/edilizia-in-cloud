import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CreateUserWizard } from "@/components/users/CreateUserWizard";
import { dimenticaAccesso } from "@/lib/utenti/accessoAppenaCreato";

/**
 * Un utente nuovo alza la revisione degli accessi e `CommercialAccessBoundary` ricrea la pagina: la password, che si
 * vede una volta sola, spariva con la finestra (27/12/2026). Qui si ricrea davvero il componente, come fa il confine.
 */
let risolvi: (esito: { temporaryPassword?: string }) => void = () => {};

function Pagina({ chiave }: { chiave: string }) {
  const [aperta, setAperta] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setAperta(true)}>apri</button>
      <CreateUserWizard
        open={aperta}
        onOpenChange={setAperta}
        chiaveAccesso={chiave}
        onSubmit={() => new Promise((ok) => { risolvi = ok; })}
      />
    </>
  );
}

function Confine({ chiave }: { chiave: string }) {
  const [epoca, setEpoca] = useState(0);
  return (
    <>
      <button type="button" data-testid="ricrea" onClick={() => setEpoca((n) => n + 1)} />
      <Pagina key={epoca} chiave={chiave} />
    </>
  );
}

const ricrea = () => fireEvent.click(screen.getByTestId("ricrea"));

const compilaECrea = async () => {
  fireEvent.click(screen.getByText("apri"));
  fireEvent.change(screen.getByPlaceholderText("Mario"), { target: { value: "Anna" } });
  fireEvent.change(screen.getByPlaceholderText("Rossi"), { target: { value: "Prova" } });
  fireEvent.change(screen.getByPlaceholderText("mario.rossi@azienda.it"), { target: { value: "anna@demo.invalid" } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /crea utente/i })); });
};

afterEach(() => { cleanup(); act(() => dimenticaAccesso()); });

describe("la password del nuovo utente", () => {
  it("resta a schermo se la pagina si ricrea dopo la creazione", async () => {
    render(<Confine chiave="az:io" />);
    await compilaECrea();
    await act(async () => risolvi({ temporaryPassword: "Segreta-1" }));
    expect(screen.getByText("Segreta-1")).toBeInTheDocument();
    ricrea();
    expect(screen.getByText("Segreta-1")).toBeInTheDocument();
    expect(screen.getByText("Anna Prova può entrare.")).toBeInTheDocument();
    expect(screen.getByText("anna@demo.invalid")).toBeInTheDocument();
  });

  it("compare anche se la pagina si ricrea mentre la creazione è in corso", async () => {
    render(<Confine chiave="az:io" />);
    await compilaECrea();
    ricrea();
    expect(screen.queryByText("Segreta-2")).toBeNull();
    await act(async () => risolvi({ temporaryPassword: "Segreta-2" }));
    expect(screen.getByText("Segreta-2")).toBeInTheDocument();
  });

  it("dopo «Chiudi» non torna, e un'altra persona non la vede", async () => {
    const vista = render(<Confine chiave="az:io" />);
    await compilaECrea();
    await act(async () => risolvi({ temporaryPassword: "Segreta-3" }));
    vista.rerender(<Confine chiave="az:altra-persona" />);
    expect(screen.queryByText("Segreta-3")).toBeNull();
    vista.rerender(<Confine chiave="az:io" />);
    fireEvent.click(screen.getAllByRole("button", { name: "Chiudi" })[0]);
    await waitFor(() => expect(screen.queryByText("Segreta-3")).toBeNull());
    ricrea();
    expect(screen.queryByText("Segreta-3")).toBeNull();
  });
});
