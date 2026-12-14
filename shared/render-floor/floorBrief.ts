import type { FloorRenderConfig } from "./types.ts";
import { PATTERN_DESCRIPTIONS } from "./promptFragments.ts";
export function floorBrief(config: FloorRenderConfig) {
  const spec = config.technical_specification,
    floor = config.legacy_config;
  const bond = floor.pattern_posa;
  return [
    "Floor constraints override conflicting sample geometry. Keep the same view and all non-target objects.",
    spec.materialDescription,
    spec.colorDescription,
    spec.woodEssenceDescription,
    spec.finishDescription,
    spec.isSeamless
      ? "Continuous surface: no joints or trace of the previous pattern."
      : [
          spec.formatRule,
          PATTERN_DESCRIPTIONS[bond],
          bond === "sfalsato_33"
            ? "Rows 1 and 4 align, rows 1 and 3 must not align."
            : bond === "a_correre"
              ? "Rows 1 and 3 align."
              : "",
          floor.fuga_larghezza_mm != null
            ? "Joint width " + floor.fuga_larghezza_mm + " mm."
            : "",
        ]
          .filter(Boolean)
          .join(" "),
    ...config.replacement_manifest.skirtingRules,
  ]
    .filter(Boolean)
    .join("\n");
}
