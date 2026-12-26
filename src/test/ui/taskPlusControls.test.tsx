import { afterEach, beforeEach, it, expect, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { usePendingDelete } from "@/components/attivita/usePendingDelete";
import { useTableLayout } from "@/components/attivita/useTableLayout";
const events = vi.hoisted(() => ({ undo: () => {}, dismiss: vi.fn() }));
vi.mock("sonner", () => ({
  toast: Object.assign(
    (_: string, o: { action: { onClick: () => void } }) => {
      events.undo = o.action.onClick;
      return 1;
    },
    { dismiss: events.dismiss },
  ),
}));
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
});
it("non cancella due volte e attende la finestra di ripristino", () => {
  const remove = vi.fn();
  const { result } = renderHook(() => usePendingDelete("company"));
  result.current("a", remove);
  result.current("a", remove);
  vi.advanceTimersByTime(14999);
  expect(remove).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(remove).toHaveBeenCalledTimes(1);
});
it("annulla su richiesta, cambio azienda o uscita", () => {
  const remove = vi.fn();
  const { result, rerender, unmount } = renderHook(
    (id) => usePendingDelete(id),
    { initialProps: "a" },
  );
  result.current("1", remove);
  events.undo();
  vi.advanceTimersByTime(15000);
  result.current("2", remove);
  rerender("b");
  vi.advanceTimersByTime(15000);
  result.current("3", remove);
  unmount();
  vi.advanceTimersByTime(15000);
  expect(remove).not.toHaveBeenCalled();
});
it("ricorda la colonna bloccata solo per il profilo attivo", () => {
  const { result, rerender } = renderHook((id) => useTableLayout(id), {
    initialProps: "a",
  });
  // Il titolo nasce bloccato: la tabella scorre di lato e senza non si sa di quale riga si parla.
  expect(result.current.pinned).toBe(true);
  act(() => result.current.toggle());
  expect(result.current.pinned).toBe(false);
  rerender("b");
  expect(result.current.pinned).toBe(true);
  rerender("a");
  expect(result.current.pinned).toBe(false);
});
