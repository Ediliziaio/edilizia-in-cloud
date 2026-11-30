import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { pagineDegliOriginali, partiPerRilettura } from "../../../supabase/functions/_shared/partiRiletturaDocumento";
async function originalePdf() {
 const d=await PDFDocument.create(); const f=await d.embedFont(StandardFonts.Helvetica);
 for(let i=1;i<=3;i++)d.addPage().drawText(`DDT pagina ${i}`,{font:f,x:10,y:100});
 return {bytes:await d.save(),mime:"application/pdf",nome:"DDT multipagina.pdf"};
}
describe("pagine inviate alla rilettura",()=>{
 it("conta pagine PDF reali e fotografie senza cambiare gli originali",async()=>{
  const pdf=await originalePdf();const prima=pdf.bytes.slice();expect(await pagineDegliOriginali([pdf,{bytes:new Uint8Array([1]),mime:"image/png",nome:"foto.png"}])).toBe(4);expect(pdf.bytes).toEqual(prima);
 });
 it("estrae solo la pagina richiesta con il numero originale",async()=>{
  const pdf=await originalePdf();const parts=await partiPerRilettura([pdf],[3]);
  expect(parts).toHaveLength(2);expect(parts[0]).toMatchObject({text:expect.stringContaining("ORIGINALE 3")});
  const data=(parts[1] as {file:{file_data:string}}).file.file_data.split(",")[1];
  expect((await PDFDocument.load(Uint8Array.from(atob(data),x=>x.charCodeAt(0)))).getPageCount()).toBe(1);
 });
 it("numerazione consecutiva fra allegati e scarto di pagine impossibili",async()=>{
  const pdf=await originalePdf(),foto={bytes:new Uint8Array([1]),mime:"image/png",nome:"foto.png"};
  expect((await partiPerRilettura([pdf,foto],[4]))[0]).toMatchObject({text:expect.stringContaining("originale 4")});
  expect(await partiPerRilettura([pdf],[1,20])).toEqual([]);
 });
 it("un PDF corrotto ricade sul documento completo e non elimina pagine",async()=>{
  const pdf={bytes:new TextEncoder().encode("%PDF rotto"),mime:"application/pdf",nome:"rotto.pdf"};
  expect(await pagineDegliOriginali([pdf])).toBeNull();expect(await partiPerRilettura([pdf],[2])).toEqual([]);
 });
});
