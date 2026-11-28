import { type AutoRaster, validaAutoRaster } from "../../../shared/planimetrie/autoRaster.ts";
import { puntoDentro, segmentiSiIncrociano } from "./geometria.ts";
import type { ElementoAI, LocaleAI, RispostaAI } from "./rispostaAI.ts";

/** Intersezione su unione: una lettura AI approssimata può includere o tagliare gli specchietti. */
function coincide(box: AutoRaster["box"], elemento: ElementoAI): boolean {
  if (elemento.tipo !== "auto") return false;
  const [sx, su, dx, giu] = box;
  const [x0, y0, x1, y1] = elemento.riquadro;
  const intersezione = Math.max(0, Math.min(dx, x1) - Math.max(sx, x0)) *
    Math.max(0, Math.min(giu, y1) - Math.max(su, y0));
  return intersezione / ((dx - sx) * (giu - su) + (x1 - x0) * (y1 - y0) - intersezione) > 0.35;
}

function usoDelLocale(locale: LocaleAI): "garage" | "interno" | "altro" {
  // Il lettore normalizza «Deposito» spesso come cantina e «Portico» come altro.
  // I nomi espliciti distinguono anche le piante in cui il campo destinazione è generico.
  if (/\b(portico|porticato|parcheggio|posto auto|cortile|piazzale|esterno)\b/i.test(locale.nome)) {
    return "altro";
  }
  if (/\b(deposito|rimessa)\s+(automezzi|veicoli|auto|furgoni)\b/i.test(locale.nome)) return "garage";
  if (/\b(deposito|ripostiglio|cantina|dispensa|guardaroba)\b/i.test(locale.nome)) return "interno";
  if (locale.destinazione === "garage") return "garage";
  if (["altro", "giardino", "terrazzo", "balcone", "ingresso"].includes(locale.destinazione)) {
    return "altro";
  }
  return "interno";
}

/** Accetta la traccia solo in un garage univoco e segnala un'ipotesi AI contraddetta dai locali. */
export function associaAutoAlGarage(r: RispostaAI, candidati: AutoRaster[]): RispostaAI {
  if (r.sistema !== "immagine") return r;
  const locali = r.locali.map((l) => ({
    piano: l.piano,
    nome: l.nome,
    uso: usoDelLocale(l),
    contorno: l.contorno.map(([x, y]) => ({ x, y })),
  }));
  const pianoUnicoSenzaNome = locali.every((l) => !l.piano);
  let elementi = [...(r.elementi ?? [])];
  const avvisi = new Set(r.avvisi ?? []);
  for (const auto of validaAutoRaster(candidati)) {
    const [sx, su, dx, giu] = auto.box;
    const angoli = [{ x: sx, y: su }, { x: dx, y: su }, { x: dx, y: giu }, { x: sx, y: giu }];
    const vani = locali.filter(({ contorno }) =>
      angoli.every((p) => puntoDentro(p, contorno)) &&
      angoli.every((p, i) =>
        !contorno.some((q, j) =>
          segmentiSiIncrociano(p, angoli[(i + 1) % 4], q, contorno[(j + 1) % contorno.length])
        )
      )
    );
    const [vano] = vani;
    const corrisponde = (e: ElementoAI) =>
      coincide(auto.box, e) &&
      (!e.piano || pianoUnicoSenzaNome || vani.some((v) => v.piano === e.piano));
    if (vani.length === 1 && vano.uso === "garage") {
      const e: ElementoAI = {
        tipo: "auto",
        riquadro: auto.box,
        lato_muro: auto.lato,
        piano: vano.piano,
        trattiSimbolo: auto.tratti,
      };
      const i = elementi.findIndex(corrisponde);
      if (i === -1) elementi.push(e);
      else {elementi = elementi.flatMap((prima, indice) =>
          indice === i ? [e] : corrisponde(prima) ? [] : [prima]
        );}
    } else if (
      (vani.length === 1 && vano.uso === "interno" ||
        vani.length > 1 && vani.some((v) => v.uso !== "altro")) &&
      elementi.some(corrisponde)
    ) {
      elementi = elementi.filter((e) => !corrisponde(e));
      const motivo = vani.length > 1 ? "ricade in più locali o piani" : `ricade in «${vano.nome}»`;
      avvisi.add(
        `Simbolo auto da verificare: ${motivo}. Controlla la posizione sulla tavola prima di inserirlo.`,
      );
    }
  }
  return { ...r, elementi, avvisi: [...avvisi] };
}
