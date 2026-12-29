/** Esegue lo script vero di index.html in una finestra finta. */
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const html = readFileSync("index.html", "utf8");
const script = html.match(/<script id="visita-isola">([\s\S]*?)<\/script>/)![1];

function memoria(iniziale: Record<string, string> = {}) {
  const m = new Map(Object.entries(iniziale));
  return { getItem: (k: string): string | null => m.get(k) ?? null, setItem: (k: string, v: string): void => void m.set(k, v), removeItem: (k: string): void => void m.delete(k), m };
}
type Memoria = ReturnType<typeof memoria>;
function apri(passaggio: unknown, blocca = false) {
  const vera = memoria(passaggio ? { eic_visita_passaggio: JSON.stringify(passaggio), altro: "admin" } : { altro: "admin" });
  const locale = memoria({ "sb-x-auth-token": "admin" });
  const aperti: string[] = [];
  const cookie = { valore: "sb-x=admin" };
  const window: Record<string, unknown> = { sessionStorage: vera, localStorage: locale, addEventListener: vi.fn(), BroadcastChannel: class {} };
  if (blocca) Object.defineProperty(window, "localStorage", { value: locale, configurable: false });
  const indexedDB = { open: (n: string) => aperti.push(n), deleteDatabase: (n: string) => aperti.push("-" + n) };
  window.indexedDB = indexedDB;
  const document = Object.defineProperty({}, "cookie", { configurable: true, get: () => cookie.valore, set: (v: string) => { cookie.valore = v; } }) as { cookie: string };
  const replace = vi.fn();
  runInNewContext(script, { window, document, indexedDB, location: { replace }, Date, JSON, Map, Object, Array, String, Error });
  return { window: window as Record<string, unknown> & { localStorage: Memoria; sessionStorage: Memoria }, vera, locale, aperti, cookie, document, replace, indexedDB };
}
const buono = () => ({ id: "v", fine: Date.now() + 60_000, creato: Date.now(), ritorno: "/r", locale: { "sb-x-auth-token": "persona" } });

describe("«Vedi come»: la pagina parte con la memoria vuota", () => {
  it("è il primo script della pagina", () => expect(html.match(/<script[^>]*>/)![0]).toContain("visita-isola"));

  it("senza passaggio non cambia niente", () => {
    const p = apri(null);
    expect(p.window.__EIC_VISITA__).toBeUndefined();
    expect(p.window.localStorage).toBe(p.locale);
    expect(p.document.cookie).toBe("sb-x=admin");
  });

  it("con il passaggio la memoria è solo della visita, e quella vera resta intatta", () => {
    const p = apri(buono());
    expect(p.window.localStorage.getItem("sb-x-auth-token")).toBe("persona");
    expect(p.window.sessionStorage.getItem("altro")).toBeNull();
    p.window.localStorage.setItem("a", "1");
    p.document.cookie = "sb-x=persona";
    expect(p.locale.m.has("a")).toBe(false);
    expect(p.locale.getItem("sb-x-auth-token")).toBe("admin");
    expect(p.cookie.valore).toBe("sb-x=admin");
    expect(p.document.cookie).toBe("");
    p.indexedDB.open("keyval-store");
    expect(p.aperti).toEqual(["visita-keyval-store"]);
    expect("locale" in (p.window.__EIC_VISITA__ as object)).toBe(false);
  });

  it("si usa una volta sola: ricaricare è uscire", () => {
    const p = apri(buono());
    expect(p.vera.getItem("eic_visita_passaggio")).toBeNull();
  });

  it("un passaggio scaduto o vecchio non vale", () => {
    expect(apri({ ...buono(), fine: Date.now() - 1 }).window.__EIC_VISITA__).toBeUndefined();
    expect(apri({ ...buono(), creato: Date.now() - 61_000 }).window.__EIC_VISITA__).toBeUndefined();
  });

  it("se la memoria non si può separare non si entra", () => {
    const p = apri(buono(), true);
    expect(p.window.__EIC_VISITA__).toBeUndefined();
    expect(p.replace).toHaveBeenCalledWith("/r");
    expect(p.vera.getItem("eic_visita_finita")).toBe("non_riuscita");
  });
});
