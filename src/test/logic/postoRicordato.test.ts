import { renderHook } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import { usePostoRicordato } from "@/lib/mobile/postoRicordato";

const leggi = (presente: boolean | undefined, chiave = "a") => renderHook(() => usePostoRicordato(chiave, presente)).result.current;
beforeEach(() => localStorage.clear());

it("la prima volta, finché non si sa, non tiene nessun posto", () => expect(leggi(undefined)).toBe(false));
it("se l'ultima volta c'era tiene il posto mentre si aspetta, ma solo per quella chiave", () => {
  leggi(true);
  expect(leggi(undefined)).toBe(true);
  expect(leggi(undefined, "b")).toBe(false);
});
it("la risposta del server vince sul ricordo e lo corregge", () => {
  leggi(true);
  expect(leggi(false)).toBe(false);
  expect(leggi(undefined)).toBe(false);
});
