import { expectedOutputSize } from "../../../supabase/functions/_shared/imageDimensions";
import { it, expect } from "vitest";
import { leggiDirezione, promptTour, movimentoValido } from "../../../shared/planimetrie/direzioneTour";
import { dimensioniTour, ritaglio } from "@/components/planimetrie/tred/montaggioTour";
import { firma, scegliVista } from "@/components/planimetrie/regiaAutomatica";
import { pianteDaPlanimetria, localeAllaPosizione } from "@/lib/planimetrie/tred";
import type { Planimetria } from "../../../shared/planimetrie/modello";
import bilocale from "../../../shared/planimetrie/esempi/bilocale.json";
it("accetta solo una scelta di regia consentita da un controllo superato", () => {
  expect(leggiDirezione('{"pass":true,"shot":"destra"}')).toBe("destra");
  for (const s of [
    '{"pass":false,"shot":"carrello"}',
    '{"pass":true,"shot":"constructor"}',
    '{"shot":"dettaglio"}',
    "testo",
  ])
    expect(leggiDirezione(s)).toBeUndefined();
  expect(movimentoValido("__proto__")).toBe(false);
  expect(promptTour("sinistra", true)).toContain("Track left");
  expect(promptTour("dettaglio", false)).not.toContain("flames");
});
it("mantiene il profilo condiviso e cambia solo la luce scelta", () => {
  const profilo = firma({ ora: "sera", stile: "moderno" });
  expect(profilo).toContain("oak");
  expect(profilo).toContain("2700");
  expect(firma({ ora: "giorno", stile: "moderno" })).toContain("oak");
});
it("seleziona tre inquadrature interne del bilocale", () => {
  const pianta = pianteDaPlanimetria(bilocale as unknown as Planimetria).fatto;
  expect(pianta.locali.length).toBeGreaterThanOrEqual(3);
  for (const l of pianta.locali.slice(0, 3)) {
    const v = scegliVista(
      { pianta, piano: "pt", locale: l.id, id: l.id, nome: "Demo", movimento: "zoom" },
      "fatto",
      "giorno",
    );
    expect(expectedOutputSize(v.larghezza, v.altezza)).toEqual({ width: v.larghezza, height: v.altezza });
    expect(ritaglio(v.larghezza, v.altezza, 1536, 864)).toEqual([0, -80, 1536, 1024]);
    expect(localeAllaPosizione(pianta, v.telecamera.posizione)).toBe(l.id);
  }
});
it("calcola tagli e risoluzioni senza stirare i fotogrammi", () => {
  expect(dimensioniTour("16:9", "uhd").larghezza).toBe(3840);
  expect(dimensioniTour("9:16", "full").altezza).toBe(1920);
  expect(dimensioniTour("1:1", "hd").larghezza).toBe(720);
  expect(ritaglio(1280, 720, 720, 720)).toEqual([-280, 0, 1280, 720]);
});
it("il recupero non ripete mai un invio incerto o già preso in carico", async () => {
  const { azioneClip } = await import("@/components/planimetrie/regiaAutomatica");
  for (const stato of ["attesa", "incerto", "completato", "fallito", "prenotato", "assente"])
    expect(azioneClip(stato, { reinvio: true })).toBe("recupera");
  expect(azioneClip("rifiutato", { inviata: true })).toBe("conferma");
  expect(azioneClip("rifiutato", { reinvio: true, inviata: false })).toBe("reinvio");
  expect(azioneClip("assente", {})).toBe("crea");
});
