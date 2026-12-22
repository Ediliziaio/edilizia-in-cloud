type Persona = {
  id: string;
  nome: string | null;
  cognome: string | null;
  codice_fiscale: string | null;
  employee_id: string | null;
};
const lettere = (s: string) =>
  s
    .toUpperCase()
    .normalize("NFD")
    .replace(/[^A-Z]/g, "");
function parte(s: string, nome = false) {
  const l = lettere(s),
    c = l.replace(/[AEIOU]/g, "");
  if (!l) return "";
  if (nome && c.length >= 4) return c[0] + c[2] + c[3];
  return (c + l.replace(/[^AEIOU]/g, "") + "XXX").slice(0, 3);
}
// Il prefisso è solo un indizio. Solo un codice completo univoco abilita la conferma.
export function profiloBusta<T extends Persona>(
  profili: T[],
  cf: string | null | undefined,
  nome: string | null,
) {
  const codice = cf?.trim().toUpperCase();
  if (
    !codice ||
    !/^[A-Z]{6}[0-9LMNPQRSTUV]{2}[ABCDEHLMPRST][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]$/.test(
      codice,
    )
  )
    return null;
  const matches = profili.filter(
    (p) => p.codice_fiscale?.trim().toUpperCase() === codice,
  );
  const esatto = matches.length > 0;
  const candidati = esatto
    ? matches
    : profili.filter((p) => {
        const n = p.nome || "",
          c = p.cognome || "";
        return (
          parte(c) + parte(n, true) === codice.slice(0, 6) &&
          (!nome?.trim() ||
            [lettere(n + c), lettere(c + n)].includes(lettere(nome)))
        );
      });
  if (candidati.length !== 1) return null;
  const persona = candidati[0];
  if (!persona.employee_id || (!esatto && persona.codice_fiscale?.trim()))
    return null;
  return { persona, esatto };
}
