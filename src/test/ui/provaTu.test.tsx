import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ProvaTu } from "@/components/guide/ProvaTu";
import { AssistenteVisivo } from "@/components/silvio/AssistenteVisivo";

afterEach(()=>{cleanup(); vi.restoreAllMocks(); sessionStorage.clear();});
const guida = {passi:["Scegli il cliente"], errori:[], faq:[], correlate:[]};
it("confronta 40 euro al giorno con il totale senza salvare",()=>{
  render(<ProvaTu id="costi-commessa-preparare-budget" guida={guida} foto={{}}/>);
  fireEvent.click(screen.getByText("Prova tu"));
  fireEvent.change(screen.getByLabelText("Importo €"),{target:{value:"40"}});
  expect(screen.getByText(/2 giorni × 40/)).toBeVisible();
  fireEvent.click(screen.getByText("Confronta le tariffe"));
  fireEvent.change(screen.getByRole("combobox"),{target:{value:"totale"}});
  expect(screen.getByText(/resta 40/)).toBeVisible();
});
it("aspetta la schermata, distingue errore e bersaglio e permette di ripetere",()=>{
  const vista = (foto:Record<number,string>)=><ProvaTu id="24" guida={{...guida,schermate:[[1,0.2,0.6]]}} foto={foto}/>;
  const {rerender}=render(vista({}));
  expect(screen.queryByText("Prova tu")).toBeNull();
  rerender(vista({0:"esempio.jpg"}));
  fireEvent.click(screen.getByText("Prova tu"));
  fireEvent.click(screen.getByRole("img"));
  expect(screen.getByText(/Riprova oppure/)).toBeVisible();
  fireEvent.click(screen.getByText("Mostrami dove"));
  fireEvent.click(screen.getByLabelText("Attiva il comando indicato"));
  expect(screen.getByText(/Hai trovato/)).toBeVisible();
  fireEvent.click(screen.getByText("Riprova"));
  expect(screen.getByText("Mostrami dove")).toBeVisible();
});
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
