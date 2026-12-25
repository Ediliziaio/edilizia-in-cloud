import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apriVerifica, chiudiVerifica, verificaInSospeso, verificaSuEvento } from "@/lib/auth/verificaInSospeso";

const token = (sessione: string) => `x.${btoa(JSON.stringify({ session_id: `d2000000-0000-4000-b000-00000000000${sessione}` }))}.y`;

describe("codice d'accesso ancora da dare", () => {
  beforeEach(() => { vi.useRealTimers(); chiudiVerifica(); localStorage.clear(); });

  it("resta aperta dopo la password e si chiude solo quando lo si dice", () => {
    apriVerifica();
    expect(verificaSuEvento("SIGNED_IN", token("a"))).toBe(false);
    expect(verificaInSospeso()).toBe(true);
    verificaSuEvento("TOKEN_REFRESHED", token("a"));
    expect(verificaInSospeso()).toBe(true);
    chiudiVerifica();
    expect(verificaInSospeso()).toBe(false);
  });

  it("ricaricando a metà la sessione senza codice va chiusa", () => {
    apriVerifica();
    verificaSuEvento("SIGNED_IN", token("a"));
    expect(verificaSuEvento("INITIAL_SESSION", token("a"))).toBe(true);
    expect(verificaInSospeso()).toBe(false);
  });

  it("chi poi entra con Google apre un'altra sessione e non resta fuori", () => {
    apriVerifica();
    verificaSuEvento("SIGNED_IN", token("a"));
    expect(verificaSuEvento("INITIAL_SESSION", token("b"))).toBe(false);
    expect(verificaInSospeso()).toBe(false);
  });

  it("chi è già dentro non viene toccato, e un tentativo rimasto a metà scade", () => {
    expect(verificaSuEvento("INITIAL_SESSION", token("a"))).toBe(false);
    vi.useFakeTimers();
    apriVerifica();
    vi.advanceTimersByTime(61_000);
    expect(verificaInSospeso()).toBe(false);
  });

  it("sul dominio vero sta nel cookie comune: vale anche sugli altri sottodomini", () => {
    const scritti: string[] = [];
    const cookie = vi.spyOn(document, "cookie", "set").mockImplementation((c) => { scritti.push(c); });
    vi.stubGlobal("location", { ...window.location, hostname: "app.ediliziaincloud.com" });
    try { apriVerifica(); } finally { vi.unstubAllGlobals(); cookie.mockRestore(); }
    expect(scritti.some((c) => c.startsWith("eic_verifica_in_sospeso=") && c.includes("Domain=.ediliziaincloud.com"))).toBe(true);
  });

  it("uscendo si dimentica", () => {
    apriVerifica();
    verificaSuEvento("SIGNED_IN", token("a"));
    verificaSuEvento("SIGNED_OUT", undefined);
    expect(verificaInSospeso()).toBe(false);
  });

  it.each(["src/pages/Login.tsx", "src/pages/AdminLogin.tsx", "src/pages/LavoriLogin.tsx", "src/pages/ClientiLogin.tsx", "src/pages/CommercialistaLogin.tsx",
    "src/pages/ReferralLogin.tsx", "src/components/auth/ProtectedRoute.tsx", "src/components/auth/RoleBasedRedirect.tsx", "src/components/auth/RitornoDopoLogin.tsx",
  ])("%s aspetta il codice prima di far entrare", (file) => {
    expect(readFileSync(file, "utf8")).toContain("useVerificaInSospeso()");
  });
});
