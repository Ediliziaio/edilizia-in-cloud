import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SceltaSoluzioneArredi } from "@/components/planimetrie/SceltaSoluzioneArredi";
import { aPlanimetria, piantaVuota } from "@/components/planimetrie/editor/adattatore";
import { aggiungiStanzaDaMisure } from "@/components/planimetrie/editor/comandi";
import { validaPlanimetria, type Planimetria } from "../../../shared/planimetrie/modello";

const {mutateAsync}=vi.hoisted(()=>({mutateAsync:vi.fn()}));
vi.mock("@/lib/planimetrie/archivio",()=>({useSalvaVersionePlanimetria:()=>({mutateAsync})}));
vi.mock("@/lib/planimetrie/anteprimaScenarioArredi",()=>({anteprimaScenarioArredi:()=>Promise.resolve(new Blob(["png"]))}));

afterEach(()=>{cleanup();vi.clearAllMocks();});

it("applica solo dopo la scelta manuale e riprova una versione respinta senza alterare il documento di partenza",async()=>{
  vi.stubGlobal("URL",Object.assign(URL,{createObjectURL:vi.fn(()=>"blob:finta"),revokeObjectURL:vi.fn()}));
  const doc=aPlanimetria(aggiungiStanzaDaMisure(piantaVuota(),430,420,{nome:"Bagno",destinazione:"bagno"}).pianta);
  const livello=doc.livelli[0], id=livello.fatto.locali[0].id;
  livello.proposte=[{...structuredClone(livello.fatto),id:"A",nome:"Base"}];
  const copia=structuredClone(doc);
  mutateAsync.mockRejectedValueOnce(new Error("Versione già aggiornata")).mockResolvedValueOnce(8);
  const applicata=vi.fn();
  render(<SceltaSoluzioneArredi documento={doc} livelloId={livello.id} propostaId="A" localeId={id} versione={7} planimetriaId="test" modificabile onApplicata={applicata}/>);
  fireEvent.click(screen.getByRole("button",{name:"Visualizza le tre soluzioni"}));
  expect(await screen.findAllByRole("radio")).toHaveLength(3);
  expect(screen.getByRole("button",{name:"Applica come nuova variante"})).toBeDisabled();
  fireEvent.click(screen.getByRole("radio",{name:"Forme organiche · rovere e tessuto"}));
  expect(mutateAsync).not.toHaveBeenCalled();
  const button=screen.getByRole("button",{name:"Applica come nuova variante"});
  fireEvent.click(button); fireEvent.click(button);
  expect(await screen.findByRole("alert")).toHaveTextContent("Versione già aggiornata");
  expect(mutateAsync).toHaveBeenCalledTimes(1);
  expect(applicata).not.toHaveBeenCalled();
  fireEvent.click(button);
  await waitFor(()=>expect(applicata).toHaveBeenCalledWith("B",8));
  const input=mutateAsync.mock.lastCall![0] as {versioneAttesa: number; documento:Planimetria};
  expect(input.versioneAttesa).toBe(7);
  expect(input.documento.livelli[0].proposte).toHaveLength(2);
  expect(input.documento.livelli[0].proposte[0]).toEqual(copia.livelli[0].proposte[0]);
  expect(input.documento.livelli[0].proposte[1]).toMatchObject({id:"B",alternativaDi:"A"});
  expect(validaPlanimetria(input.documento).ok).toBe(true);
  expect(doc).toEqual(copia);
});

it("invalida scelta e anteprime quando cambia il documento anche a parità di versione",async()=>{
  let numero=0;
  const revoca=vi.fn();
  vi.stubGlobal("URL",Object.assign(URL,{createObjectURL:vi.fn(()=>`blob:anteprima-${++numero}`),revokeObjectURL:revoca}));
  const doc=aPlanimetria(aggiungiStanzaDaMisure(piantaVuota(),430,420,{nome:"Bagno",destinazione:"bagno"}).pianta);
  const livello=doc.livelli[0], id=livello.fatto.locali[0].id;
  livello.proposte=[{...structuredClone(livello.fatto),id:"A",nome:"Base"}];
  const props={livelloId:livello.id,propostaId:"A",localeId:id,versione:7,planimetriaId:"test",modificabile:true};
  const vista=render(<SceltaSoluzioneArredi documento={doc} {...props}/>);
  fireEvent.click(screen.getByRole("button",{name:"Visualizza le tre soluzioni"}));
  await waitFor(()=>expect(screen.getAllByRole("img")).toHaveLength(3));
  const prima=screen.getAllByRole("img").map(img=>img.getAttribute("src"));
  fireEvent.click(screen.getByRole("radio",{name:"Forme organiche · rovere e tessuto"}));
  expect(screen.getByRole("button",{name:"Applica come nuova variante"})).toBeEnabled();
  vista.rerender(<SceltaSoluzioneArredi documento={structuredClone(doc)} {...props}/>);
  expect(screen.getByRole("button",{name:"Applica come nuova variante"})).toBeDisabled();
  expect(screen.getAllByRole("radio").every(radio=>!(radio as HTMLInputElement).checked)).toBe(true);
  expect(screen.queryAllByRole("img")).toHaveLength(0);
  prima.forEach(url=>expect(revoca).toHaveBeenCalledWith(url));
  await waitFor(()=>expect(screen.getAllByRole("img")).toHaveLength(3));
  expect(screen.getAllByRole("img").map(img=>img.getAttribute("src"))).not.toEqual(prima);
  expect(mutateAsync).not.toHaveBeenCalled();
});
