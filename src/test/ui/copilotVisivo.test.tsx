import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { bersaglio } from "@/lib/silvio/bersaglio";
import { AssistenteVisivo } from "@/components/silvio/AssistenteVisivo";

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const pagina = "/azienda/ordini/nuovo";
function paginaTest(avvio?: number) {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(10,20,110,50));
  return render(<><div data-silvio-passo="cliente"><input required /></div>
    <div data-silvio-passo="cantiere" /><AssistenteVisivo pagina={pagina} avvio={avvio} /></>);
}
it("non segue controlli disabilitati, nascosti o privi di marcatore", () => {
  paginaTest();
  const el=bersaglio("cliente")!;
  el.setAttribute("inert","");
  expect(bersaglio("cliente")).toBeUndefined();
  el.removeAttribute("inert");
  el.setAttribute("aria-disabled","true");
  expect(bersaglio("cliente")).toBeUndefined();
  expect(bersaglio("input")).toBeUndefined();
});
it("passi e uscita da tastiera senza scrivere nel modulo", () => {
  paginaTest(Date.now());
  expect(screen.getByText(/Scegli il cliente/)).toBeTruthy();
  fireEvent.click(screen.getByText("Avanti"));
  expect(screen.getByText(/Verifica l’indirizzo/)).toBeTruthy();
  fireEvent.keyDown(document,{key:"Escape"});
  expect(screen.queryByRole("complementary")).toBeNull();
  expect(screen.getByRole("textbox")).toHaveValue("");
});
it("non riparte dalla cronologia scaduta", () => {
  paginaTest(Date.now()-11000);
  expect(screen.queryByRole("complementary")).toBeNull();
});
it("nessun suggerimento automatico dopo errori di compilazione", () => {
  const ora = vi.spyOn(Date,"now").mockReturnValue(100000);
  paginaTest();
  const input = screen.getByRole("textbox");
  fireEvent.invalid(input);
  ora.mockReturnValue(102000);
  fireEvent.invalid(input);
  expect(screen.queryByText("Serve aiuto con i campi?")).toBeNull();
  expect(screen.queryByRole("complementary")).toBeNull();
});
it("voce su richiesta, si ferma dopo un solo comando", () => {
  const start = vi.fn(), abort = vi.fn();
  let parola: (s: string) => void = () => undefined;
  class Voce {
    start=start;
    abort=abort;
    onresult = vi.fn();
    constructor(){ parola=s=>this.onresult({results:[[{transcript:s}]]}); }
  }
  vi.stubGlobal("SpeechRecognition",Voce);
  paginaTest(Date.now());
  expect(start).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Ascolta un comando"));
  expect(start).toHaveBeenCalledOnce();
  fireEvent.click(Object.assign(document.createElement("button"),{onclick:()=>parola("Avanti.")}));
  expect(screen.getByText(/Verifica l’indirizzo/)).toBeTruthy();
  expect(abort).toHaveBeenCalledOnce();
});

it.each(["azienda/magazzino","admin/aziende","campo/calendario","cliente/ordini","tecnico/agenda","partner","produttore","dipendente","commercialista"])("percorso locale su /%s con campi privati e cambio della pagina",async area=>{
  const {areaAssistita}=await import("@/lib/silvio/controlliPagina");
  expect(areaAssistita("/"+area)).toBe(true);
  vi.spyOn(HTMLElement.prototype,"getBoundingClientRect").mockReturnValue(new DOMRect(10,20,110,50));
  render(<><main><input type="password"/><h1>Titolo privato</h1>
    <div hidden><select /></div><button disabled>Privato</button>
    <input type="search" defaultValue="Dato personale"/>
    <form><input type="text"/><input type="password"/></form>
    <button type="submit">Salva</button></main>
    <AssistenteVisivo pagina={"/"+area} disponibile /></>);
  fireEvent.click(screen.getByRole("button",{name:"Guida interattiva"}));
  expect(screen.queryByRole("complementary")).toBeNull();
  fireEvent.click(screen.getByText(/Cerca nell’elenco/));
  const pannello=screen.getByRole("complementary");
  expect(pannello.textContent).toContain("1/1");
  expect(pannello.textContent).not.toContain("Titolo privato");
  expect(pannello.textContent).toContain("Cerca");
  expect(pannello.textContent).not.toContain("Dato personale");

  fireEvent.keyDown(document,{key:"Escape"});
  expect(screen.queryByRole("complementary")).toBeNull();
});
it("esclude contenuti pubblici, credenziali, guide e video",async()=>{
 const {areaAssistita}=await import("@/lib/silvio/controlliPagina");
 for(const path of ["/","/azienda/guide","/azienda/%76ideo","/admin/2fa","/login","/azienda/password","/admin-login","/campofalso","/azienda/%zz"])
  expect(areaAssistita(path)).toBe(false);
});

it("passa dal cursore al pannello aziendale senza eseguire azioni sulla pagina", () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(10,20,110,50));
  const apri = vi.fn();
  const azione = vi.fn();
  render(<><button data-silvio-passo="cliente" onClick={azione}>Cliente</button>
    <AssistenteVisivo pagina={pagina} disponibile guide={<button onClick={apri}>Guide</button>} /></>);
  fireEvent.click(screen.getByRole("button", {name: "Guida interattiva"}));
  fireEvent.click(screen.getByText("Compilare la commessa"));
  expect(screen.getByText(/Scegli il cliente/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", {name: "Guide"}));
  expect(apri).toHaveBeenCalledTimes(1);
  expect(azione).not.toHaveBeenCalled();
  expect(screen.queryByLabelText("Silvio passo per passo")).toBeNull();
});

it("distingue due aperture successive senza esporre parametri della pagina", () => {
  const {rerender} = render(<AssistenteVisivo disponibile pagina="/azienda/clienti" ricerca="?q=riservato" navigazione="prima" />);
  const pulsante = () => screen.getByRole("button",{name:"Guida interattiva"}).closest("[data-silvio-navigazione]");
  expect(pulsante()).toHaveAttribute("data-silvio-navigazione","prima");
  expect(pulsante()?.outerHTML).not.toContain("riservato");
  rerender(<AssistenteVisivo disponibile pagina="/azienda/magazzino" navigazione="seconda" />);
  expect(pulsante()).toHaveAttribute("data-silvio-navigazione","seconda");
});

it("colloca il comando nella testata, senza sovrapporre un riquadro alla lista", () => {
  const sede = document.createElement("div");
  sede.dataset.silvioTestata = "";
  document.body.appendChild(sede);
  try {
    const vista = render(<AssistenteVisivo disponibile testata={sede} guide={<button>Guide</button>} pagina="/azienda/ordini" />);
    const bottone = screen.getByRole("button", {name:"Guida interattiva"});
    expect(sede).toContainElement(bottone);
    expect(bottone.closest("[data-silvio-ui]")).not.toHaveClass("fixed");
    expect(screen.queryByRole("button",{name:"Guide"})).toBeNull();
    vista.unmount();
  } finally { sede.remove(); }
});

it.each([
  ["/azienda/planimetrie/123/modifica", "planimetria"],
  ["/azienda/sopralluoghi/123/firma", "firma"],
])("sposta il cursore nell’editor di %s e lo ripristina alla chiusura", async (pagina, sede) => {
  const vista = render(<AssistenteVisivo disponibile pagina={pagina} />);
  const pulsante = () => screen.getByRole("button", { name: "Guida interattiva" });
  expect(vista.container).toContainElement(pulsante());
  const editor = document.createElement("div");
  editor.dataset.silvioEditor = sede;
  document.body.appendChild(editor);
  try {
    await waitFor(() => expect(editor).toContainElement(pulsante()));
  } finally { editor.remove(); }
  await waitFor(() => expect(vista.container).toContainElement(pulsante()));
  vista.unmount();
});

it("porta al primo errore visibile senza toccare password o inviare moduli", async () => {
  const invia = vi.fn();
  const scorri = vi.fn();
  vi.spyOn(HTMLElement.prototype,"getBoundingClientRect").mockReturnValue(new DOMRect(10,20,110,50));
  render(<><main><form onSubmit={invia}><input type="password" aria-invalid="true" />
    <input data-silvio-passo="cliente" aria-invalid="true" aria-label="Ragione sociale" />
  </form></main><AssistenteVisivo disponibile pagina={pagina} /></>);
  const campo = screen.getByLabelText("Ragione sociale");
  Object.defineProperty(campo,"getClientRects",{value:()=>[new DOMRect(0,0,110,50)]});
  campo.scrollIntoView = scorri;
  fireEvent.click(screen.getByRole("button",{name:"Guida interattiva"}));
  fireEvent.click(screen.getByText("Compilare la commessa"));
  fireEvent.click(await screen.findByRole("button",{name:/Vai al primo campo/}));
  expect(campo).toHaveFocus();
  expect(invia).not.toHaveBeenCalled();
});

it("esplora più controlli, attende il filtro valido e non invia il modulo", async () => {
  vi.spyOn(HTMLElement.prototype,"getBoundingClientRect").mockReturnValue(new DOMRect(12,40,120,40));
  const invia = vi.fn();
  render(<><main><h1>Fornitori</h1><form onSubmit={invia}>
    <select required aria-label="Filtra per categoria"><option value="">Tutte</option><option value="1">Servizi</option></select>
    <input type="search" /><button type="submit">Conferma</button>
  </form></main><AssistenteVisivo pagina="/azienda/fornitori" disponibile /></>);
  fireEvent.click(screen.getByRole("button",{name:"Guida interattiva"}));
  fireEvent.click(screen.getByRole("button",{name:/Esplora la pagina/}));
  expect(screen.getByText("Passo 1 di 3")).toBeTruthy();
  fireEvent.click(screen.getByText("Avanti"));
  expect(screen.getByText(/categoria merceologica/)).toBeTruthy();
  fireEvent.change(screen.getByRole("combobox"),{target:{value:""}});
  expect(screen.getByText("Passo 2 di 3")).toBeTruthy();
  fireEvent.change(screen.getByRole("combobox"),{target:{value:"1"}});
  expect(screen.getByText("Passo 3 di 3")).toBeTruthy();
  fireEvent.click(screen.getByText("Fine"));
  expect(invia).not.toHaveBeenCalled();
  expect(document.querySelector("[data-silvio-luce]")).toBeNull();
});

it("attende il caricamento richiesto dalla guida e riaggancia il controllo sostituito", async () => {
  vi.spyOn(HTMLElement.prototype,"getBoundingClientRect").mockReturnValue(new DOMRect(12,40,120,40));
  const vista = (id:number) => <><main>{!!id && <input key={id} type="search" />}</main><AssistenteVisivo pagina="/azienda/clienti" disponibile daGuida /></>;
  const {rerender}=render(vista(0));
  expect(screen.getByText(/Cerco i comandi/)).toBeTruthy();
  rerender(vista(1));
  await screen.findByText("Passo 1 di 1");
  rerender(vista(2));
  fireEvent.scroll(document);
  expect(document.querySelector("[data-silvio-luce]")).toBeTruthy();
  fireEvent.keyDown(document,{key:"Escape"});
  expect(screen.queryByRole("complementary")).toBeNull();
});

it("il pulsante della guida del rapportino usa la testata anche se compare dopo il caricamento", async () => {
  render(<><main><h1>Rapportino</h1></main><AssistenteVisivo disponibile pagina="/campo/lavoro/demo/rapportino" /></>);
  const testata = document.createElement("div");
  testata.dataset.silvioEditor = "rapportino";
  document.querySelector("main")!.append(testata);
  await waitFor(() => expect(testata).toContainElement(screen.getByRole("button", {name:"Guida interattiva"})));
});
