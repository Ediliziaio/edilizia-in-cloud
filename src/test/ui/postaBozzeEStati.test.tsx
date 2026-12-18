import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

/** Bozze separate per conversazione, pausa/riprendi del solo brand: con un database finto. */
const { invoca, scritture, inCoda } = vi.hoisted(() => ({
  invoca: vi.fn(), scritture: [] as Array<{ tabella: string; valori: Record<string, unknown>; filtri: string[] }>,
  inCoda: { righe: [] as Array<{ enrollment_id: string }> },
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), message: vi.fn() }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: invoca },
    from: (tabella: string) => {
      const filtri: string[] = [];
      let scrittura = false;
      const q: Record<string, unknown> = {
        update: (valori: Record<string, unknown>) => { scrittura = true; scritture.push({ tabella, valori, filtri }); return q; },
        select: () => q,
        eq: (c: string, v: unknown) => { filtri.push(`${c}=${String(v)}`); return q; },
        in: (c: string, v: unknown[]) => { filtri.push(`${c} in ${v.join(",")}`); return q; },
        then: (ok: (r: unknown) => unknown) => Promise.resolve({
          data: scrittura ? [{ id: "e1" }] : inCoda.righe, error: null }).then(ok),
      };
      return q;
    },
  },
}));

import { MOTIVO_PAUSA, useLeadActions, useReplyComposer } from "@/components/admin/outreach/useOutreachConversations";

const involucro = () => {
  const client = new QueryClient();
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
};
beforeEach(() => { invoca.mockReset(); scritture.length = 0; inCoda.righe = []; });

it("ogni conversazione tiene la sua bozza", () => {
  const { result, rerender } = renderHook(({ k }) => useReplyComposer("az", k), { initialProps: { k: "a" }, wrapper: involucro() });
  act(() => result.current.setReplyText("Le telefono domani"));
  rerender({ k: "b" });
  expect(result.current.replyText).toBe("");
  rerender({ k: "a" });
  expect(result.current.replyText).toBe("Le telefono domani");
});

it("una bozza AI in ritardo finisce nella conversazione da cui è stata chiesta", async () => {
  let arriva: (v: unknown) => void = () => undefined;
  invoca.mockReturnValue(new Promise((r) => { arriva = r; }));
  const { result, rerender } = renderHook(({ k }) => useReplyComposer("az", k), { initialProps: { k: "a" }, wrapper: involucro() });
  let attesa: Promise<void> = Promise.resolve();
  act(() => { attesa = result.current.draftWithAi({ contactId: "c1", messages: [] }); });
  rerender({ k: "b" });
  await act(async () => { arriva({ data: { draft: "Bozza per A" }, error: null }); await attesa; });
  expect(result.current.replyText).toBe("");
  rerender({ k: "a" });
  expect(result.current.replyText).toBe("Bozza per A");
});

it("il testo parte protetto: un «<» non si mangia la frase", async () => {
  invoca.mockResolvedValue({ data: { ok: true }, error: null });
  const { result } = renderHook(() => useReplyComposer("az", "a"), { wrapper: involucro() });
  act(() => result.current.setReplyText("Uw <1,3\nSaluti"));
  await act(() => result.current.sendReply({ contactId: "c1", senderId: "s1" }));
  expect(invoca).toHaveBeenCalledWith("outreach-reply-send", { body: { body: "Uw &lt;1,3<br>Saluti", contact_id: "c1", sender_account_id: "s1" } });
  expect(result.current.replyText).toBe("");
});

it("«Riprendi» rimette in coda solo le email tolte con «Pausa», delle iscrizioni indicate", async () => {
  inCoda.righe = [{ enrollment_id: "e1" }];
  const { result } = renderHook(() => useLeadActions("az"), { wrapper: involucro() });
  await act(() => result.current.resumeSequence.mutateAsync({ contactId: "c1", enrollmentIds: ["e1"] }));
  expect(scritture[0]).toMatchObject({ tabella: "outreach_send_queue", valori: { status: "queued" } });
  expect(scritture[0].filtri).toEqual(expect.arrayContaining(["enrollment_id in e1", "status=cancelled", `last_error=${MOTIVO_PAUSA}`]));
  expect(scritture[1]).toMatchObject({ tabella: "outreach_enrollments", valori: { status: "active" } });
});

it("senza email in attesa la sequenza resta in pausa e lo dice", async () => {
  const { result } = renderHook(() => useLeadActions("az"), { wrapper: involucro() });
  act(() => result.current.resumeSequence.mutate({ contactId: "c1", enrollmentIds: ["e1"] }));
  await waitFor(() => expect(result.current.resumeSequence.isError).toBe(true));
  expect(scritture.some((s) => s.tabella === "outreach_enrollments")).toBe(false);
});
