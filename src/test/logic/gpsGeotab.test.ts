import { describe, expect, it } from "vitest";
import { AccessoNegato, sosteGeotab } from "../../../supabase/functions/_shared/gpsGeotab";

const accesso = { archivio: "demo", utente: "u", password: "p" };
const al = new Date("2026-11-20T18:00:00Z"), dal = new Date("2026-11-17T18:00:00Z");
const finto = (path: string, viaggi: unknown[], visti: string[] = []) => async (url: string, init: RequestInit) => {
  visti.push(new URL(url).hostname);
  const { method, params } = JSON.parse(init.body as string);
  if (method === "Authenticate") return Response.json({ result: { path, credentials: { sessionId: "s" } } });
  return Response.json({ result: params.typeName === "Device" ? [{ id: "b1", name: "Ducato", licensePlate: "GF482KD" }] : viaggi });
};
const viaggio = (id: string, stop: string, nextTripStart: string, stopPoint = { x: 7.68, y: 45.07 }) => ({ id, device: { id: "b1" }, stop, nextTripStart, stopPoint });

describe("soste da Geotab", () => {
  it("tiene le soste vere, chiude ad adesso quella in corso, scarta semafori e punti vuoti", async () => {
    const visti: string[] = [];
    const soste = await sosteGeotab(accesso, dal, al, finto("my42.geotab.com", [
      viaggio("a", "2026-11-20T08:00:00Z", "2026-11-20T10:00:00Z"), viaggio("b", "2026-11-20T17:00:00Z", "2050-01-01T00:00:00Z"),
      viaggio("c", "2026-11-20T11:00:00Z", "2026-11-20T11:03:00Z"), viaggio("d", "2026-11-20T12:00:00Z", "2026-11-20T13:00:00Z", { x: 0, y: 0 }),
    ], visti));
    expect(soste.map((s) => s.chiave)).toEqual(["geotab:a", "geotab:b"]);
    expect(soste[0]).toMatchObject({ targa: "GF482KD", lat: 45.07, lng: 7.68 });
    expect(soste[1].partenza).toBe(al.toISOString());
    expect(visti).toEqual(["my.geotab.com", "my42.geotab.com", "my42.geotab.com"]);
  });
  it("non manda le credenziali a un server che non è di Geotab", async () => {
    const visti: string[] = [];
    await expect(sosteGeotab(accesso, dal, al, finto("geotab.com.cattivo.it", [], visti))).rejects.toThrow("sconosciuto");
    expect(visti).toEqual(["my.geotab.com"]);
  });
  it("password sbagliata: lo dice", async () => {
    await expect(sosteGeotab(accesso, dal, al, async () => Response.json({ error: { message: "x", errors: [{ name: "InvalidUserException" }] } }))).rejects.toBeInstanceOf(AccessoNegato);
  });
});
