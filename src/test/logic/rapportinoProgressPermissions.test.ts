import { describe, expect, it } from "vitest";
import {
  assertReportProgressPermissions,
  REPORT_PROGRESS_DENIED,
} from "@/lib/campo/rapportinoProgressPermissions";

const base = {
  orderPercentage: 0,
  phasesWithChildren: new Set<string>(),
  phaseAllowed: () => false,
  orderAllowed: false,
};
describe("preserve report drafts while checking explicit progress decisions", () => {
  it("keeps hours-only correction of the exact saved declaration available after revocation", () => {
    const phases = [
      {
        phase_id: "f",
        percentuale: 50,
        sottofasi_avanzate: [{ id: "s", quantita: 2 }],
      },
    ];
    expect(() =>
      assertReportProgressPermissions({
        ...base,
        phases,
        previous: {
          phases: [
            {
              sottofasi_avanzate: [{ quantita: 2, id: "s" }],
              percentuale: 50,
              phase_id: "f",
            },
          ],
          orderPercentage: 0,
        },
      }),
    ).not.toThrow();
    expect(() =>
      assertReportProgressPermissions({
        ...base,
        phases: [{ ...phases[0], percentuale: 75 }],
        previous: { phases, orderPercentage: 0 },
      }),
    ).toThrow(REPORT_PROGRESS_DENIED);
  });
  it("keeps hours-only reports available", () =>
    expect(() =>
      assertReportProgressPermissions({ ...base, phases: [] }),
    ).not.toThrow());
  it("keeps worked-phase references with no progress available", () =>
    expect(() =>
      assertReportProgressPermissions({
        ...base,
        phases: [{ phase_id: "f", percentuale: 0 }],
      }),
    ).not.toThrow());
  it("does not silently remove a forbidden phase declaration", () => {
    const phases = [{ phase_id: "f", percentuale: 50 }];
    const before = structuredClone(phases);
    expect(() => assertReportProgressPermissions({ ...base, phases })).toThrow(
      REPORT_PROGRESS_DENIED,
    );
    expect(phases).toEqual(before);
  });
  it("does not silently remove a forbidden child quantity", () => {
    const phases = [
      {
        phase_id: "f",
        percentuale: 0,
        sottofasi_avanzate: [{ id: "s", quantita: 2 }],
      },
    ];
    const before = structuredClone(phases);
    expect(() =>
      assertReportProgressPermissions({
        ...base,
        phases,
        phasesWithChildren: new Set(["f"]),
      }),
    ).toThrow(REPORT_PROGRESS_DENIED);
    expect(phases).toEqual(before);
  });
  it("keeps the derived aggregate of child state ticks separate", () =>
    expect(() =>
      assertReportProgressPermissions({
        ...base,
        phases: [{ phase_id: "f", percentuale: 100 }],
        phasesWithChildren: new Set(["f"]),
      }),
    ).not.toThrow());
  it("checks individual child percentages too", () =>
    expect(() =>
      assertReportProgressPermissions({
        ...base,
        phases: [
          {
            phase_id: "f",
            percentuale: 0,
            sottofasi_avanzate: [{ id: "s", percentuale: 25 }],
          },
        ],
      }),
    ).toThrow(REPORT_PROGRESS_DENIED));
  it("does not invent a whole-order permission from phase access", () =>
    expect(() =>
      assertReportProgressPermissions({
        ...base,
        phases: [],
        orderPercentage: 25,
        phaseAllowed: () => true,
      }),
    ).toThrow(REPORT_PROGRESS_DENIED));
  it("keeps a legitimate whole-order declaration intact", () =>
    expect(() =>
      assertReportProgressPermissions({
        ...base,
        phases: [],
        orderPercentage: 25,
        orderAllowed: true,
      }),
    ).not.toThrow());
  it("accepts only the explicitly allowed phases, without partial mutation", () => {
    const phases = [
      { phase_id: "one", percentuale: 25 },
      { phase_id: "two", percentuale: 50 },
    ];
    const before = structuredClone(phases);
    expect(() =>
      assertReportProgressPermissions({
        ...base,
        phases,
        phaseAllowed: (id) => id === "one",
      }),
    ).toThrow(REPORT_PROGRESS_DENIED);
    expect(phases).toEqual(before);
    expect(() =>
      assertReportProgressPermissions({
        ...base,
        phases,
        phaseAllowed: () => true,
      }),
    ).not.toThrow();
  });
});
