/** Congela la selezione prima che il form azzeri l'input. */
export function selezionaAllegati(files: FileList | File[], limiteMB: number) {
  const scelti = Array.from(files);
  return {
    accettati: scelti.filter((f) => f.size <= limiteMB * 1024 * 1024),
    esclusi: scelti.filter((f) => f.size > limiteMB * 1024 * 1024).map((f) => f.name),
  };
}
