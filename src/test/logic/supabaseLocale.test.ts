import { expect, it } from "vitest";
import { verificaSupabaseLocale, supabaseLocale } from "../../../config/viteSupabaseLocale";

it("non collega per errore lo sviluppo al progetto reale e lascia inalterata la build", () => {
  const prod = "https://RSBRGUHKODGNQFOMREVO.supabase.co./";
  expect(() => verificaSupabaseLocale(prod)).toThrow(/produzione/);
  expect(() => verificaSupabaseLocale(prod, "0")).toThrow(/produzione/);
  expect(() => verificaSupabaseLocale(prod, "1")).not.toThrow();
  expect(() => verificaSupabaseLocale("http://127.0.0.1:54321")).not.toThrow();
  expect(() => verificaSupabaseLocale("https://anteprima.supabase.co")).not.toThrow();
  expect(supabaseLocale().apply).toBe("serve");
});
