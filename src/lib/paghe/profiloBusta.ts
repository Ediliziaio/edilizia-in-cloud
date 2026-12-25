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

/**
 * Il codice letto sulla busta si può copiare sul profilo proposto solo se l'indizio regge anche
 * senza il nome: un solo profilo dell'azienda con quel prefisso, nessuno con quel codice.
 * È la stessa regola di `paghe_completa_cf_da_busta`, che la ricontrolla sul server.
 */
export function completabileDaBusta<T extends Persona>(
  profili: T[],
  proposta: { persona: T; esatto: boolean } | null,
  cf: string | null | undefined,
) {
  const codice = cf?.trim().toUpperCase();
  if (!proposta || proposta.esatto || !codice || proposta.persona.codice_fiscale?.trim()) return false;
  if (profili.some((p) => p.codice_fiscale?.trim().toUpperCase() === codice)) return false;
  return (
    profili.filter((p) => parte(p.cognome || "") + parte(p.nome || "", true) === codice.slice(0, 6)).length === 1
  );
}

const CONTRATTI_DA_DIPENDENTE = new Set([
  "indeterminato",
  "determinato",
  "apprendistato",
  "part_time",
  "stagionale",
  "interinale",
]);

/**
 * Una busta con un lordo e senza contributi del dipendente è il prospetto di un collaboratore o di
 * un amministratore: su un profilo con contratto da dipendente è quasi sempre la persona sbagliata,
 * oppure il contratto del profilo da correggere. Solo un avviso: non blocca l'abbinamento.
 */
export function incoerenzaBusta(
  dati: unknown,
  tipoContratto: string | null | undefined,
): string | null {
  if (!tipoContratto || !CONTRATTI_DA_DIPENDENTE.has(tipoContratto)) return null;
  const d = (dati && typeof dati === "object" ? dati : {}) as Record<string, unknown>;
  const lordo = Number(d.lordo),
    contributi = Number(d.contributi_dipendente ?? 0);
  if (!Number.isFinite(lordo) || lordo <= 0) return null;
  if (Number.isFinite(contributi) && contributi > 0) return null;
  return "La busta non ha contributi a carico del dipendente: sembra il prospetto di un collaboratore o di un amministratore, ma il profilo ha un contratto da dipendente. Controlla la persona o il contratto del profilo.";
}
