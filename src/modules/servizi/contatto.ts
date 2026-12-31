import type { Scheda } from "./modello";
export function soloContatto(s: Scheda) {
  return (
    s.modalita !== "API" &&
    (s.modalita === "Consulenza" ||
      ["legale", "fisco", "marketing", "sito", "incassi", "numeri"].includes(
        s.id,
      )) &&
    !s.campi?.some((f) => f.obbligatorio)
  );
}
export function datiContatto(
  nome: string,
  canale: "Telefono" | "Email",
  recapito: string,
  nota: string,
) {
  return {
    Tipo: "Richiesta di contatto",
    Referente: nome.trim(),
    [canale]: recapito.trim(),
    Nota: nota.trim(),
  };
}
