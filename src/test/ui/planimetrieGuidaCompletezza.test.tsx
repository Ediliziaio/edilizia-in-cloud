import { fireEvent, render, screen, within, cleanup } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import esempio from "../../../shared/planimetrie/esempi/bilocale.json";
import type { Planimetria } from "../../../shared/planimetrie/modello";
import { distanza } from "../../../shared/planimetrie/geometria";
import { RilievoGuidatoDialog } from "@/components/planimetrie/editor/RilievoGuidatoDialog";
import { CompletezzaPiantaDialog } from "@/components/planimetrie/editor/CompletezzaPiantaDialog";

afterEach(cleanup);
it("richiede la conferma dopo due quote coerenti e non applica misure discordanti", () => {
  const doc = structuredClone(esempio) as unknown as Planimetria;
  const piano = doc.livelli[0], applica = vi.fn();
  render(<RilievoGuidatoDialog documento={doc} livelloId={piano.id} onChiudi={() => {}} onApplica={applica}/>);
  const conferma=screen.getByRole("button",{name:"Applica scala verificata"});
  expect(conferma).toBeDisabled();
  const metri = piano.fatto.muri.slice(0,2).map(m => distanza(m.p1,m.p2)/100);
  fireEvent.change(screen.getByLabelText("Misura rilevata 1"),{target:{value:String(metri[0])}});
  fireEvent.change(screen.getByLabelText("Misura rilevata 2"),{target:{value:String(metri[1]*1.3)}});
  expect(conferma).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Misura rilevata 2"),{target:{value:String(metri[1])}});
  expect(conferma).toBeEnabled();
  expect(applica).not.toHaveBeenCalled();
  fireEvent.click(conferma);
  expect(applica).toHaveBeenCalledTimes(1);
});
it("porta dalla lista al locale giusto e mostra le dotazioni opzionali solo su richiesta", () => {
  const doc=structuredClone(esempio) as unknown as Planimetria;
  const l=doc.livelli[0]; l.proposte=[{...structuredClone(l.fatto),elementi:[],id:"A",nome:"Progetto"}];
  const vai=vi.fn();
  render(<CompletezzaPiantaDialog documento={doc} livelloId={l.id} propostaId="A" solaLettura={false} onChiudi={()=>{}} onVai={vai}/>);
  expect(screen.queryByText(/Ricarica auto/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("checkbox",{name:"Mostra dotazioni opzionali"}));
  expect(screen.getByText(/Ricarica auto/)).toBeInTheDocument();
  const bagno=l.fatto.locali.find(c=>c.destinazione==="bagno")!;
  const wc=screen.getByText("WC · Da completare").closest("div")!.parentElement!;
  fireEvent.click(within(wc).getByRole("button",{name:"Vai alla stanza"}));
  expect(vai).toHaveBeenCalledWith(expect.objectContaining({localeId:bagno.id,tipo:"wc"}));
});
