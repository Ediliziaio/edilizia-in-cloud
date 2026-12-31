import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { caricaAPezzi, PEZZO, PezziRifiutati } from "@/lib/caricamenti/aPezzi";
import { creaFetchCaricamenti } from "@/lib/caricamenti/fetchCaricamenti";
import { cartellaDalNome } from "@/lib/documenti/cartellaDalNome";

let rete = true;
const connetti = (si: boolean) => { rete = si; if (si) window.dispatchEvent(new Event("online")); };
beforeEach(() => { rete = true; vi.spyOn(navigator, "onLine", "get").mockImplementation(() => rete); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const URL_FILE = "https://x.supabase.co/storage/v1/object/foto/az/1.jpg";
const corpo = (byte = 3) => { const f = new FormData(); f.append("", new File([new Uint8Array(byte)], "1.jpg", { type: "image/jpeg" })); return f; };
const json = (stato: number, dati: unknown) => new Response(JSON.stringify(dati), { status: stato, headers: { "content-type": "application/json" } });

describe("i file passano da un punto solo", () => {
  it("letture, firme ed elenchi restano come prima", async () => {
    const esegui = vi.fn(async () => json(200, {}));
    const f = creaFetchCaricamenti(esegui);
    for (const url of ["https://x.supabase.co/rest/v1/orders", "https://x.supabase.co/storage/v1/object/sign/foto/a", "https://x.supabase.co/storage/v1/object/list/foto"]) {
      const init = { method: "POST", body: corpo() };
      await f(url, init);
      expect(esegui).toHaveBeenLastCalledWith(url, init);
    }
  });
  it("la rete cade a metà: aspetta e rifà; se era già arrivato è riuscito", async () => {
    const esegui = vi.fn<typeof fetch>()
      .mockImplementationOnce(async () => { connetti(false); setTimeout(() => connetti(true), 5); throw new TypeError("Failed to fetch"); })
      .mockResolvedValueOnce(json(400, { statusCode: "409", error: "Duplicate", message: "The resource already exists" }));
    const r = await creaFetchCaricamenti(esegui)(URL_FILE, { method: "POST", body: corpo() });
    expect(r.ok).toBe(true);
    expect(await r.json()).toMatchObject({ Key: "foto/az/1.jpg" });
    expect(esegui).toHaveBeenCalledTimes(2);
  });
  it("un doppione al primo invio resta un errore; senza rete dall'inizio l'errore è immediato", async () => {
    const doppione = vi.fn(async () => json(400, { error: "Duplicate", message: "The resource already exists" }));
    expect((await creaFetchCaricamenti(doppione)(URL_FILE, { method: "POST", body: corpo() })).status).toBe(400);
    connetti(false);
    const giu = vi.fn(async () => { throw new TypeError("Failed to fetch"); });
    await expect(creaFetchCaricamenti(giu)(URL_FILE, { method: "POST", body: corpo() })).rejects.toThrow("Failed to fetch");
    expect(giu).toHaveBeenCalledTimes(1);
  });
});

/** Un server tus in miniatura: tiene quanto ha ricevuto e può rifiutare o perdere una risposta. */
function serverAPezzi({ perdiDopo = -1, crea = 201 } = {}) {
  const passi: string[] = [];
  let ricevuti = 0, perso = false;
  class Xhr extends EventTarget {
    upload = new EventTarget(); status = 0; timeout = 0;
    private m = ""; private h: Record<string, string> = {}; private r: Record<string, string> = {};
    open(m: string) { this.m = m; }
    setRequestHeader(k: string, v: string) { this.h[k] = v; }
    getResponseHeader(k: string) { return this.r[k] ?? null; }
    abort() { this.dispatchEvent(new Event("abort")); }
    send(b: Blob | null) {
      setTimeout(() => {
        passi.push(this.m + (this.h["Upload-Offset"] ? `@${Number(this.h["Upload-Offset"]) / PEZZO}` : ""));
        if (this.m === "POST") { this.status = crea; this.r.Location = "http://interno:5000/upload/resumable/abc"; }
        if (this.m === "HEAD") { this.status = 200; this.r["Upload-Offset"] = String(ricevuti); }
        if (this.m === "PATCH") {
          ricevuti += b?.size ?? 0; this.status = 204; this.r["Upload-Offset"] = String(ricevuti);
          if (!perso && ricevuti / PEZZO === perdiDopo) { perso = true; this.dispatchEvent(new Event("error")); return; }
        }
        this.dispatchEvent(new Event("load"));
      });
    }
  }
  vi.stubGlobal("XMLHttpRequest", Xhr);
  return passi;
}
const invia = (file: Blob) => caricaAPezzi({ base: "https://x.supabase.co", bucket: "foto", percorso: `az/${Math.random()}`, file, intestazioni: async () => ({}) });

describe("invio a pezzi", () => {
  const file = new Blob([new Uint8Array(PEZZO * 2 + 10)]);
  it("se si perde una risposta chiede al server dov'era e non rimanda i pezzi arrivati", async () => {
    const passi = serverAPezzi({ perdiDopo: 1 });
    await invia(file);
    expect(passi).toEqual(["POST", "PATCH@0", "HEAD", "PATCH@1", "PATCH@2"]);
  });
  it("se il server rifiuta lo dice, così si torna all'invio normale", async () => {
    serverAPezzi({ crea: 404 });
    await expect(invia(file)).rejects.toBeInstanceOf(PezziRifiutati);
  });
});

describe("cartella proposta nel Drive", () => {
  const cartelle = [{ id: "f", name: "Contabilità / Fatture" }, { id: "p", name: "POS" }, { id: "s", name: "Schede tecniche" }];
  it("la propone solo se vale per tutti i file", () => {
    expect(cartellaDalNome(["fattura_12.pdf", "Fatture marzo.pdf"], cartelle)).toBe("f");
    expect(cartellaDalNome(["POS cantiere.pdf"], cartelle)).toBe("p");
    expect(cartellaDalNome(["fattura.pdf", "POS.pdf"], cartelle)).toBeNull();
    expect(cartellaDalNome(["posa pavimento.pdf"], cartelle)).toBeNull();
    expect(cartellaDalNome(["scheda.pdf"], cartelle)).toBeNull();
  });
});
