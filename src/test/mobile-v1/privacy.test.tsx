import { afterEach, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { BannerCookie } from "@/components/legal/BannerCookie";
import { isPublicAnalyticsUrl } from "@/lib/site-analytics-scope";

afterEach(() => {
  cleanup();
  delete (window as unknown as { eicConsensoCookie?: unknown })
    .eicConsensoCookie;
});
it.each([
  "/mobile",
  "/mobile/cantieri/riservato",
  "/mobile-preview",
  "/mobile-preview/preventivi",
])("tratta %s come percorso applicativo, senza banner marketing", (path) => {
  Object.defineProperty(window, "location", {
    value: { ...window.location, hostname: "www.ediliziaincloud.com" },
    configurable: true,
  });
  (window as unknown as { eicConsensoCookie: unknown }).eicConsensoCookie = {
    scelta: null,
    salva: () => {},
  };
  render(
    <MemoryRouter initialEntries={[path]}>
      <BannerCookie />
    </MemoryRouter>,
  );
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(isPublicAnalyticsUrl("https://www.ediliziaincloud.com" + path)).toBe(
    false,
  );
});
