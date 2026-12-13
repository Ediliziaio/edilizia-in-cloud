import { it, expect } from "vitest";
import {
  technicalRenderModuleSpecs as specs,
  applicaSceltaTecnica,
  cambiaOpzioneTecnica,
} from "@/lib/render/technicalRenderModules";
import {
  opzioniDelModulo,
  valoriApplicabili,
} from "../../../shared/render-technical/opzioni";
import { checkBrief } from "../../../shared/render-quality/verdict";
import {
  regionPrompt,
  readBoxes,
} from "../../../shared/render-quality/regions";
import {
  roomVisualChoices,
  changeRoomMaterial,
} from "../../../shared/render-references/roomVisualCatalog";
import { collectBathroomReferenceImages } from "../../../shared/render-references/bathroomReferences";
import { DEFAULT_BATHROOM_CONFIG as bath } from "@/components/render-bagno/defaultBathroomConfig";
import { buildFloorPrompt } from "../../../shared/render-floor/floorPromptBuilder";
import { FLOOR_REWRITER_PROFILE as profile } from "../../../supabase/functions/_shared/ai-provider/floorRewriterProfile";
it("distingue tutte le opzioni tecniche raggiungibili dal wizard", () => {
  let pairs = 0;
  for (const spec of Object.values(specs))
    for (const pre of spec.presets)
      for (const o of opzioniDelModulo(spec.id)) {
        const base = applicaSceltaTecnica(spec, spec.defaultConfig, {
          interventionPreset: pre.value,
        });
        const options = valoriApplicabili(o, pre.value);
        if (options.length < 2) continue;
        const qa = options.map((x) =>
          checkBrief(
            spec.id,
            cambiaOpzioneTecnica(spec, base, o.chiave, x.value),
          ),
        );
        expect(new Set(qa).size, pre.value + " " + o.chiave).toBe(
          options.length,
        );
        pairs++;
      }
  expect(pairs).toBeGreaterThanOrEqual(90);
});
it("limita la piscina alla sola operazione richiesta", () => {
  const config = {
    piscina: { sistema_bordo: "skimmer" },
    finiture: { coping: "travertino", superficie_ripristino: "deck_wpc" },
    comfort: { accesso: "scala" },
  };
  const removal = checkBrief("pool", {
    ...config,
    operazione: "remove_existing_pool",
  });
  expect(removal).toContain("deck_wpc");
  expect(removal).not.toMatch(/skimmer|travertino|scala/);
  const border = checkBrief("pool", {
    ...config,
    operazione: "change_coping_only",
  });
  expect(border).toContain("travertino");
  expect(border).not.toMatch(/skimmer|scala|deck_wpc/);
});
it("priorità alla canalina e alla parete girevole anche nel bagno completo", () => {
  for (const [section, details, match] of [
    ["doccia", { tipo: "walk_in", scarico: "canalina" }, "Canalina"],
    ["vasca", { tipo: "incassata", parete_doccia: "girevole" }, "Girevole"],
  ] as const) {
    const config = {
      ...bath,
      sostituzione: { ...bath.sostituzione, [section]: true },
      [section]: { ...bath[section], ...details, attivo: true },
    };
    expect(
      collectBathroomReferenceImages(config).some((x) =>
        x.filename.includes(match),
      ),
    ).toBe(true);
  }
  expect(
    checkBrief("bathroom", {
      doccia: { tipo: "semicircolare", scarico: "canalina" },
    }),
  ).toContain("scarico=piletta");
});
it("stesso campione di laminato prima e dopo il clic da ardesia", () => {
  const thumb = (pavimento: unknown) =>
    roomVisualChoices("floor_type", { pavimento }).find(
      (x) => x.value === "parquet_laminato",
    )?.photo?.filename;
  const before = thumb({
    tipo: "gres_porcellanato",
    effetto_visivo: "ardesia",
  });
  expect(before).toMatch(/Rovere/);
  expect(thumb(changeRoomMaterial("parquet_laminato"))).toBe(before);
  expect(roomVisualChoices("floor_effect")).toHaveLength(19);
});
it("normalizza le pose incompatibili e rifiuta il legno solo rimosso", () => {
  const gen = (tipo: string) =>
    buildFloorPrompt({
      tipo,
      pattern_posa: "esagonale",
      formato_piastrella: "30x60",
      larghezza_listello_mm: 180,
      lunghezza_listello_mm: 1200,
    });
  expect(gen("parquet_massello").userPrompt).not.toContain(
    "hexagonal tessellation",
  );
  expect(gen("gres_porcellanato").userPrompt).not.toContain("30x60");
  expect(
    profile.validate!(
      "Keep walls unchanged. Remove the wood, use porcelain concrete grid with 1/3 offset joints.",
      {
        nuovo_pavimento: {
          materiale: "gres_porcellanato",
          effetto: "legno",
          pattern_posa: "sfalsato_33",
        },
      },
    ),
  ).toContain("effect");
});
it("usa solo coordinate normalizzate e fa prevalere le esclusioni", () => {
  const keep = { kind: "keep", x: 15, y: 25, right: 60, bottom: 95 };
  const zone_foto = [
    keep,
    { ...keep, kind: "edit" },
    { ...keep, right: 5 },
    { ...keep, y: -1 },
    { ...keep, kind: "note" },
  ];
  expect(readBoxes(zone_foto)).toHaveLength(2);
  expect(regionPrompt({ zone_foto })).toContain("KEEP overrides EDIT");
  expect(regionPrompt({ zone_foto })).toContain("EDIT (15,25) to (60,95)");
  expect(regionPrompt({})).toBe("");
});
