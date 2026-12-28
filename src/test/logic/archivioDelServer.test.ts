/**
 * Gli archivi che solo il server può leggere (28/12/2026): un PDF arrivato su WhatsApp non si apriva dal gestionale
 * perché la lettura passava dal token dell'utente, e su quell'archivio gli utenti non hanno nessuna regola.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { conArchivioDelServer } from "../../../supabase/functions/_shared/archivioDelServer";
import { proxyCommercialStorageReads } from "../../../supabase/functions/_shared/commercialStorage";

type File = { createSignedUrl(): string; upload(): string };
const archivi = (chi: string) => ({ from: (bucket: string): File => ({ createSignedUrl: () => `${chi}:${bucket}`, upload: () => `${chi}:${bucket}` }) });

describe("conArchivioDelServer", () => {
  const server = { storage: archivi("server") };
  const base = { storage: proxyCommercialStorageReads(archivi("server"), archivi("utente")), rpc(): boolean { return this === base; } };
  const admin = conArchivioDelServer(base, server, "company-openwa-media");
  const link = (bucket: string) => (admin.storage.from(bucket) as File).createSignedUrl();

  it("legge dal server l'archivio dichiarato", () => {
    expect(link("company-openwa-media")).toBe("server:company-openwa-media");
  });
  it("ogni altro archivio resta letto coi permessi di chi chiama", () => {
    expect(link("quote-pdfs")).toBe("utente:quote-pdfs");
    expect(link("order-acceptance-reports")).toBe("utente:order-acceptance-reports");
  });
  it("il resto del client non cambia", () => {
    expect(admin.rpc()).toBe(true);
  });
});

describe("le funzioni che leggono un archivio chiuso agli utenti", () => {
  it.each([
    ["company-openwa", /conArchivioDelServer\(a\.supabaseAdmin,server,'company-openwa-media'\)/],
    ["collaudo-commessa", /conArchivioDelServer\(supabaseAdmin,[\s\S]{0,220}, bucket\)/],
    ["fea-firmatario-azienda", /conArchivioDelServer\(conUtente,[\s\S]{0,220}, "fea-identita"\)/],
  ])("%s lo dichiara col nome scritto nel codice", (funzione, attesa) => {
    const codice = readFileSync(`supabase/functions/${funzione}/index.ts`, "utf8");
    expect(codice).toMatch(attesa);
    expect(codice).toMatch(/import \{ ?createClient ?\} from/);
  });
  it("il verbale di collaudo usa il suo archivio fisso", () => {
    expect(readFileSync("supabase/functions/collaudo-commessa/index.ts", "utf8")).toContain('const bucket = "order-acceptance-reports";');
  });
});
