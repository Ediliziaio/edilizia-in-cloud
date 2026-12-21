import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CompanyOrdersTrend } from "@/components/admin/company/CompanyOrdersTrend";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("misura il trend ordini al primo layout e dopo il ridimensionamento senza dimensioni negative", () => {
  const warn = vi.spyOn(console, "warn");
  let resize: (width: number) => void = () => { throw new Error("Observer non registrato"); };
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: ResizeObserverCallback) {
      resize = width => callback([{ contentRect: new DOMRect(0, 0, width, 260) } as ResizeObserverEntry], this);
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  });

  const { container } = render(<CompanyOrdersTrend chartData={[
    { month: "Gen", count: 2, value: 100 },
    { month: "Feb", count: 3, value: 200 },
  ]} />);
  for (const width of [320, 740]) {
    act(() => resize(width));
    const chart = container.querySelector("svg.recharts-surface");
    expect(chart?.getAttribute("width")).toBe(String(width));
    expect(chart?.getAttribute("height")).toBe("260");
  }
  expect(warn.mock.calls.flat().join(" ")).not.toContain("of chart should be greater than 0");
});
