/** Logo dell'agenzia pronto per la stampa: al massimo 480×160, dentro la riga del database. */
export const LOGO_MASSIMO = 300_000;

export async function preparaLogo(file: File): Promise<string> {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) throw new Error("Il logo deve essere un’immagine PNG, JPG o WebP.");
  if (file.size > 10 * 1024 * 1024) throw new Error("Il logo pesa più di 10 MB.");
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => { throw new Error("L’immagine non si apre: prova con un altro file."); });
    for (const lato of [480, 320, 200]) {
      const scala = Math.min(1, lato / img.naturalWidth, lato / 3 / img.naturalHeight);
      const tela = document.createElement("canvas");
      tela.width = Math.max(1, Math.round(img.naturalWidth * scala));
      tela.height = Math.max(1, Math.round(img.naturalHeight * scala));
      tela.getContext("2d")?.drawImage(img, 0, 0, tela.width, tela.height);
      const dati = tela.toDataURL("image/png"); // PNG tiene la trasparenza
      if (dati.length <= LOGO_MASSIMO) return dati;
    }
    throw new Error("Il logo è troppo pesante: prova con un’immagine più semplice.");
  } finally {
    URL.revokeObjectURL(url);
  }
}
