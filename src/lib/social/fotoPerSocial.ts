/** Instagram accetta solo JPEG e foto non enormi: una foto di cantiere o un render si converte prima di caricarla. */
const LATO_MASSIMO = 2048;

export async function fotoPerSocial(file: File): Promise<File> {
  if (file.type === "image/jpeg" && file.size < 4 * 1024 * 1024) return file;
  try {
    const immagine = await createImageBitmap(file);
    const scala = Math.min(1, LATO_MASSIMO / Math.max(immagine.width, immagine.height));
    const tela = document.createElement("canvas");
    tela.width = Math.round(immagine.width * scala);
    tela.height = Math.round(immagine.height * scala);
    const disegno = tela.getContext("2d");
    if (!disegno) return file;
    // Un render trasparente in JPEG diventerebbe nero.
    disegno.fillStyle = "#fff";
    disegno.fillRect(0, 0, tela.width, tela.height);
    disegno.drawImage(immagine, 0, 0, tela.width, tela.height);
    immagine.close();
    const blob = await new Promise<Blob | null>((fatto) => tela.toBlob(fatto, "image/jpeg", 0.9));
    return blob ? new File([blob], file.name.replace(/\.\w+$/, ".jpg"), { type: "image/jpeg" }) : file;
  } catch {
    return file; // il browser non la legge: la controlla il caricamento, che dice cosa non va
  }
}
