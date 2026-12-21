import { describe, expect, it } from "vitest";
import colors from "tailwindcss/colors";
import config from "../../../tailwind.config";
import { tonoDellaFascia } from "@/lib/cruscottoMargine";

describe("l'arancione degli stati non segue il marchio", () => {
  const palette = config.theme.extend.colors as unknown as Record<string, Record<string, string>>;

  it("«allerta» è l'arancione di serie, fisso; «orange» prende i colori dell'azienda", () => {
    expect(palette.allerta[500]).toBe(colors.orange[500]);
    expect(palette.orange[500]).toContain("--brand-orange-500");
  });

  it("nella scala del margine ogni fascia resta distinguibile", () => {
    const barre = (["perdita", "basso", "medio", "buono"] as const).map((f) => tonoDellaFascia(f).barra);
    expect(new Set(barre).size).toBe(4);
    expect(barre.join(" ")).not.toContain("orange");
  });
});
