import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { nuovaPlanimetria } from "../../../shared/planimetrie/modello";
import { RicostruzioneTavolaDialog } from "@/components/planimetrie/RicostruzioneTavolaDialog";
afterEach(cleanup);
it("non applica senza selezione e conferma; mostra un’evidenza da rivedere e l’anteprima indicativa",()=>{
 const doc=nuovaPlanimetria(), p=doc.livelli[0];
 p.ricalco={percorso:"azienda/ricalco/tavola.png",x:0,y:0,larghezzaCm:1000,proporzione:1,opacita:.7,calibrata:false};
 p.letturaAssistita={percorso:p.ricalco.percorso,elementi:[{id:"m1",tipo:"muro",stato:"da_verificare",zona:{x:.1,y:.1,larghezza:.6,altezza:.02},tratto:{da:{x:.1,y:.1},a:{x:.7,y:.1},spessore:.02}}]};
 const applica=vi.fn();render(<RicostruzioneTavolaDialog documento={doc} livelloId={p.id} scalaIndicativa onClose={()=>{}} onApplica={applica}/>);
 const button=screen.getByRole("button",{name:"Applica anteprima alla bozza"});expect(button).toBeDisabled();
 fireEvent.click(screen.getByRole("button",{name:"Seleziona elementi interni"}));
 expect(applica).not.toHaveBeenCalled();expect(button).toBeEnabled();expect(screen.getByText(/Scala indicativa: il disegno/)).toBeInTheDocument();
 fireEvent.click(button);expect(applica).toHaveBeenCalledTimes(1);expect(applica.mock.calls[0][0].applicati).toEqual(["m1"]);
});
