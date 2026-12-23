import { act, cleanup, render } from "@testing-library/react";
import { Navigate, Outlet, RouterProvider, createMemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it } from "vitest";
import { paginaPrimaDelleImpostazioni, useRicordaPrimaDelleImpostazioni } from "@/hooks/usePrimaDelleImpostazioni";

function Cornice() { useRicordaPrimaDelleImpostazioni(); return <Outlet />; }
const apri = (da: string) => {
  const router = createMemoryRouter([{ path: "/admin", element: <Cornice />, children: [
    { path: "marketing/lead-forms", element: <Navigate to="/admin/impostazioni/integrazioni?apri=meta" replace /> },
    { path: "*", element: null },
  ] }], { initialEntries: [da] });
  render(<RouterProvider router={router} />);
  return (via: string, replace = false) => act(async () => { await router.navigate(via, { replace }); });
};
beforeEach(() => sessionStorage.clear());
afterEach(cleanup);

it("riporta alla pagina da cui si è entrati, anche dopo aver girato fra le impostazioni", async () => {
  const vai = apri("/admin/aziende?stato=attive");
  await vai("/admin/impostazioni/integrazioni");
  await vai("/admin/impostazioni/integrazioni?x=1", true);
  await vai("/admin/impostazioni/calendari");
  expect(paginaPrimaDelleImpostazioni()).toBe("/admin/aziende?stato=attive");
});

it("il vecchio indirizzo «Moduli lead Meta» non viene ricordato: si torna alla pagina vera", async () => {
  const vai = apri("/admin/aziende");
  await vai("/admin/marketing/lead-forms");
  expect(paginaPrimaDelleImpostazioni()).toBe("/admin/aziende");
});

it("aperto direttamente dal vecchio indirizzo si torna alla dashboard; la memoria sporca di prima non conta", async () => {
  sessionStorage.setItem("admin:prima-delle-impostazioni", "/admin/marketing/lead-forms");
  apri("/admin/marketing/lead-forms");
  await act(async () => {});
  expect(paginaPrimaDelleImpostazioni()).toBe("/admin");
});
