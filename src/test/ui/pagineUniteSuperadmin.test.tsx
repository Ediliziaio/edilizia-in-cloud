/** Le pagine doppie del superadmin unite il 26/12/2026: ogni vecchio indirizzo deve aprire la scheda che chiedeva. */
import { readFileSync } from "node:fs";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { RimandoAndamento, RimandoOperazioni } from "@/components/routing/RimandiAdmin";
import { PaginaAzienda, PaginaIncorporata } from "@/components/shared/PaginaAzienda";
import { Activity } from "lucide-react";

afterEach(cleanup);
const Dove = () => { const { pathname, search } = useLocation(); return <output data-testid="dove">{pathname + search}</output>; };
function apri(da: string) {
  render(<MemoryRouter initialEntries={[da]}><Routes>
    <Route path="/admin/marketing/reportistica" element={<RimandoAndamento da="report" />} />
    <Route path="/admin/marketing/sales-os" element={<RimandoAndamento da="sales-os" />} />
    <Route path="/admin/impostazioni/operazioni" element={<RimandoOperazioni><Dove /></RimandoOperazioni>} />
    <Route path="*" element={<Dove />} />
  </Routes></MemoryRouter>);
  return screen.getByTestId("dove").textContent;
}
const ANDAMENTO = "/admin/marketing/dashboard";

describe("i vecchi indirizzi delle pagine unite", () => {
  it.each([
    ["/admin/marketing/reportistica", `${ANDAMENTO}?sezione=riepilogo`],
    ["/admin/marketing/reportistica?sezione=videochiamate&per=ora&periodo=30", `${ANDAMENTO}?sezione=videochiamate&per=ora&periodo=30`],
    ["/admin/marketing/reportistica?tab=venditori", `${ANDAMENTO}?tab=venditori`],
    ["/admin/marketing/reportistica?tab=oggi", `${ANDAMENTO}?sezione=previsioni`],
    ["/admin/marketing/sales-os", `${ANDAMENTO}?sezione=previsioni`],
    ["/admin/marketing/sales-os?tab=stalled", `${ANDAMENTO}?sezione=previsioni&vista=stalled`],
    ["/admin/impostazioni/operazioni?tab=sync&registro=stripe", "/admin/salute?tab=sync&registro=stripe"],
    ["/admin/impostazioni/operazioni?tab=alert", "/admin/salute"],
    ["/admin/impostazioni/operazioni?tab=audit", "/admin/impostazioni/audit"],
    ["/admin/impostazioni/operazioni?tab=gdpr", "/admin/impostazioni/operazioni?tab=gdpr"],
  ])("%s → %s", (da, a) => { expect(apri(da)).toBe(a); });

  it("gli altri portano dritti alla scheda, senza due rimandi di fila", () => {
    const rotte = readFileSync("src/routes/adminRoutes.tsx", "utf8");
    for (const [via, dove] of [["connessioni", "/admin/salute?tab=connessioni"], ["sync-logs", "/admin/salute?tab=sync"], ["siti-google", "/admin/sito?scheda=google"], ["silvio", "/admin?vista=Silvio"], ["audit-log", "/admin/impostazioni/audit"], ["failure-alerts", "/admin/salute"]])
      expect(rotte).toContain(`<Route path="${via}" element={<Navigate to="${dove}" replace />} />`);
    expect(rotte).toContain('<Route path="siti" element={<PreserveQueryRedirect to="/admin/sito" addParams="scheda=google" />} />');
  });
});

it("una pagina dentro un'altra non ripete il titolo", () => {
  render(<MemoryRouter><PaginaAzienda titolo="Fuori" icona={Activity}>
    <PaginaIncorporata><PaginaAzienda titolo="Dentro" icona={Activity}>contenuto</PaginaAzienda></PaginaIncorporata>
  </PaginaAzienda></MemoryRouter>);
  expect(screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)).toEqual(["Fuori"]);
  expect(screen.getByText("contenuto")).toBeTruthy();
});
