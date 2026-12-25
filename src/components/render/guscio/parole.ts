/** Come si scrive una riga del riepilogo: le stesse parole dei pulsanti, separate da un punto. */
export type T = (frase: string, valori?: Record<string, string | number>) => string;

/** Il nome dell'opzione scelta, tradotto; niente se il valore non è fra le opzioni. */
export const nome = (opzioni: readonly { value: string | number; label: string }[], valore: string | number | null | undefined, t: T) => {
  const o = opzioni.find((x) => x.value === valore);
  return o ? t(o.label) : null;
};

export const unisci = (...parti: (string | number | null | undefined | false)[]) => parti.filter(Boolean).join(" · ");
