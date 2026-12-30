import type { Richiesta } from "./modello";
export function consegne(richieste: Richiesta[], q = "", servizio = "") {
  const termine = q.trim().toLowerCase().replace(/^#/, "");
  return richieste
    .filter((r) => !servizio || r.servizio === servizio)
    .flatMap((r) =>
      r.eventi
        .filter(
          (e) => !e.interno && e.tipo === "consegna" && e.documento && e.file,
        )
        .map((e) => ({ e, r })),
    )
    .filter(({ r, e }) =>
      [
        r.id,
        r.voce,
        r.titolo,
        r.cantiere,
        r.risposte?.["Partita IVA"],
        e.file,
        e.mittente,
      ]
        .join(" ")
        .toLowerCase()
        .includes(termine),
    )
    .sort((a, b) => b.e.id - a.e.id);
}
