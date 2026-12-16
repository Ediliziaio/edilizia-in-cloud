import "@testing-library/jest-dom/vitest";
import {it,expect,vi,afterEach} from "vitest";
import {render,screen,cleanup,fireEvent,waitFor} from "@testing-library/react";
import {OriginalFiles} from "@/pages/azienda/email/components/OriginalFiles";
const invoke=vi.hoisted(()=>vi.fn());
vi.mock("@/integrations/supabase/client",()=>({supabase:{functions:{invoke}}}));
vi.mock("@/components/conversazioni/AnteprimaAllegatoBozza",()=>({AnteprimaAllegatoBozza:({file}:{file:File})=><span>{file.name}</span>}));
afterEach(()=>{cleanup();invoke.mockReset();});
it("legge solo su richiesta, conserva il file per l'inoltro e non lo trasferisce ad altre mail",async()=>{
  const attach=vi.fn();
  invoke.mockResolvedValueOnce({data:{files:[{key:"f",name:"listino.txt",size:3,mime:"text/plain"}]}})
    .mockResolvedValueOnce({data:new Blob(["abc"])});
  const view=render(<OriginalFiles key="a" mailId="a" attach={attach}/>);
  expect(invoke).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText(/Cerca allegati/));
  fireEvent.click(await screen.findByText("Recupera"));
  fireEvent.click(await screen.findByText("Allega"));
  expect(attach).toHaveBeenCalledWith(expect.objectContaining({name:"listino.txt",size:3}));
  expect(invoke).toHaveBeenCalledTimes(2);
  view.rerender(<OriginalFiles key="b" mailId="b" attach={attach}/>);
  expect(screen.queryByText("listino.txt")).toBeNull();
});
it("permette di riprovare e segnala i limiti",async()=>{
  invoke.mockResolvedValueOnce({error:true}).mockResolvedValueOnce({data:{files:[{key:"f",name:"grande.pdf",size:16*1024**2}]}});
  render(<OriginalFiles mailId="a"/>);
  fireEvent.click(screen.getByText(/Cerca allegati/));
  await screen.findByRole("alert");
  fireEvent.click(screen.getByText(/Cerca allegati/));
  await waitFor(()=>expect(screen.getByText("Oltre 15 MB")).toBeInTheDocument());
  expect(screen.queryByRole("alert")).toBeNull();
});
