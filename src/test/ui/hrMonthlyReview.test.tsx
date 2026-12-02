import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { HrMonthlyReview } from "@/components/personale/HrMonthlyReview";

const state = vi.hoisted(() => ({
  query: { data: null, isPending: false, isError: false } as {
    data: { stato: string } | null; isPending: boolean; isError: boolean;
  },
  month: vi.fn(),
}));

vi.mock("@/hooks/useHrMonthClosure", () => ({
  useHrMonthClosure: (month: string) => {
    state.month(month);
    return { query: state.query };
  },
}));

afterEach(() => {
  cleanup();
  state.query = { data: null, isPending: false, isError: false };
  vi.clearAllMocks();
});

it("shows native closure metadata and opens the monthly workspace without offering a second closure", () => {
  state.query.data = { stato: "chiuso" };
  const open = vi.fn();
  render(<HrMonthlyReview mese="2026-09" onApri={open} />);
  expect(state.month).toHaveBeenCalledWith("2026-09");
  expect(screen.getByText("Mese HR chiuso")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Chiudi|Riapri/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Apri prospetto" }));
  expect(open).toHaveBeenCalledOnce();
});

it("distinguishes loading, failed status, and a successfully read open month", () => {
  const view = render(<HrMonthlyReview mese="2026-09" onApri={vi.fn()} />);
  expect(screen.getByText("Mese HR aperto")).toBeInTheDocument();
  state.query.isPending = true;
  view.rerender(<HrMonthlyReview mese="2026-09" onApri={vi.fn()} />);
  expect(screen.getByText("Lettura dello stato…")).toBeInTheDocument();
  state.query = { data: null, isPending: false, isError: true };
  view.rerender(<HrMonthlyReview mese="2026-09" onApri={vi.fn()} />);
  expect(screen.queryByText("Mese HR aperto")).toBeNull();
  expect(screen.getByText("Stato non disponibile")).toBeInTheDocument();
});
