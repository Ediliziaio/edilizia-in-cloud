import { File as NodeFile } from "node:buffer";
import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({
  enqueue: vi.fn(),
  remove: vi.fn(),
  upload: vi.fn(),
  rpc: vi.fn(),
  invoke: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: { from: () => ({ upload: m.upload }) },
    rpc: m.rpc,
    functions: { invoke: m.invoke },
  },
}));
vi.mock("@/lib/campo/sync-queue", () => ({
  syncQueue: { enqueue: m.enqueue, remove: m.remove },
}));
import { inviaDocumentoPersistente } from "@/lib/ddt/documentiPersistenti";
beforeEach(() => {
  vi.stubGlobal("crypto", webcrypto);
  m.enqueue.mockReset().mockResolvedValue("copia-locale");
  m.remove.mockReset().mockResolvedValue(undefined);
  m.upload.mockReset().mockResolvedValue({ error: null });
  m.rpc
    .mockReset()
    .mockResolvedValue({
      data: { id: "job", status: "queued", duplicate: false },
      error: null,
    });
  m.invoke.mockReset().mockResolvedValue({ error: null });
});
afterEach(() => vi.unstubAllGlobals());
const input = () => ({
  files: [
    new NodeFile(["%PDF-1.7"], "bolla.pdf", {
      type: "application/pdf",
    }) as unknown as File,
  ],
  companyId: "azienda",
  userId: "utente",
  orderId: null as string | null,
  source: "desktop" as const,
  operationId: "operazione",
  salvaCopiaLocale: true,
});
it("conserva la ripresa prima della rete e la rimuove solo dopo la conferma del server", async () => {
  const p = input();
  expect(await inviaDocumentoPersistente(p)).toEqual({
    id: "job",
    duplicate: false,
  });
  expect(m.enqueue).toHaveBeenCalledWith(
    expect.objectContaining({
      type: "documento_ddt",
      operationId: "operazione",
      payload: expect.objectContaining({
        files: p.files,
        user_id: "utente",
        company_id: "azienda",
        source: "desktop",
      }),
    }),
  );
  expect(m.enqueue.mock.invocationCallOrder[0]).toBeLessThan(
    m.upload.mock.invocationCallOrder[0],
  );
  expect(m.remove.mock.invocationCallOrder[0]).toBeGreaterThan(
    m.rpc.mock.invocationCallOrder[0],
  );
});
it("un upload interrotto conserva il file per la ripresa e non accoda una lettura inesistente", async () => {
  m.upload.mockResolvedValue({ error: { message: "rete assente" } });
  await expect(inviaDocumentoPersistente(input())).rejects.toThrow(
    "Caricamento non completato",
  );
  expect(m.remove).not.toHaveBeenCalled();
  expect(m.rpc).not.toHaveBeenCalled();
  expect(m.invoke).not.toHaveBeenCalled();
});
it("il processore di ripresa non genera altre copie locali", async () => {
  await inviaDocumentoPersistente({ ...input(), salvaCopiaLocale: false });
  expect(m.enqueue).not.toHaveBeenCalled();
});

it("la destinazione scelta sul telefono arriva al server; «da leggere» non avvia la lettura (12/11/2026)", async () => {
  m.rpc.mockResolvedValue({ data: { id: "job", status: "da_leggere", duplicate: false }, error: null });
  await inviaDocumentoPersistente({ ...input(), source: "campo", destinazione: "magazzino", warehouseId: null });
  expect(m.rpc).toHaveBeenCalledWith("ddt_documento_accoda", expect.objectContaining({
    p_order: null, p_destinazione: "magazzino", p_warehouse: null,
  }));
  expect(m.invoke).not.toHaveBeenCalled();
  expect(m.enqueue.mock.calls[0][0].payload).toMatchObject({ destinazione: "magazzino" });
});

it("senza destinazione la chiamata resta quella di prima", async () => {
  await inviaDocumentoPersistente(input());
  expect(Object.keys(m.rpc.mock.calls[0][1])).not.toContain("p_destinazione");
});

it.each(["campo", "desktop"] as const)("archivia l'originale e prepara un percorso separato per l'AI da %s", async source => {
  const file = new NodeFile(["foto originale"], "bolla.jpg", {type:"image/jpeg"}) as unknown as File;
  const copia = new NodeFile(["ritaglio"], "scansione.jpg", {type:"image/jpeg"}) as unknown as File;
  vi.stubGlobal("createImageBitmap", vi.fn());
  const scanner = await import("@/lib/scanner/scansione");
  const auto = vi.spyOn(scanner, "automatica").mockResolvedValue(copia);
  try {
    await inviaDocumentoPersistente({...input(),source,files:[file]});
    expect(m.enqueue.mock.calls[0][0].payload.files[0]).toBe(file);
    expect(m.upload.mock.calls[0][1]).toBe(file);
    expect(m.upload.mock.calls[1][1]).toBe(copia);
    expect(m.rpc.mock.calls[0][1].p_files[0]).toMatchObject({
      path:"azienda/utente/operazione/1-originale.jpg",
      prepared_path:"azienda/utente/operazione/1-lettura.jpg",
      name:"bolla.jpg",prepared_name:"scansione.jpg",
    });
  } finally { auto.mockRestore(); }
});
