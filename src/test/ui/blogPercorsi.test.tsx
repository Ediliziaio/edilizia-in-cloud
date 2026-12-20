import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import Blog from "@/pages/Blog";

vi.mock("@/components/landing/LandingNavbar", () => ({ default: (): null => null }));
vi.mock("@/components/landing/LandingFooter", () => ({ default: (): null => null }));
vi.mock("@/components/landing/HeroRete", () => ({ default: (): null => null }));

function CurrentHash() {
  const { hash } = useLocation();
  return <output data-current-hash>{hash}</output>;
}

function visit(path: string, check: (host: HTMLElement) => void) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    act(() => root.render(<MemoryRouter initialEntries={[path]}><Blog /><CurrentHash /></MemoryRouter>));
    check(host);
  } finally {
    act(() => root.unmount());
    host.remove();
  }
}

describe("percorsi del blog pubblico", () => {
  it("mantiene distinti gli approfondimenti per l’impresa e le guide software, con link canonici", () => {
    visit("/blog/#guide-generali", (host) => {
      const generali = host.querySelector("#guide-generali");
      const gestionale = host.querySelector("#guide-gestionale");
      expect(generali?.querySelector("h2")?.textContent).toBe("Guide generali");
      expect(gestionale?.querySelector("h2")?.textContent).toBe("Guide al gestionale");
      expect(generali?.querySelector('a[href="/blog/aumentare-vendite-impresa-edile/"]')).toBeTruthy();
      expect(generali?.querySelector('a[href*="importare-listino"]')).toBeNull();
      expect(gestionale?.querySelector('a[href="/blog/importare-listino-fornitori-gestionale-edile-unita-misura/"]')).toBeTruthy();
      expect(gestionale?.querySelector('a[href*="aumentare-vendite-impresa-edile"]')).toBeNull();
      expect(host.querySelector("[data-current-hash]")?.textContent).toBe("#guide-generali");
      expect(host.querySelector('a[href="/blog/categoria/marketing-edilizia"]')).toBeTruthy();
    });
  });
  it("non mescola i percorsi con i risultati di una ricerca", () => {
    visit("/blog/?q=rapportino", (host) => {
      expect(host.querySelector("#guide-generali")).toBeNull();
      expect(host.querySelector("#guide-gestionale")).toBeNull();
      expect(host.querySelector('a[href="/blog/rapportino-offline-gestionale-edile-test-sincronizzazione/"]')).toBeTruthy();
    });
  });
});
