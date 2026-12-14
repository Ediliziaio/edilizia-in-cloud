import { elenco } from "./indiceComuni.ts";
type Sede = {
  indirizzo_comune?: unknown;
  indirizzo_cap?: unknown;
  indirizzo_provincia?: unknown;
  indirizzo_nazione?: unknown;
};
const chiave = (s: unknown) =>
  String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const province = new Map<string, string>();
const comuni = new Map<string, { cap: string; sigla: string; regione: string }[]>();
const capNoti = new Set<string>();
for (const riga of elenco.split("\n")) {
  const [nome, cap, sigla, provincia, regione] = riga.split("|");
  province.set(sigla, sigla);
  province.set(chiave(provincia), sigla);
  capNoti.add(cap);
  const k = chiave(nome);
  const lista = comuni.get(k) ?? [];
  lista.push({ cap, sigla, regione });
  comuni.set(k, lista);
}
export function sedeFiscale(s: Sede) {
  const paese = String(s.indirizzo_nazione ?? "").trim().toUpperCase();
  if (paese && paese !== "IT" && paese !== "ITALIA") return {};
  const nome = chiave(s.indirizzo_comune);
  const cap = String(s.indirizzo_cap ?? "").trim();
  const raw = String(s.indirizzo_provincia ?? "").trim();
  const sigla = province.get(chiave(raw));
  const righe = comuni.get(nome) ?? [];
  const esatte = righe.filter((r) => r.cap === cap);
  const scelte = esatte.length ? esatte : righe;
  if (raw && !sigla) return { errore: "Provincia non riconosciuta. Inserisci il nome o la sigla." };
  if (sigla && scelte.length && !scelte.some((r) => r.sigla === sigla)) {
    return { errore: "La provincia non corrisponde al comune e al CAP. Verifica la sede." };
  }
  if (cap && righe.length && !esatte.length && capNoti.has(cap)) {
    return { errore: "Il CAP corrisponde a un altro comune. Verifica la sede." };
  }
  const unica = new Set(scelte.map((r) => r.sigla)).size === 1 ? scelte[0]?.sigla : undefined;
  const valore = sigla || unica;
  if (nome && !valore) {
    return { errore: "Specifica la provincia. Il comune e il CAP non la identificano con certezza." };
  }
  return { sigla: valore, regione: scelte.find((r) => r.sigla === valore)?.regione };
}
export function normalizzaSede<T extends Sede>(s: T): T {
  const { sigla } = sedeFiscale(s);
  return sigla ? { ...s, indirizzo_provincia: sigla } : s;
}
