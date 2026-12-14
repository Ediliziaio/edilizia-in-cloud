const formats = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};
export const attachmentBudget = 5 * 1024 * 1024;
export type CampaignFile = { name: string; size: number; digest: string };
export function checkFiles(files: readonly { name: string; size: number }[]) {
  if (
    files.length > 10 ||
    files.reduce((n, f) => n + f.size, 0) > attachmentBudget
  ) {
    throw Error("Puoi allegare fino a 10 file per un totale di 5 MB.");
  }
  const names = new Set<string>();
  for (const f of files) {
    const name = f.name.toLowerCase();
    if (
      !Number.isSafeInteger(f.size) || f.size <= 0 || name.length > 150 ||
      /[\x00-\x1f\x7f/\\"<>]/.test(name) ||
      !/^.+\.(pdf|png|jpe?g|xlsx)$/.test(name)
    ) {
      throw Error("Allegato non valido. Usa PDF, PNG, JPG o XLSX.");
    }
    if (names.has(name)) throw Error("Due allegati hanno lo stesso nome.");
    names.add(name);
  }
}
export function readFiles(raw: unknown): CampaignFile[] {
  if (raw === undefined) return [];
  if (
    !Array.isArray(raw) ||
    raw.some((f) =>
      !f || typeof f.name !== "string" || typeof f.digest !== "string" ||
      !/^[a-f0-9]{64}$/.test(f.digest)
    )
  ) {
    throw Error("Elenco allegati non valido");
  }
  checkFiles(raw);
  return raw.map(({ name, size, digest }) => ({ name, size, digest }));
}
export function filePath(company: string, file: CampaignFile) {
  if (!/^[a-f0-9-]{36}$/i.test(company)) throw Error("Azienda non valida");
  readFiles([file]);
  return company + "/campaigns/" + file.digest;
}
export async function fileDigest(bytes: ArrayBuffer) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (n) => n.toString(16).padStart(2, "0"),
  ).join("");
}
export async function campaignAttachments(
  company: string,
  raw: unknown,
  download: (key: string) => Promise<Blob | null>,
) {
  const result: { filename: string; content: string; type: string }[] = [];
  for (const file of readFiles(raw)) {
    const blob = await download(filePath(company, file));
    if (!blob || blob.size !== file.size) {
      throw Error("Allegato mancante o incompleto");
    }
    const buffer = await blob.arrayBuffer();
    if (await fileDigest(buffer) !== file.digest) {
      throw Error("Allegato modificato");
    }
    const bytes = new Uint8Array(buffer);
    let text = "";
    for (let i = 0; i < bytes.length; i += 8192) {
      text += String.fromCharCode(...bytes.subarray(i, i + 8192));
    }
    const ext = file.name.split(".").pop()!
      .toLowerCase() as keyof typeof formats;
    result.push({
      filename: file.name,
      content: btoa(text),
      type: formats[ext],
    });
  }
  return result;
}
