import {afterEach,expect,it,vi} from "vitest";
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {SuggerimentoDocumento} from "@/components/subappaltatori/SuggerimentoDocumento";
const lettura=vi.hoisted(()=>vi.fn());
vi.mock("@/lib/campo/lingua/LinguaCampo",()=>({useT:()=> (s:string)=>s}));
vi.mock("@/lib/sicurezza/letturaScansione",()=>({leggiScansione:lettura}));
afterEach(()=>{cleanup();lettura.mockReset()});
const file=new File(["esempio"],"foto.jpg",{type:"image/jpeg"});
const props={file,tipi:{durc:"DURC"},tipo:"altro",senzaData:true,applica:vi.fn()};
it("richiede conferma per tipo e scadenza dalla foto",async()=>{
  lettura.mockResolvedValue("DURC On Line Scadenza validità 14/02/2027");
  render(<SuggerimentoDocumento {...props}/>);
  expect(lettura).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Leggi testo dalla foto"));
  const proposta=await screen.findByText(/14\/02\/2027/);
  expect(props.applica).not.toHaveBeenCalled();
  fireEvent.click(proposta);
  expect(props.applica).toHaveBeenCalledWith("durc","2027-02-14");
});
it("interrompe il riconoscimento su sostituzione del file",async()=>{
  lettura.mockReturnValue(new Promise(()=>{}));
  const {rerender}=render(<SuggerimentoDocumento {...props}/>);
  fireEvent.click(screen.getByText("Leggi testo dalla foto"));
  await vi.waitFor(()=>expect(lettura).toHaveBeenCalled());
  rerender(<SuggerimentoDocumento {...props} file={null}/>);
  expect(lettura.mock.calls[0][1].aborted).toBe(true);
});
it("consente la scelta manuale se il motore fallisce",async()=>{
  lettura.mockRejectedValue(Error());
  render(<SuggerimentoDocumento {...props}/>);
  fireEvent.click(screen.getByText("Leggi testo dalla foto"));
  expect(await screen.findByText(/Scansione non disponibile/)).toBeTruthy();
});
