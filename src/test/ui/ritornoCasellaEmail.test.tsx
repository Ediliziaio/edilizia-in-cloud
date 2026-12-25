/** Ritorno da Gmail/Outlook: pulsante e ritorno automatico portano nello stesso posto, e un account sbagliato si dice. */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: h.invoke } } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ userRoles: ["super_admin"] }) }));
import EmailOAuthCallbackPage from "@/pages/azienda/settings/EmailOAuthCallbackPage";

const RITORNO = "/admin/impostazioni/integrazioni?apri=email";
function Dove() { const l = useLocation(); return <p>arrivo {l.pathname + l.search}</p>; }
async function torna() {
  render(<MemoryRouter initialEntries={["/cb?code=c&state=s"]}><Routes><Route path="/cb" element={<EmailOAuthCallbackPage />} /><Route path="*" element={<Dove />} /></Routes></MemoryRouter>);
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
}
beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
  sessionStorage.setItem("oauth_state", "s");
  sessionStorage.setItem("email_oauth_return_to", RITORNO);
  sessionStorage.setItem("email_oauth_attesa", "mia@marchio.it");
  h.invoke.mockResolvedValue({ data: { success: true, email_address: "Mia@marchio.it" }, error: null });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

it("il pulsante porta dov'eri", async () => {
  await torna();
  expect(screen.getByText(/Ti riportiamo dov'eri/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Continua" }));
  expect(screen.getByText(`arrivo ${RITORNO}`)).toBeTruthy();
});
it("senza clic ci torna da solo", async () => {
  await torna();
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  expect(screen.getByText(`arrivo ${RITORNO}`)).toBeTruthy();
});
it("altro account: lo dice e aspetta", async () => {
  h.invoke.mockResolvedValue({ data: { success: true, email_address: "altra@marchio.it" }, error: null });
  await torna();
  expect(screen.getByRole("alert").textContent).toContain("Volevi ricollegare mia@marchio.it");
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(sessionStorage.getItem("email_oauth_attesa")).toBeNull();
});
