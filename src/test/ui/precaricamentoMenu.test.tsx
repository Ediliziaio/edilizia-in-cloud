import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { NavLink } from "@/components/NavLink";
import { preloadRoute } from "@/lib/routePreload";

const loaded = vi.hoisted(() => vi.fn());
vi.mock("@/pages/azienda/OrdersList", () => { loaded("orders"); return { default: (): null => null }; });
vi.mock("@/pages/azienda/Warehouse", () => { loaded("warehouse"); return { default: (): null => null }; });
vi.mock("@/pages/azienda/Tesoreria", () => { loaded("cash"); return { default: (): null => null }; });

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  loaded.mockClear();
});

it("ignora il passaggio rapido e precarica una sola volta se ci si ferma", async () => {
  vi.useFakeTimers();
  render(<MemoryRouter><NavLink to="/azienda/ordini?tab=lista">Commesse</NavLink></MemoryRouter>);
  const link = screen.getByRole("link");
  fireEvent.mouseEnter(link);
  fireEvent.mouseLeave(link);
  await vi.advanceTimersByTimeAsync(200);
  await vi.dynamicImportSettled();
  expect(loaded).not.toHaveBeenCalled();
  fireEvent.mouseEnter(link);
  await vi.advanceTimersByTimeAsync(130);
  await vi.dynamicImportSettled();
  expect(loaded).toHaveBeenCalledWith("orders");
  fireEvent.focus(link);
  await vi.dynamicImportSettled();
  expect(loaded).toHaveBeenCalledTimes(1);
});

it("annulla il timer allo smontaggio e anticipa il caricamento al tocco", async () => {
  vi.useFakeTimers();
  const view = render(<MemoryRouter><NavLink to="/azienda/magazzino">Magazzino</NavLink></MemoryRouter>);
  fireEvent.mouseEnter(screen.getByRole("link"));
  view.unmount();
  await vi.advanceTimersByTimeAsync(200);
  await vi.dynamicImportSettled();
  expect(loaded).not.toHaveBeenCalled();
  render(<MemoryRouter><NavLink to="/azienda/magazzino">Magazzino</NavLink></MemoryRouter>);
  fireEvent.pointerDown(screen.getByRole("link"), {button: 0, pointerType: "touch"});
  await vi.advanceTimersByTimeAsync(0);
  await vi.dynamicImportSettled();
  expect(loaded).toHaveBeenCalledWith("warehouse");
});

it("rispetta risparmio dati, rete assente e connessioni lente", async () => {
  for (const info of [{onLine:false}, {connection:{saveData:true}}, {connection:{effectiveType:"slow-2g"}}]) {
    vi.stubGlobal("navigator", info);
    preloadRoute("/azienda/tesoreria");
    await Promise.resolve();
    await vi.dynamicImportSettled();
    expect(loaded).not.toHaveBeenCalled();
  }
  vi.unstubAllGlobals();
  preloadRoute("/azienda/tesoreria");
  await Promise.resolve();
  await vi.dynamicImportSettled();
  expect(loaded).toHaveBeenCalledWith("cash");
});
