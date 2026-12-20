const rights = vi.hoisted(() => ({ read: true, queueRead: true, queue: true, overlaySend: true, key: "qa" }));
vi.mock("@/hooks/useWhatsAppAccess", () => ({ useWhatsAppAccess: () => rights }));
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
    action: string,
    _company: string,
    _params?: Record<string, unknown>,
  ) =>
    action === "list_queue"
      ? {
        jobs: [{
          id: "queued-a",
          status: "queued",
          purpose: "marketing",
          attempts: 0,
          max_attempts: 3,
          created_at: "2026-12-01T10:00:00Z",
          available_at: "2026-12-01T12:00:00Z",
          error: null as null,
        }, {
          id: "processing-a",
          status: "processing",
          purpose: "transactional",
          attempts: 1,
          max_attempts: 3,
          created_at: "2026-12-01T10:00:00Z",
          available_at: "2026-12-01T12:00:00Z",
          error: null as null,
        }],
      }
      : { ok: true }
  ),
}));
vi.mock(
  "@/hooks/useCompanyWhatsappLocale",
  () => ({ companyWaInvoke: api.invoke }),
);
import { CompanyWhatsappLocaleQueue } from "@/components/whatsapp-locale/CompanyWhatsappLocaleQueue";
const show = (canCancel = true) =>
  render(
    <QueryClientProvider
      client={new QueryClient({
        defaultOptions: { queries: { retry: false } },
      })}
    >
      <CompanyWhatsappLocaleQueue companyId="company-a" canCancel={canCancel} />
    </QueryClientProvider>,
  );
beforeEach(() => {
  api.invoke.mockClear();
  vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
describe("Tenant outgoing queue", () => {
  it("loads only the active company and cancels a pending job with its exact scope", async () => {
    show();
    const button = await screen.findByRole("button", { name: "Annulla invio" });
    expect(screen.getAllByRole("button", { name: "Annulla invio" }))
      .toHaveLength(1);
    expect(screen.getByText("queued-a")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", {name: "Programmato per"})).toBeInTheDocument();
    fireEvent.click(button);
    await waitFor(() =>
      expect(api.invoke).toHaveBeenCalledWith("cancel_queue", "company-a", {
        job_id: "queued-a",
      })
    );
    expect(api.invoke).toHaveBeenCalledWith("list_queue", "company-a");
  });
  it("does not expose mutations when cancellation is not allowed", async () => {
    show(false);
    await screen.findByText("In coda");
    expect(screen.queryByRole("button", { name: "Annulla invio" })).toBeNull();
  });
  it("honors cancellation of the confirmation dialog", async () => {
    vi.mocked(window.confirm).mockReturnValue(false);
    show();
    fireEvent.click(
      await screen.findByRole("button", { name: "Annulla invio" }),
    );
    expect(
      api.invoke.mock.calls.filter(([action]) => action === "cancel_queue"),
    ).toHaveLength(0);
  });
});
