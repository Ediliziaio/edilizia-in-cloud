import type { VoceArchivio } from "./archivio";

const percorsi = [
  { id: "titolare", titolo: "Titolare", obiettivo: "Configura l’azienda e verifica quanto rende la prima commessa.", tappe: [
    "1",
    "acc-nuovo-utente",
    "comm-nuova",
    "comm-guadagno",
  ] },
  { id: "tecnico", titolo: "Tecnico", obiettivo: "Parti dal preventivo accettato e controlla materiali, ore e avanzamento.", tappe: [
    "VEN-1830",
    "comm-fasi",
    "comm-piano-acquisti",
    "cant-rapportino-ufficio",
    "comm-sal",
  ] },
  { id: "operaio", titolo: "Operaio", obiettivo: "Trova il cantiere di domani e compila il rapportino dal telefono.", tappe: [
    "cant-telefono-domani",
    "cant-rapportino",
    "cant-ore-giorno-sbagliato",
  ] },
  { id: "amministrazione", titolo: "Amministrazione", obiettivo: "Collega la fattura al cantiere, verifica la scadenza e controlla il pagamento.", tappe: [
    "fatt-fornitore-su-commessa",
    "scad-da-pagare",
    "banca-abbina-fattura",
  ] },
  { id: "commerciale", titolo: "Commerciale", obiettivo: "Cerca il cliente e verifica quale preventivo ha accettato prima di aprire la commessa.", tappe: [
    "cli-nuovo",
    "VEN-1828",
    "VEN-1829",
    "VEN-1830",
  ] },
] as const;

export function percorsiPerRuolo(guide: VoceArchivio[]) {
  const indice = new Map(guide.map(g => [g.id, g]));
  return percorsi.flatMap(p => {
    const lezioni = p.tappe.map(id => indice.get(id)).filter((g): g is VoceArchivio => !!g);
    if (lezioni.length !== p.tappe.length) return [];
    return [{ id: "ruolo-" + p.id, titolo: p.titolo, testo: p.obiettivo, lezioni, gruppi: [{ guide: lezioni }] }];
  });
}
