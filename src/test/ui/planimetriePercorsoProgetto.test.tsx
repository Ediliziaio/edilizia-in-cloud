import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, afterEach, it, vi } from "vitest";
import type { ComponentProps } from "react";
import { PercorsoProgetto } from "@/components/planimetrie/PercorsoProgetto";
import { piantaCollaudoConVariante } from "../fixtures/piantaCollaudo";
import { controlloPrimaDellUso } from "../../../shared/planimetrie/verificaDocumento";
afterEach(cleanup);
const documento = piantaCollaudoConVariante();
const verifica = controlloPrimaDellUso(documento, "computo");
function apri(props: Partial<ComponentProps<typeof PercorsoProgetto>> = {}) {
  const azione = vi.fn(),
    seleziona = vi.fn(),
    scegliVariante = vi.fn();
  render(
    <MemoryRouter>
      <PercorsoProgetto
        documento={documento}
        verifica={verifica}
        obiettivo="progetto"
        cambia={vi.fn()}
        azione={azione}
        modello
        costi
        media
        bozza={false}
        variante={false}
        nomeAmbito="Rilievo"
        piano="Terra"
        seleziona={seleziona}
        scegliVariante={scegliVariante}
        interni={[
          { id: "a", nome: "Bagno" },
          { id: "b", nome: "Bagno" },
        ]}
        {...props}
      />
    </MemoryRouter>,
  );
  return { azione, seleziona, scegliVariante };
}
it("con una variante sola la apre senza farla scegliere", () => {
  const { scegliVariante } = apri({ obiettivo: "costi" });
  expect(screen.queryByLabelText("Variante per il computo")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Passa a Variante A" }));
  expect(scegliVariante).toHaveBeenCalledWith("A");
  expect(screen.getByText("Computo metrico").closest("button")).toBeDisabled();
});
it("con più varianti chiede quale prima del computo", () => {
  const due = piantaCollaudoConVariante();
  const [a] = due.livelli[0].proposte;
  due.livelli[0].proposte.push({ ...structuredClone(a), id: "B", nome: "Variante B" });
  const { scegliVariante } = apri({ obiettivo: "costi", documento: due });
  fireEvent.change(screen.getByLabelText("Variante per il computo"), {
    target: { value: "B" },
  });
  expect(scegliVariante).toHaveBeenCalledWith("B");
  expect(screen.queryByRole("button", { name: /Passa a/ })).toBeNull();
  expect(screen.getByText("Computo metrico").closest("button")).toBeDisabled();
});
it("separa computo e confronto per piano", () => {
  const { azione } = apri({
    obiettivo: "costi",
    variante: true,
    confronto: "?livello=pt#prima-e-dopo",
  });
  fireEvent.click(screen.getByText("Computo metrico"));
  expect(azione).toHaveBeenCalledWith("computo");
  expect(
    screen.getByText("Confronta opere e costi del piano").closest("a"),
  ).toHaveAttribute("href", "/?livello=pt#prima-e-dopo");
});
it("distingue due bagni e sceglie il render per quello mancante", () => {
  const { azione, seleziona } = apri({
    obiettivo: "presentazione",
    locale: "b",
    render: { pronti: 1, attivi: 0 },
  });
  fireEvent.click(screen.getByText("Render della stanza"));
  expect(azione).toHaveBeenCalledWith("render");
  fireEvent.change(screen.getByLabelText("Ambiente per 3D e riprese"), {
    target: { value: "a" },
  });
  expect(seleziona).toHaveBeenCalledWith("a");
});
it("non offre azioni riservate senza permessi", () => {
  apri({ media: false, costi: false });
  for (const testo of [
    "Preventivare",
    "Presentare",
    "Computo metrico",
    "Video della casa",
  ])
    expect(screen.queryByText(testo)).toBeNull();
});
it("blocca i risultati obsoleti finché resta una bozza", () => {
  apri({ bozza: true, variante: true });
  for (const testo of [
    "Scegli i render",
    "Computo metrico",
    "Video della casa",
  ])
    expect(screen.getByText(testo).closest("button")).toBeDisabled();
});

it("distingue il computo modificabile del piano dal PDF della variante",()=>{
  const {azione}=apri({obiettivo:"costi",variante:true,computoPiano:"/computo?livello=pt"});
  expect(screen.getByRole("link",{name:"Apri computo del piano"})).toHaveAttribute("href","/computo?livello=pt");
  fireEvent.click(screen.getAllByRole("button",{name:"Computo PDF della variante"})[0]);
  expect(azione).toHaveBeenCalledWith("computo");
});
