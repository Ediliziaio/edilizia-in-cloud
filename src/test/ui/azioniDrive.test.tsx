import "@testing-library/jest-dom/vitest";
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,it,expect,vi} from "vitest";
import {AzioniDrive,ZipDrive} from "@/components/documenti/AzioniDrive";
import {buildMediaLibraryItem} from "@/lib/mediaLibrary";
const stub=vi.hoisted(()=>({createSignedUrl:vi.fn(),download:vi.fn()}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{storage:{from:()=>stub}}}));
const file=buildMediaLibraryItem({id:"drive:1",source:"drive_archive",storageBucket:"eic-drive",storagePath:"demo/1",fileName:"test.pdf",fileSize:512});
afterEach(()=>{cleanup();vi.clearAllMocks();});
it("non offre condivisione, cestino e rinomina a chi può solo leggere",()=>{
  render(<AzioniDrive file={file} azienda="demo" modifica={false} cestinoDisponibile aggiorna={vi.fn()}/>);
  expect(screen.queryByText("Link temporaneo")).toBeNull();
  expect(screen.queryByText("Sposta nel cestino")).toBeNull();
  expect(screen.queryByText("Rinomina")).toBeNull();
  expect(screen.getByText("Cerca nel PDF")).toBeVisible();
});
it("genera il link solo su conferma e limita la durata",async()=>{
  stub.createSignedUrl.mockResolvedValue({data:{signedUrl:"https://example.test/1"}});
  render(<AzioniDrive file={file} azienda="demo" modifica cestinoDisponibile={false} aggiorna={vi.fn()}/>);
  expect(screen.queryByText("Rinomina")).toBeNull();
  fireEvent.click(screen.getByText("Link temporaneo"));
  expect(stub.createSignedUrl).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Copia link"));
  await waitFor(()=>expect(stub.createSignedUrl).toHaveBeenCalledWith("demo/1",900));
});
it("blocca ZIP superiori a 50 MB prima del download",()=>{
  render(<ZipDrive files={[{...file,fileSize:53000000}]} svuota={vi.fn()}/>);
  expect(screen.getByText(/Scarica ZIP/)).toBeDisabled();
  expect(stub.download).not.toHaveBeenCalled();
});
