import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ConfrontoFasce } from "@/components/calendar/mappa/ConfrontoFasce";
import { servizioMappa } from "@/components/calendar/mappa/servizio";
import { dataAdiacente, partiNelFuso } from "../../../shared/mappa-operativa/calcoli";

vi.mock("@/lib/campo/lingua/LinguaCampo",()=>({useT:()=> (s:string)=>s}));
vi.mock("@/components/calendar/mappa/servizio",()=>({servizioMappa:vi.fn()}));
afterEach(()=>{cleanup(); vi.resetAllMocks();});
const scegli=vi.fn();
const monta=()=>render(<ConfrontoFasce fascia={{giorno:dataAdiacente(partiNelFuso(new Date()).giorno,2),inizio:"09:00",fine:"10:00"}}
  company="a" ambito="vendite" tipo="vendite" qualifica="" escludi="id" meta={{lat:44,lng:11}} disabilitato={false} scegli={scegli}/>);
const avvia=()=>fireEvent.click(screen.getByRole("button",{name:/Confronta/}));
it("richiede tre verifiche solo su comando e attende la scelta",async()=>{
  vi.mocked(servizioMappa).mockResolvedValueOnce({metodo:"linea",risultati:[]}).mockResolvedValue({metodo:"strada",risultati:[{id:"a",nome:"Ada",secondi:30,margineArrivo:12}]});
  monta();
  expect(servizioMappa).not.toHaveBeenCalled();
  avvia();
  await waitFor(()=>expect(servizioMappa).toHaveBeenCalledTimes(3));
  expect(vi.mocked(servizioMappa).mock.calls.map(c=>c[2].inizio)).toEqual(["09:00","10:00","11:00"]);
  expect(vi.mocked(servizioMappa).mock.calls[0][2].escludi).toBe("id");
  expect(scegli).not.toHaveBeenCalled();
  expect(screen.getByRole("button",{name:/09:00/}).hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getAllByRole("button",{name:/Ada/})[0]);
  expect(scegli).toHaveBeenCalledOnce();
});
it("interrompe le chiamate quando si chiude",()=>{
  vi.mocked(servizioMappa).mockImplementation(()=>new Promise(()=>{}));
  const vista=monta();
  avvia();
  vista.unmount();
  expect(vi.mocked(servizioMappa).mock.calls[0][3]?.aborted).toBe(true);
});
