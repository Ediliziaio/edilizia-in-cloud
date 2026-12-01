import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const api = vi.hoisted(() => ({
  invoke: vi.fn(async (
    _action: string,
    _company: string,
    _params?: Record<string, unknown>,
  ) => ({
    suppressions: [{
      recipient_phone: "393339876543",
      reason: "STOP",
      suppressed_at: "2026-12-01T10:00:00Z",
      version: 7,
    }],
  })),
}));
vi.mock(
  "@/hooks/useCompanyWhatsappLocale",
  () => ({ companyWaInvoke: api.invoke }),
);
import { CompanyWhatsappSuppressionAdmin } from "@/components/whatsapp-locale/CompanyWhatsappSuppressionAdmin";
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider
    client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
  >
    {children}
  </QueryClientProvider>
);
const show = async () => {
  render(<CompanyWhatsappSuppressionAdmin companyId="company-a" />, {
    wrapper,
  });
  fireEvent.click(
    screen.getByText("Opposizioni WhatsApp e nuove richieste di contatto"),
  );
  await screen.findByText(/\+393339876543 · STOP/);
};
beforeEach(() => api.invoke.mockClear());
afterEach(cleanup);
describe("Documented administrative opt-out release", () => {
  it("requires a reference and explicit confirmation, then passes the exact displayed version and company", async () => {
    await show();
    fireEvent.click(
      screen.getByRole("button", { name: /Registra nuova richiesta/ }),
    );
    const button = screen.getByRole("button", { name: "Rimuovi opposizione" });
    expect(button).toBeDisabled();
    fireEvent.change(
      screen.getByLabelText("Riferimento della nuova richiesta"),
      { target: { value: "Richiesta cliente, ticket42" } },
    );
    expect(button).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(button);
    await waitFor(() =>
      expect(api.invoke).toHaveBeenCalledWith(
        "admin_release_suppression",
        "company-a",
        {
          phone: "393339876543",
          version: 7,
          confirmed: true,
          reference: "Richiesta cliente, ticket42",
        },
      )
    );
  });
  it("does not offer an automatic START or one-click reset and searches within its company", async () => {
    await show();
    expect(
      api.invoke.mock.calls.filter(([a]) => a === "admin_release_suppression"),
    ).toHaveLength(0);
    fireEvent.change(screen.getByLabelText("Cerca numero con opposizione"), {
      target: { value: "+393339876543" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Cerca" }));
    await waitFor(() =>
      expect(api.invoke).toHaveBeenCalledWith(
        "admin_list_suppressions",
        "company-a",
        { phone: "+393339876543" },
      )
    );
  });
});
