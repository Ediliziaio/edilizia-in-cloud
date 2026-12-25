import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { normalizeTelefono } from "@/hooks/superadmin/useCsvImport";
import { linkWhatsApp } from "@/components/clients/AzioniContattoScheda";

it("il 39 si aggiunge quando manca, anche ai cellulari che cominciano per 39", () => {
  const casi: Array<[string, string]> = [
    ["333 123 4567", "393331234567"], ["391 234 5678", "393912345678"], ["393 123 4567", "393931234567"],
    ["+39 333 1234567", "393331234567"], ["0039 333 1234567", "393331234567"], ["39 391 2345678", "393912345678"],
    ["+41 79 123 45 67", "41791234567"], ["035 123456", "39035123456"],
  ];
  for (const [scritto, atteso] of casi) expect(linkWhatsApp(scritto), scritto).toBe(`https://wa.me/${atteso}`);
  expect(linkWhatsApp("")).toBeNull();
});

it("l'importazione CSV mette il prefisso anche ai cellulari 39x", () => {
  expect(normalizeTelefono("391 234 5678")).toBe("+393912345678");
  expect(normalizeTelefono("+39 333 1234567")).toBe("+393331234567");
  expect(normalizeTelefono("333 1234567")).toBe("+393331234567");
});

it("i compositori usano la regola comune del prefisso", () => {
  for (const f of ["src/components/clients/CustomerComposeBar.tsx", "src/pages/azienda/conversazioni/ConversazioneComposer.tsx"]) {
    const s = readFileSync(f, "utf8");
    expect(s, f).toContain("linkWhatsApp(");
    expect(s, f).not.toContain("https://wa.me/");
  }
});

it("chiedere una firma non scrive nel diario che il contratto è firmato", () => {
  expect(readFileSync("src/components/orders/OrderSignatureCard.tsx", "utf8")).not.toContain("order_events");
});
