import { describe, expect, it } from "vitest";
import { erroreAllegatiComputo } from "@/lib/silvio/computoDaChat";
const photo = { name: "bagno.jpg", type: "image/jpeg", size: 1024 };
const plan = { name: "pianta.pdf", type: "application/pdf", size: 2048 };
describe("Allegati dal messaggio al preventivo", () => {
  it("accetta quattro foto insieme a un disegno", () => expect(erroreAllegatiComputo([photo,photo,photo,photo,plan])).toBeNull());
  it("non scarta una quinta foto o un secondo disegno", () => {
    expect(erroreAllegatiComputo(Array(5).fill(photo))).toContain("quattro foto");
    expect(erroreAllegatiComputo([plan,plan,plan,plan])).toBeNull();
    expect(erroreAllegatiComputo([{name:"a.dwg",type:"",size:1024},{name:"b.dwg",type:"",size:1024}])).toContain("un solo DWG");
    expect(erroreAllegatiComputo([{name:"a.dwg",type:"",size:1024},plan])).toContain("DWG");
  });
  it("accetta DWG senza MIME e una foto senza disegno", () => {
    expect(erroreAllegatiComputo([{name:"pianta.DWG",type:"",size:1024},photo])).toBeNull();
    expect(erroreAllegatiComputo([photo])).toBeNull();
  });
  it("rifiuta formati estranei e file vuoti o troppo grandi prima della sessione", () => {
    expect(erroreAllegatiComputo([{name:"note.docx",type:"application/octet-stream",size:1}])).toContain("PNG/JPEG");
    expect(erroreAllegatiComputo([{...photo,size:0}])).toContain("non vuoto");
    expect(erroreAllegatiComputo([{...photo,size:10*1024*1024+1}])).toContain("10 MB");
    expect(erroreAllegatiComputo(Array(6).fill(photo))).toContain("quattro foto");
  });
});
