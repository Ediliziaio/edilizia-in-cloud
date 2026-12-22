import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { useMarketingSelection } from "@/hooks/useMarketingSelection";

it("ripristina i filtri dopo il caricamento e separa gli utenti", () => {
  const items = [{ id: "a" }, { id: "b" }];
  const a = { key: "agenda-a", items };
  const b = { key: "agenda-b", items };
  localStorage.removeItem(a.key);
  localStorage.removeItem(b.key);
  const { result, rerender } = renderHook(({ key, items }) => useMarketingSelection(key, items), { initialProps: a });
  expect(result.current[0]).toEqual(["a", "b"]);
  act(() => result.current[1](ids => ids.slice(1)));
  rerender(b);
  expect(result.current[0]).toEqual(["a", "b"]);
  act(() => result.current[1]([]));
  rerender({ ...a, items: [] });
  rerender(a);
  expect(result.current[0]).toEqual(["b"]);
  rerender(b);
  expect(result.current[0]).toEqual([]);
  act(() => result.current[1](["a", "b"]));
  rerender({ ...b, items: [...items, { id: "c" }] });
  expect(result.current[0]).toEqual(["a", "b", "c"]);
});
