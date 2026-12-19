import { it, expect } from "vitest";
import sharp from "sharp";
import { buildFloorPrompt } from "../../../shared/render-floor/floorPromptBuilder";
import { normalizeFloorLegacyConfig as normalize } from "../../../shared/render-floor/floorRenderConfig";
import { effectPalette } from "../../../shared/render-floor/effects";
import { FLOOR_REWRITER_PROFILE as profile } from "../../../supabase/functions/_shared/ai-provider/floorRewriterProfile";
import {
  qualityAudit,
  renderVerdict,
  checkBrief,
} from "../../../shared/render-quality/verdict";
it("verifica 14 supporti e 19 effetti, compresi i dati di sessioni precedenti", () => {
  const fixed: Record<string, string> = {
    parquet_massello: "legno",
    parquet_prefinito: "legno",
    marmo: "marmo",
    pietra_naturale: "pietra",
    cotto: "cotto",
    cemento_resina: "resina",
    resina_continua: "resina",
    microcemento: "resina",
    moquette: "tessile",
    terrazzo_veneziano: "terrazzo",
  };
  expect(Object.keys(effectPalette)).toHaveLength(19);
  for (const tipo of [
    ...Object.keys(fixed),
    "gres_porcellanato",
    "laminato",
    "vinile_lvt",
    "ceramica",
  ])
    for (const effetto_visivo of Object.keys(effectPalette)) {
      const c = normalize({
        tipo,
        effetto_visivo,
        colore_nome: "Gres cemento grigio chiaro",
      });
      expect(c.tipo).toBe(tipo);
      expect(c.effetto_visivo).toBe(
        tipo === "microcemento" && effetto_visivo === "cemento"
          ? "cemento"
          : (fixed[tipo] ?? effetto_visivo),
      );
      const p = buildFloorPrompt(c);
      expect(
        p.validation.isValid,
        tipo + " " + effetto_visivo + JSON.stringify(p.validation),
      ).toBe(true);
      expect(p.userPrompt).not.toContain("undefined");
      if (c.effetto_visivo !== "cemento")
        expect(p.userPrompt).not.toContain("Gres cemento grigio chiaro");
    }
  expect(
    normalize({ tipo: "marmo", colore_nome: "Luna speciale" }).colore_nome,
  ).toBe("Luna speciale");
});
it("scarta riscritture che perdono materiale, effetto o passo", () => {
  const compact = {
    nuovo_pavimento: {
      materiale: "gres_porcellanato",
      effetto: "legno",
      pattern_posa: "sfalsato_33",
    },
  };
  expect(
    profile.validate!("Keep furniture, concrete grid with joints", compact),
  ).toEqual(expect.arrayContaining(["material", "effect", "layout"]));
  expect(
    profile.validate!(
      "Keep furniture, porcelain wood with 1/3 offset joints",
      compact,
    ),
  ).toBeNull();
  expect(
    profile.validate!(
      "Keep furniture, porcelain wood with 1/3 offset joints and 50% shift",
      compact,
    ),
  ).toContain("contradictory offset");
});
it("controlla la posizione delle fughe sul file effettivo", async () => {
  const { data, info } = await sharp(
    "public/render-references/floors/Posa-Terzo-BN.webp",
  )
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  for (const [i, x] of [50, 150, 250, 50].entries()) {
    const k = (40 + 80 * i) * info.width + x;
    expect(data[k]).toBeLessThan(data[k + 25]);
  }
});
it("distingue esito, mancata verifica e campi privati", () => {
  const qa = { modelUsed: "demo", checked: true, pass: false };
  expect(renderVerdict(qualityAudit(qa, 1))).toBe("review");
  expect(renderVerdict(qualityAudit({ ...qa, pass: true }, 2))).toBe(
    "verified",
  );
  for (const v of [
    null,
    { pass: true },
    { checked: true, pass: "false" },
    qualityAudit({ ...qa, checked: false }, 2),
  ])
    expect(renderVerdict(v)).toBe("unavailable");
  const brief = checkBrief("bathroom", {
    doccia: { scarico: "lineare" },
    note: "privato",
    vasca: { attivo: false, tipo: "escluso" },
  });
  expect(brief).toContain("doccia.scarico=lineare");
  expect(brief).not.toMatch(/privato|escluso/);
});
