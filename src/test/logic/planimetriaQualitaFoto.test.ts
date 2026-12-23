import { describe, expect, it } from "vitest";
import { difettiFoto } from "@/lib/planimetrie/qualitaFoto";

const L = 700, A = 500;
type Opzioni = { gradi?: number; sfoca?: number; carta?: number; tratto?: number };

/** Un foglio con due stanze: carta chiara, righe scure, eventualmente girato, sfocato o buio. */
function foglio({ gradi = 0, sfoca = 0, carta = 230, tratto = 40 }: Opzioni = {}) {
  let g = new Uint8Array(L * A).fill(carta);
  const c = Math.cos(gradi * Math.PI / 180), s = Math.sin(gradi * Math.PI / 180);
  const riga = (x1: number, y1: number, x2: number, y2: number) => {
    const n = Math.hypot(x2 - x1, y2 - y1) * 2;
    for (let i = 0; i <= n; i++) for (let d = -1; d <= 1; d++) {
      const x = x1 + (x2 - x1) * i / n + (y1 !== y2 ? d : 0), y = y1 + (y2 - y1) * i / n + (y1 === y2 ? d : 0);
      g[Math.round(x * s + y * c + A / 2) * L + Math.round(x * c - y * s + L / 2)] = tratto;
    }
  };
  riga(-240, -150, 240, -150); riga(-240, 150, 240, 150); riga(-240, -150, -240, 150); riga(240, -150, 240, 150); riga(0, -150, 0, 150);
  for (let k = 0; k < sfoca; k++) {
    const f = g.slice();
    for (let y = 1; y < A - 1; y++) for (let x = 1; x < L - 1; x++) {
      const i = y * L + x;
      f[i] = (g[i] * 2 + g[i - 1] + g[i + 1] + g[i - L] + g[i + L] + g[i - L - 1] + g[i - L + 1] + g[i + L - 1] + g[i + L + 1]) / 10;
    }
    g = f;
  }
  return g;
}
const difetti = (o?: Opzioni, lato = 2400) => difettiFoto(foglio(o), L, A, lato);

describe("controllo della foto prima della lettura", () => {
  it("una foto buona non dà avvisi", () => expect(difetti()).toEqual([]));
  it("una schermata CAD a fondo nero non è una foto buia né sfocata", () => expect(difetti({ carta: 0, tratto: 255 })).toEqual([]));
  it("segnala la foto rimpicciolita da WhatsApp", () => expect(difetti({}, 1024)).toEqual(["piccola"]));
  it("segnala la foto sfocata", () => expect(difetti({ sfoca: 40 })).toContain("sfocata"));
  it("segnala la foto buia", () => expect(difetti({ carta: 70, tratto: 12 })).toEqual(["buia"]));
  it.each([8, -7])("segnala il foglio girato di %i gradi", (gradi) => expect(difetti({ gradi })).toEqual(["storta"]));
  it("due gradi non bastano per chiedere un'altra foto", () => expect(difetti({ gradi: 2 })).toEqual([]));
});
