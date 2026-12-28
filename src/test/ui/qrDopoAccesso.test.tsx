import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import DynamicQrRedirect from "@/pages/public/DynamicQrRedirect";
import { percorsoQrDopoAccesso } from "@/lib/qr/dopoAccesso";
import { resolvePublicQr } from "@/lib/qr/publicQr";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
const risposta = (data: unknown) => rpc.mockReturnValue({ abortSignal: () => Promise.resolve({ data, error: null as unknown }) });
afterEach(() => { cleanup(); sessionStorage.clear(); });

it("chi non è collegato va all'accesso, e il QR resta segnato", async () => {
  risposta({ available: false, login_required: true });
  render(<MemoryRouter initialEntries={["/qr/abc"]}><Routes>
    <Route path="/qr/:token" element={<DynamicQrRedirect />} />
    <Route path="/login" element={<p>Accesso</p>} />
  </Routes></MemoryRouter>);
  expect(await screen.findByText("Accesso")).toBeTruthy();
  expect(percorsoQrDopoAccesso()).toBe("/qr/abc");
});

it("la risposta «serve l'accesso» è l'unica col campo in più", async () => {
  risposta({ available: false, login_required: true, name: "Interno" });
  await expect(resolvePublicQr("abc", { userAgent: "a", referrer: null, language: "it", platform: "x" })).rejects.toThrow(/non valida/);
});
