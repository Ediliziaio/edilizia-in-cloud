// Nome di conto normalizzato, per riconoscere due conti equivalenti scritti in modo diverso
// («Compenso amministratore» e «Compensi amministratori», «Debiti v/Cassa Edile» e «Debiti verso
// Cassa Edile»). Stessa regola di private.conto_nome_normale nel database
// (20291227110000_conti_catalogo_motore_unico.sql): il test pagheContiCatalogo le confronta.
const VUOTE = new Set(
  "di del dei della delle degli dello da e ed per a al ai alla alle in su verso v il lo la i gli le un una".split(" "),
);

export function nomeConto(testo: string | null | undefined): string {
  return (testo ?? "")
    .toLowerCase()
    .replace(/[àá]/g, "a")
    .replace(/[èé]/g, "e")
    .replace(/[ìí]/g, "i")
    .replace(/[òó]/g, "o")
    .replace(/[ùú]/g, "u")
    .replaceAll("v/", " verso ")
    .replaceAll("c/", " conto ")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w && !VUOTE.has(w))
    .map((w) =>
      w === "cda"
        ? "amministrator"
        : w.length > 4 && /[aeiou]$/.test(w)
          ? w.slice(0, -1)
          : w,
    )
    .join(" ");
}
