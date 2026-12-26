import { describe, expect, it } from "vitest";
import colors from "tailwindcss/colors";
import config from "../../../tailwind.config";
import { tonoDellaFascia } from "@/lib/cruscottoMargine";
import { getTicketStatusColor } from "@/lib/formatters";
import { TICKET_STATI } from "@/types/tickets";

describe("l'arancione degli stati non segue il marchio", () => {
  const palette = config.theme.extend.colors as unknown as Record<string, Record<string, string>>;

  it("«allerta» è l'arancione di serie, fisso; «orange» lo prende dal marchio solo dove marchio.css lo dice", () => {
    expect(palette.allerta[500]).toBe(colors.orange[500]);
    expect(palette.orange[500]).toContain("--marca-arancio-500");
  });

  it("nella scala del margine ogni fascia resta distinguibile", () => {
    const barre = (["perdita", "basso", "medio", "buono"] as const).map((f) => tonoDellaFascia(f).barra);
    expect(new Set(barre).size).toBe(4);
    expect(barre.join(" ")).not.toContain("orange");
  });

  it("lo stato di una richiesta di assistenza non prende il colore dei bottoni", () => {
    for (const stato of TICKET_STATI) {
      expect(getTicketStatusColor(stato.value).text, stato.value).not.toContain("--primary");
    }
    expect(getTicketStatusColor("aperto").text).not.toBe(getTicketStatusColor("risolto").text);
  });

  it("nessuno stato di una richiesta di assistenza è giallo o viola", () => {
    for (const stato of TICKET_STATI) {
      const tinta = Number(/^hsl\((\d+) /.exec(getTicketStatusColor(stato.value).text)?.[1] ?? 0);
      expect(tinta >= 40 && tinta <= 70, `${stato.value} giallo`).toBe(false);
      expect(tinta >= 225 && tinta <= 340, `${stato.value} viola`).toBe(false);
    }
  });
});
