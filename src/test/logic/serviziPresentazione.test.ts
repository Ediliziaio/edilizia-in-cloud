import { describe, expect, it } from "vitest";
import {
  eventoVisibile,
  nomeDocumento,
  etichetta,
} from "@/modules/servizi/presentazione";
describe("Archivio servizi", () => {
  it("rinomina anche le consegne preesistenti senza modificare gli originali", () => {
    const originale = {
      id: 1,
      data: "2026-12-31",
      tipo: "consegna",
      documento: "abc",
      interno: false,
      mittente: "Openapi Sandbox",
      testo: "OPENAPI Sandbox · HTTP 404",
      file: "Visura-Openapi-Sandbox-43678748.pdf",
    };
    const e = eventoVisibile(originale);
    expect(e.file).toBe("Visura-camerale-ordinaria-prova-43678748.pdf");
    expect(e.documento).toBe("abc");
    expect(JSON.stringify(e)).not.toMatch(/openapi/i);
    expect(originale.file).toContain("Openapi");
    expect(nomeDocumento(e.file!)).toBe(e.file);
  });
  it("mantiene nomi di studi e file indipendenti", () => {
    expect(etichetta("Studio Rossi")).toBe("Studio Rossi");
    expect(nomeDocumento("Rilievo 2.pdf")).toBe("Rilievo 2.pdf");
  });
});
