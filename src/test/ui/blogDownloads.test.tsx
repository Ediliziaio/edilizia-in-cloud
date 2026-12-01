import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { expect, it, vi } from "vitest";
import BlogPost from "@/pages/BlogPost";

vi.mock("@/components/landing/LandingNavbar", () => ({ default: (): null => null }));
vi.mock("@/components/landing/LandingFooter", () => ({ default: (): null => null }));

it("il modello del budget si scarica senza passare dal router delle pagine", () => {
  vi.stubGlobal("IntersectionObserver", class {
    observe() {} unobserve() {} disconnect() {}
  });
  const host = document.createElement("div"); document.body.appendChild(host);
  const root = createRoot(host);
  try {
    act(() => root.render(<MemoryRouter initialEntries={["/blog/budget-cantieri-2027-commesse-squadre-cassa/"]}><Routes><Route path="/blog/:slug/" element={<BlogPost />} /></Routes></MemoryRouter>));
    const link = host.querySelector<HTMLAnchorElement>('a[href="/downloads/2027/budget-cantieri-2027.csv"]');
    expect(link).not.toBeNull();
    expect(link!.hasAttribute("download")).toBe(true);
    expect(host.querySelector('a[href="/demo/"]')).not.toBeNull();
  } finally {
    act(() => root.unmount()); host.remove(); vi.unstubAllGlobals();
  }
});
