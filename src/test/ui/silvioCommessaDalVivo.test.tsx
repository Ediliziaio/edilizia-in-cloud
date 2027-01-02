import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AssistenteVisivo } from "@/components/silvio/AssistenteVisivo";

afterEach(()=>{cleanup(); vi.restoreAllMocks(); sessionStorage.clear();});
it("Silvio aspetta una scelta effettiva e lascia finire la descrizione",async()=>{
  vi.spyOn(HTMLElement.prototype,"getBoundingClientRect").mockReturnValue(new DOMRect(10,20,110,50));
  sessionStorage.setItem("silvio-continua",String(Date.now()));
  render(<><div data-testid="cliente" data-silvio-passo="cliente" data-silvio-pronto="no"/>
    <div data-silvio-passo="cantiere"/><div data-silvio-passo="descrizione"><textarea/></div>
    <AssistenteVisivo pagina="/azienda/ordini/nuovo" disponibile /></>);
  const el=screen.getByTestId("cliente");
  fireEvent.click(el);
  expect(screen.getByRole("complementary")).toHaveTextContent("Scegli il cliente");
  await act(async()=>{el.dataset.silvioPronto="si";});
  expect(screen.getByRole("complementary")).toHaveTextContent("Verifica l’indirizzo");
  fireEvent.click(screen.getByText("Avanti"));
  const campo=screen.getByRole("textbox");
  fireEvent.input(campo,{target:{value:"Lavoro di prova"}});
  expect(screen.getByRole("complementary")).toHaveTextContent("Scrivi in poche parole");
  fireEvent.blur(campo);
  expect(screen.getByRole("complementary")).toHaveTextContent("Metti l’importo");
});

it("lascia libera la scelta del cliente e riprende la guida alla chiusura del menu", async () => {
  vi.spyOn(HTMLElement.prototype,"getBoundingClientRect").mockReturnValue(new DOMRect(10,20,110,50));
  render(<><div data-silvio-passo="cliente"><button role="combobox" aria-expanded="false">Cliente</button></div>
    <AssistenteVisivo pagina="/azienda/ordini/nuovo" avvio={Date.now()} disponibile /></>);
  const campo = screen.getByRole("combobox");
  expect(screen.getByText("Passo 1 di 6")).toBeVisible();
  await act(async () => { campo.setAttribute("aria-expanded","true"); });
  expect(screen.queryByRole("complementary")).toBeNull();
  fireEvent.keyDown(document,{key:"Escape"});
  await act(async () => { campo.setAttribute("aria-expanded","false"); });
  expect(screen.getByText("Passo 1 di 6")).toBeVisible();
});
