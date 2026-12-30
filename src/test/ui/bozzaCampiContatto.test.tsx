import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useBozzaCampiContatto } from "@/hooks/useBozzaCampiContatto";
import { campiPerSezione } from "@/lib/custom-fields/schedaContatto";

afterEach(cleanup);
const campi = [
  { id: "a", name: "Disponibile", field_type: "text", is_required: true },
  { id: "b", name: "Orari", field_type: "multiselect", anagrafica: { mostraSe: { campo: "a", contiene: "sì" } } },
  { id: "c", name: "Email", field_type: "email" },
];
const monta = () => renderHook((id: string) => useBozzaCampiContatto(id, campi, new Map([["a", "No"]])), { initialProps: "1" });

it("apre le domande dipendenti subito e salva solo le modifiche in un unico invio", async () => {
  const { result } = monta();
  const invia = vi.fn(async () => {});
  expect(campiPerSezione(campi, result.current.valore, {}).altri).toHaveLength(2);
  act(() => result.current.cambia("a", "Sì"));
  expect(campiPerSezione(campi, result.current.valore, {}).altri).toHaveLength(3);
  act(() => result.current.cambia("b", ["Mattina", "Sera"]));
  await act(async () => { await Promise.all([result.current.salva(invia), result.current.salva(invia)]); });
  expect(invia).toHaveBeenCalledTimes(1);
  expect(invia).toHaveBeenCalledWith([{ field_id: "a", value: "Sì" }, { field_id: "b", value: '["Mattina","Sera"]' }]);
  expect(result.current.totale).toBe(0);
});

it("blocca tutto su errori di validazione, conserva le risposte se il server fallisce e isola i contatti", async () => {
  const { result, rerender } = monta();
  const invia = vi.fn(async () => { throw new Error(); });
  act(() => { result.current.cambia("a", ""); result.current.cambia("c", "errore"); });
  await act(() => result.current.salva(invia));
  expect(result.current.errore).toContain("Disponibile");
  act(() => result.current.cambia("a", "No"));
  await act(() => result.current.salva(invia));
  expect(result.current.errore).toContain("Email");
  expect(invia).not.toHaveBeenCalled();
  act(() => result.current.cambia("c", "test@example.org"));
  await act(() => result.current.salva(invia));
  expect(result.current.valore("c")).toBe("test@example.org");
  expect(result.current.totale).toBe(1);
  rerender("2");
  expect(result.current.totale).toBe(0);
  expect(result.current.valore("c")).toBe("");
});
