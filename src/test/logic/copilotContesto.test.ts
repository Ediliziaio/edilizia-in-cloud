import { expect, it } from "vitest";
import { contestoAutorizzato, resolveSilvioPageContext } from "@/hooks/useSilvioPageContext";
import { diagnosticaPagina } from "../../../supabase/functions/_shared/diagnosticaPagina";

it("nega il riferimento se il permesso manca o viene revocato", () => {
  const page = resolveSilvioPageContext("/azienda/scadenzario?cliente=demo");
  expect(contestoAutorizzato(page, { canViewScadenzario: true })?.route_path).toBe("/azienda/scadenzario");
  expect(contestoAutorizzato(page, {})).toBeNull();
  expect(contestoAutorizzato(page, { canViewScadenzario: false })).toBeNull();
});
it("non inoltra suffissi liberi né riconosce prefissi simili", () => {
  expect(resolveSilvioPageContext("/azienda/magazzino/nome-privato")?.route_path).toBe("/azienda/magazzino");
  expect(resolveSilvioPageContext("/azienda/magazzinoAltro")).toBeNull();
  expect(resolveSilvioPageContext("/azienda/clienti/1778464d-0839-4011-a3f8-d267f7c9120fxx")).toBeNull();
});
it("non ricava la pagina dal testo della segnalazione", () => {
  expect(diagnosticaPagina("riservato", null)).toMatchObject({ error_name: "Error", url: "Non condivisa" });
  expect(diagnosticaPagina("TypeError", "/azienda/ordini/demo?x")).toMatchObject({ error_name: "TypeError", url: "/azienda/ordini" });
});
