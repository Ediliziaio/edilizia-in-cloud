export type Foto = { src: string; blob: Blob; formato: "16:9" | "9:16" };
export async function preparaFoto(blob: Blob, hd = false): Promise<Foto> {
  if (!/^image\/(png|jpeg|webp)$/.test(blob.type) || !blob.size || blob.size > 16 * 1024 ** 2) throw Error();
  const img = await createImageBitmap(blob);
  try {
    const w = img.width,
      h = img.height,
      oriz = w >= h;
    if (Math.min(w, h) < 360 || w * h > 36000000) throw Error();
    let pronto = blob;
    // Preserva il PNG approvato. Le altre proporzioni vengono ritagliate al centro e mostrate prima dell'invio.
    if (
      blob.type !== "image/png" ||
      blob.size > 2280000 ||
      Math.max(w, h) > (hd ? 1280 : 2400) ||
      Math.abs(w / h - (oriz ? 16 / 9 : 9 / 16)) > 0.003
    ) {
      const tela = document.createElement("canvas");
      const ctx = tela.getContext("2d");
      if (!ctx) throw Error();
      let lato = Math.min(hd ? 80 : 100, Math.floor(Math.min(w, h) / 9), Math.floor(Math.max(w, h) / 16));
      if (lato < 40) throw Error();
      do {
        tela.width = lato * (oriz ? 16 : 9);
        tela.height = lato * (oriz ? 9 : 16);
        const k = Math.max(tela.width / w, tela.height / h);
        ctx.drawImage(img, (tela.width - w * k) / 2, (tela.height - h * k) / 2, w * k, h * k);
        pronto = await new Promise<Blob>((ok, ko) =>
          tela.toBlob((b) => (b ? ok(b) : ko(Error())), "image/png"),
        );
        lato = Math.floor(lato * 0.84);
      } while (pronto.size > 2280000 && lato >= 40);
    }
    if (pronto.size > 2280000) throw Error();
    const src = await new Promise<string>((ok, ko) => {
      const reader = new FileReader();
      reader.onload = () => ok(String(reader.result));
      reader.onerror = () => ko(Error());
      reader.readAsDataURL(pronto);
    });
    return { src, blob: pronto, formato: oriz ? "16:9" : "9:16" };
  } finally {
    img.close();
  }
}
