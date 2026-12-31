import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { CalendarClock } from "lucide-react";
import AccountantLayout from "@/pages/accountant/AccountantLayout";
import { StudioPageHeader } from "@/components/accountant/StudioPageHeader";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "studio" } }) }));
vi.mock("@/components/admin/QuickLoginReturnBanner", () => ({ QuickLoginReturnBanner: (): null => null }));
vi.mock("@/hooks/accountant/useAccountantPortalData", () => ({
  useAccountantFirm: () => ({ data: { id: "s", name: "Studio" } }),
  useAccountantCompanies: () => ({ data: [] as never[] }),
  useAccountantNotifications: () => ({ data: [] as never[] }),
}));
vi.mock("@/hooks/accountant/useAccountantChangeRequests", () => ({ useMyChangeRequests: () => ({ data: [] as never[] }) }));

const larghezza = window.innerWidth;
afterEach(() => {
  cleanup();
  window.innerWidth = larghezza;
  document.body.classList.remove("eic-azienda", "eic-studio");
});

function apri() {
  return render(<MemoryRouter initialEntries={["/commercialista/scadenzario"]}>
    <AccountantLayout><StudioPageHeader title="Scadenzario" icon={CalendarClock} /></AccountantLayout>
  </MemoryRouter>);
}

it("applica lo stile anche ai portali e lo rimuove uscendo dallo studio", () => {
  const vista = apri();
  expect(document.body.matches(".eic-azienda.eic-studio")).toBe(true);
  expect(screen.getByRole("heading", { name: "Scadenzario" }).closest(".testata-pagina")).toBeTruthy();
  vista.unmount();
  expect(document.body.matches(".eic-azienda, .eic-studio")).toBe(false);
});

it("chiude il menu da telefono senza cambiare pagina", async () => {
  window.innerWidth = 375;
  apri();
  const menu = screen.getByRole("button", { name: "Apri il menu dello studio" });
  fireEvent.click(menu);
  fireEvent.click(await screen.findByRole("button", { name: "Chiudi il menu dello studio" }));
  expect(menu.getAttribute("aria-expanded")).toBe("false");
  expect(screen.getByRole("heading", { name: "Scadenzario" })).toBeTruthy();
});
