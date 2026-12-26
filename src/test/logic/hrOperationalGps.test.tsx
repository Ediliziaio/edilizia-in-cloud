import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useGPS } from "@/hooks/useGPS";
const api = vi.hoisted(() => ({ hint: vi.fn(), reverse: vi.fn() }));
vi.mock("@/lib/authorization/api", () => ({ fetchHrSitePosition: api.hint }));
vi.mock("@/lib/utils/fetchWithTimeout", () => ({
  fetchWithTimeout: api.reverse,
}));
beforeEach(() => {
  vi.clearAllMocks();
  api.reverse.mockRejectedValue(new Error("Offline reverse geocoding"));
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: {
      getCurrentPosition: (success: PositionCallback) =>
        success({
          coords: { latitude: 0, longitude: 0, accuracy: 10 },
        } as GeolocationPosition),
    },
  });
});
afterEach(cleanup);
it("keeps device GPS usable when configuration access is denied or unavailable", async () => {
  api.hint.mockRejectedValue({ code: "42501" });
  const { result } = renderHook(() => useGPS("company"));
  await act(() => result.current.requestPosition());
  expect(result.current).toMatchObject({
    status: "success",
    lat: 0,
    lng: 0,
    accuracy: 10,
    in_sede: false,
    sede_verificata: false,
  });
  expect(api.hint).toHaveBeenCalledExactlyOnceWith("company", 0, 0);
});
it("shows a verified site hint while preserving the original GPS measurement", async () => {
  api.hint.mockResolvedValue({
    in_sede: true,
    sede: { id: "site", nome: "Magazzino" },
  });
  const { result } = renderHook(() => useGPS("company"));
  await act(() => result.current.requestPosition());
  expect(result.current).toMatchObject({
    status: "success",
    lat: 0,
    lng: 0,
    in_sede: true,
    sede_verificata: true,
    sede_id: "site",
    sede_nome: "Magazzino",
  });
});
