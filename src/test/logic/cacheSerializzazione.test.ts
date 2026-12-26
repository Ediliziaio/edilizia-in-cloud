import { QueryClient } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { shouldPersistQuerySafe } from "@/lib/queryPersister";

afterEach(() => vi.unstubAllGlobals());

it("verifica una sola volta lo stesso stato e ricontrolla i dati aggiornati", () => {
  const client = new QueryClient();
  const key = ["company-branding", "azienda"];
  const clone = vi.fn((data: unknown) => {
    if (typeof data === "function") throw new Error("non clonabile");
    return data;
  });
  vi.stubGlobal("structuredClone", clone);
  client.setQueryData(key, { name: "prima" });
  const query = client.getQueryCache().find({ queryKey: key })!;
  for (let i = 0; i < 100; i++) expect(shouldPersistQuerySafe(query)).toBe(true);
  expect(clone).toHaveBeenCalledTimes(1);
  client.setQueryData(key, () => (): null => null);
  expect(shouldPersistQuerySafe(query)).toBe(false);
  expect(shouldPersistQuerySafe(query)).toBe(false);
  client.setQueryData(key, { name: "dopo" });
  expect(shouldPersistQuerySafe(query)).toBe(true);
  expect(clone).toHaveBeenCalledTimes(3);
  client.clear();
});
