import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { CampoBattiscopa } from "@/components/planimetrie/editor/CampoBattiscopa";
import type { Finiture } from "../../../shared/planimetrie/modello";

it("seleziona il materiale, modifica il profilo in cm e salva la disattivazione esplicita", () => {
  let salvato: Finiture["battiscopa"];
  function Stanza() {
    const [finiture,setFiniture]=useState<Finiture>({});
    return <CampoBattiscopa locale={{destinazione:"camera",finiture}} onChange={battiscopa=>{salvato=battiscopa;setFiniture({battiscopa});}} />;
  }
  render(<Stanza />);
  const select = screen.getByRole("combobox",{name:"Battiscopa"});
  fireEvent.change(select,{target:{value:"rovere"}});
  fireEvent.change(screen.getByRole("combobox",{name:"Posa del battiscopa"}),{target:{value:"filomuro"}});
  const altezza=screen.getByRole("spinbutton",{name:"Altezza battiscopa (cm)"});
  fireEvent.change(altezza,{target:{value:"12"}});fireEvent.blur(altezza);
  expect(salvato).toEqual({materiale:"rovere",altezza:12,spessore:1.3,posa:"filomuro"});
  fireEvent.change(select,{target:{value:"pietra"}});
  expect(salvato?.posa).toBe("filomuro");
  fireEvent.change(select,{target:{value:"nessuno"}});
  expect(salvato).toBeNull();
  expect(screen.queryByRole("spinbutton")).toBeNull();
  fireEvent.change(select,{target:{value:"automatico"}});
  expect(salvato).toBeUndefined();
});
