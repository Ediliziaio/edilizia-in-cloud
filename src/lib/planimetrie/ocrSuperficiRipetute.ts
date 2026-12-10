/** Confronta il simbolo di unità riconosciuto sulla pagina con le sue ripetizioni.
 * I numeri sono sempre letti dai singoli ritagli, mai dedotti dal modello di locale. */
export type RettangoloOcr = { left: number; top: number; right: number; bottom: number };
export type RigaOcr = { text: string; confidence: number; rect: RettangoloOcr };
export type MotoreOcr = {
  loadModel(bytes: ArrayBuffer): void;
  loadImage(img: ImageData): void;
  setVariable(name: string, value: string): void;
  getTextBoxes(unit: "line" | "word"): RigaOcr[];
  destroy(): void;
};

export function leggiSuperficiRipetute(img: ImageData, parole: RigaOcr[], scala: number, motore: MotoreOcr): RigaOcr[] {
  if (typeof OffscreenCanvas === "undefined") return [];
  const seme = parole.filter((p) => /^mq\.?$/i.test(p.text.trim()) && p.confidence >= .55)
    .sort((a, b) => b.confidence - a.confidence)[0];
  if (!seme) return [];
  const { width, height, data } = img;
  const sx = Math.max(0, Math.floor(seme.rect.left / scala) - 1),
    sy = Math.max(0, Math.floor(seme.rect.top / scala) - 1);
  const w = Math.min(width - sx, Math.ceil(seme.rect.right / scala) + 1 - sx),
    h = Math.min(height - sy, Math.ceil(seme.rect.bottom / scala) + 1 - sy);
  if (w < 8 || h < 4 || w > 90 || h > 45) return [];
  const grigio = new Uint8Array(width * height);
  for (let i = 0; i < grigio.length; i++) {
    grigio[i] = .299 * data[4 * i] + .587 * data[4 * i + 1] + .114 * data[4 * i + 2];
  }
  const offsets: number[] = [], toni: number[] = [];
  const passo = Math.max(1, Math.floor(h / 12));
  for (let y = 0; y < h; y += passo) {
    for (let x = 0; x < w; x += passo) {
      offsets.push(y * width + x);
      toni.push(grigio[(sy + y) * width + sx + x]);
    }
  }
  const n = toni.length, media = toni.reduce((a, b) => a + b, 0) / n;
  const norma = Math.sqrt(toni.reduce((s, v) => s + (v - media) ** 2, 0));
  if (norma < 10 * Math.sqrt(n)) return [];
  const scuro = offsets[toni.indexOf(Math.min(...toni))], chiaro = offsets[toni.indexOf(Math.max(...toni))];
  const possibili: Array<{ x: number; y: number; score: number }> = [];
  for (let y = 0; y <= height - h; y++) {
    for (let x = 0; x <= width - w; x++) {
      const pos = y * width + x;
      if (grigio[pos + chiaro] - grigio[pos + scuro] < 35) continue;
      let somma = 0, quadrati = 0, prodotto = 0;
      for (let k = 0; k < n; k++) {
        const v = grigio[pos + offsets[k]];
        somma += v;
        quadrati += v * v;
        prodotto += v * (toni[k] - media);
      }
      const score = prodotto / (norma * Math.sqrt(Math.max(1, quadrati - somma * somma / n)));
      if (score >= .86 && possibili.length < 1500) possibili.push({ x, y, score });
    }
  }
  const trovati: typeof possibili = [];
  for (const p of possibili.sort((a, b) => b.score - a.score)) {
    if (trovati.length >= 100) break;
    if (!trovati.some((q) => Math.abs(p.x - q.x) < w && Math.abs(p.y - q.y) < h)) trovati.push(p);
  }
  if (!trovati.length) return [];
  const originale = new OffscreenCanvas(width, height);
  originale.getContext("2d")!.putImageData(img, 0, 0);
  const foglio = new OffscreenCanvas(300, 64 * trovati.length),
    ctx = foglio.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, foglio.width, foglio.height);
  ctx.imageSmoothingQuality = "high";
  const regioni = trovati.map(({ x, y, score }, i) => {
    const left = Math.min(width - 1, x + w - 1), top = Math.max(0, Math.round(y - h * .45));
    const bottom = Math.min(height, Math.ceil(y + h * 1.15));
    let right = Math.min(width, Math.round(left + w * 2)), ultimoInchiostro = -1;
    for (let col = left; col < right; col++) {
      let minimo = 255;
      for (let row = Math.max(0, Math.floor(y - h * .15)); row < Math.min(height, Math.ceil(y + h * .85)); row++) {
        minimo = Math.min(minimo, grigio[row * width + col]);
      }
      if (minimo < 215) ultimoInchiostro = col;
      else if (ultimoInchiostro >= left && col - ultimoInchiostro > Math.max(2, h * .26)) {
        right = col;
        break;
      }
    }
    const scalaRiga = Math.min(2.8, 42 / (bottom - top));
    ctx.drawImage(
      originale,
      left,
      top,
      right - left,
      bottom - top,
      12,
      64 * i + 10,
      (right - left) * scalaRiga,
      (bottom - top) * scalaRiga,
    );
    return { x, y, left, top, scalaRiga, score };
  });
  motore.setVariable("tessedit_pageseg_mode", "6");
  motore.loadImage(ctx.getImageData(0, 0, foglio.width, foglio.height));
  const numeri: RigaOcr[] = [];
  for (const r of motore.getTextBoxes("word")) {
    // La virgola o il punto devono essere presenti nella rilettura del numero.
    if (!/^\d{1,5}[.,]\d{1,2}$/.test(r.text.trim()) || r.confidence < .7) continue;
    const i = Math.floor((r.rect.top + r.rect.bottom) / 128), regione = regioni[i];
    if (!regione || r.rect.left > 12 + w * .65 * regione.scalaRiga) continue;
    numeri.push({
      text: "mq. " + r.text.trim(),
      confidence: Math.min(r.confidence, regione.score),
      rect: {
        left: regione.x,
        top: Math.min(regione.y, regione.top + (r.rect.top - 64 * i - 10) / regione.scalaRiga),
        right: regione.left + (r.rect.right - 12) / regione.scalaRiga,
        bottom: Math.max(regione.y + h, regione.top + (r.rect.bottom - 64 * i - 10) / regione.scalaRiga),
      },
    });
  }
  // Il valore può essere già stato letto come parola anche quando l'unità sulla stessa riga era incerta.
  for (const p of parole) {
    if (p.confidence < .7 || !/^\d{1,5}[.,]\d{1,2}$/.test(p.text.trim())) continue;
    const x = p.rect.left / scala, cy = (p.rect.top + p.rect.bottom) / (2 * scala);
    const regione = regioni.find((r) =>
      x >= r.left - h * .22 && x <= r.left + h * .9 && Math.abs(cy - r.y - h / 2) <= h * .65
    );
    if (regione) {
      numeri.push({
        text: "mq. " + p.text.trim(),
        confidence: Math.min(p.confidence, regione.score),
        rect: {
          left: regione.x,
          top: Math.min(regione.y, p.rect.top / scala),
          right: p.rect.right / scala,
          bottom: Math.max(regione.y + h, p.rect.bottom / scala),
        },
      });
    }
  }
  return numeri;
}
