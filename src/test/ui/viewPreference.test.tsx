import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useViewPreference } from "@/hooks/useViewPreference";

const auth = vi.hoisted(() => ({ user: { id: "mirco" }, effectiveCompany: { id: "solaria" } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth }));

it("ripristina il calendario anche chiuso, isolando azienda e persona", () => {
  const useWidth = () => useViewPreference<number>("agenda.width", 34);
  const a = renderHook(useWidth);
  act(() => a.result.current[1](46));
  a.unmount();
  const b = renderHook(useWidth);
  expect(b.result.current[0]).toBe(46);
  act(() => b.result.current[1](0));
  auth.user.id = "marco";
  b.rerender();
  expect(b.result.current[0]).toBe(34);
  auth.user.id = "mirco";
  auth.effectiveCompany.id = "altra";
  b.rerender();
  expect(b.result.current[0]).toBe(34);
  auth.effectiveCompany.id = "solaria";
  b.rerender();
  expect(b.result.current[0]).toBe(0);
});
