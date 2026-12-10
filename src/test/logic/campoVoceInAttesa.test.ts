import { describe, expect, it } from "vitest";
import { chiaveVoceInAttesa, voceDelContesto } from "@/lib/campo/voceInAttesa";
const contesto = { companyId: "A", userId: "u1", orderId: "o1", workDay: "2026-12-03" };
const voce = { ...contesto, versione: 2, blob: new Blob(["audio"], { type: "audio/webm" }), durata: 10, tipo: "audio/webm" };
describe("Audio in attesa appartiene a un contesto completo", () => {
  it("recupera solo la stessa azienda, persona, cantiere e giornata", () => {
    expect(voceDelContesto(voce, contesto)).toBe(true);
    for (const campo of ["companyId", "userId", "orderId", "workDay"] as const) {
      const altro = { ...contesto, [campo]: "altro" };
      expect(chiaveVoceInAttesa(altro)).not.toBe(chiaveVoceInAttesa(contesto));
      expect(voceDelContesto(voce, altro)).toBe(false);
    }
  });
  it("non attribuisce a chi entra una registrazione legacy senza proprietario", () => {
    expect(voceDelContesto({ blob: voce.blob, durata: 10, tipo: "audio/webm" }, contesto)).toBe(false);
  });
  it.each([null, {}, { ...voce, versione: 1 }, { ...voce, blob: new Blob() }, { ...voce, durata: NaN }, { ...voce, durata: 181 }, { ...voce, tipo: "text/plain" }])("rifiuta bozza malformata %j", value => {
    expect(voceDelContesto(value, contesto)).toBe(false);
  });
});
