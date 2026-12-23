import { describe, expect, it } from "vitest";
import { senzaTestoCercato } from "@/lib/analytics/posthog";

describe("Statistiche: il testo cercato non esce dall'app", () => {
  it.each([
    ["/admin/utenti?q=anna%40example.test", "/admin/utenti"],
    ["https://x.test/admin/utenti?q=anna%40example.test&vista=bloccati", "https://x.test/admin/utenti?vista=bloccati"],
    ["/admin/utenti?vista=attivi&q=%2B39000&pagina=2", "/admin/utenti?vista=attivi&pagina=2"],
    ["/admin/utenti?vista=attivi&q=anna#cima", "/admin/utenti?vista=attivi#cima"],
    ["/azienda?tab=q", "/azienda?tab=q"],
  ])("%s", (prima, dopo) => {
    expect(senzaTestoCercato({ $current_url: prima, n: 1 })).toEqual({ $current_url: dopo, n: 1 });
  });
});
