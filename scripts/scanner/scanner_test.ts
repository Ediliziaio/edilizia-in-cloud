import { AiTurnControl } from "../../supabase/functions/_shared/aiTurnControl.ts";
import jpeg from "npm:jpeg-js@0.4.4";
import {
  preparaJpeg,
  dettaglioJpeg,
} from "../../supabase/functions/_shared/scannerJpeg.ts";
import { dettaglioQuantita } from "../../supabase/functions/_shared/dettaglioQuantita.ts";
import type { PassoLettura } from "../../supabase/functions/_shared/letturaDocumentoVerificata.ts";
function check(ok: unknown) {
  if (!ok) throw Error("Verifica fallita");
}
const w = 960,
  h = 1200,
  data = new Uint8Array(w * h * 4);
for (let y = 0; y < h; y++)
  for (let x = 0; x < w; x++) {
    const i = 4 * (y * w + x);
    const paper =
      x > 170 - y * 0.05 && x < 790 + y * 0.05 && y > 95 && y < 1105;
    const lum = paper
      ? x > 240 && x < 720 && y % 40 < 5
        ? 35
        : 234
      : 40 + ((x * y) % 20);
    data[i] = data[i + 1] = data[i + 2] = lum;
    data[i + 3] = 255;
  }
const bytes = new Uint8Array(
  jpeg.encode({ data, width: w, height: h }, 98).data,
);
Deno.test(
  "raddrizza una foto inclinata senza modificare i byte originali",
  async () => {
    const backup = bytes.slice(),
      out = await preparaJpeg(bytes);
    check(out !== bytes && out.length < bytes.length);
    check(backup.every((b, i) => bytes[i] === b));
    const result = jpeg.decode(out, { useTArray: true });
    check(
      result.width > 700 &&
        result.width < 900 &&
        result.height > 1000 &&
        result.height < 1130,
    );
  },
);
Deno.test("file non valido e coordinate fuori immagine", async () => {
  const f = Uint8Array.of(255, 216, 255, 1);
  check((await preparaJpeg(f)) === f);
  check((await dettaglioJpeg(bytes, [0.8, 0.5, 0.3, 0.1])) === null);
});
Deno.test(
  "il dettaglio è aggiunto solo per evidenza precisa nel tentativo mirato",
  async () => {
    const campo = "righe_merce.0.quantita";
    const e = {
      campo,
      pagina: 1,
      testo: "40",
      riquadro: [0.6, 0.5, 0.05, 0.03],
    };
    const passo = {
      tentativo: 1,
      controlloTempo: new AiTurnControl(),
      modalita: "campi",
      timeoutMs: 30000,
      pagine: [1],
      problemi: [{ campo, codice: "quantita_assente", messaggio: "controlla" }],
      precedente: { evidenze: [e] },
    } as PassoLettura;
    const originali = [{ bytes, mime: "image/jpeg", nome: "ddt.jpg" }];
    const parti = await dettaglioQuantita(originali, passo);
    check(
      parti.length === 2 &&
        parti[1].image_url?.url.startsWith("data:image/jpeg;base64,"),
    );
    for (const modifica of [
      { tentativo: 0 },
      { pagine: [] },
      { timeoutMs: 2000 },
      { modalita: "completa" },
      { precedente: { evidenze: [e, { ...e, testo: "30" }] } },
    ]) {
      check(
        (
          await dettaglioQuantita(originali, {
            ...passo,
            ...modifica,
          } as PassoLettura)
        ).length === 0,
      );
    }
  },
);
