import { spawnSync } from "node:child_process";

// La stessa immagine sta su tre depositi pubblici. public.ecr.aws conta gli scaricamenti per
// indirizzo e i computer di GitHub condividono il loro con tutti: il 24/12/2026 ha risposto
// "toomanyrequests: Data limit exceeded" a cinque pubblicazioni su main, senza colpa del codice.
const DEPOSITI = ["public.ecr.aws", "ghcr.io", "docker.io"];
const PAUSE = [5, 10, 15];

// Solo il rifiuto per il limite si riprova e fa cambiare deposito: ogni altro errore emerge subito.
// Docker 28 scrive "toomanyrequests", Docker 29 a volte solo la frase del deposito.
export function limiteRegistro({ status, error, stderr }) {
  return status > 0 && !error &&
    /too\s*many\s*requests|(?:rate|data) (?:limit|exceed)|retry-after|\b429\b/i.test(stderr ?? "");
}

const dockerVero = (argomenti) =>
  spawnSync("docker", argomenti, { encoding: "utf8", timeout: 240_000, maxBuffer: 2 * 1024 * 1024 });
const pausaVera = (secondi) => spawnSync("sleep", [String(secondi)]);

/**
 * Fa trovare `nome` su questo computer, da qualunque deposito arrivi, e restituisce il deposito.
 * Si scarica per versione e poi si confronta l'impronta: chi cambia una e dimentica l'altra viene
 * fermato, invece di usare l'immagine vecchia col nome nuovo.
 */
export function preparaImmagine(nome, impronta, { docker = dockerVero, pausa = pausaVera, scrivi = console.log } = {}) {
  const verificata = (immagine) => {
    const { status, stdout } = docker(["image", "inspect", "--format", "{{json .RepoDigests}}", immagine]);
    if (status !== 0) return false;
    const trovate = [...new Set((JSON.parse(stdout) ?? []).map((riferimento) => riferimento.split("@")[1]))];
    if (!trovate.includes(impronta)) {
      throw new Error(`Immagine ${immagine}: impronta diversa. Attesa ${impronta}, trovata ${trovate.join(", ") || "nessuna"}.`);
    }
    return true;
  };

  if (verificata(nome)) {
    scrivi(`Immagine ${nome}: già su questo computer, impronta verificata.`);
    return "questo computer";
  }
  for (const deposito of DEPOSITI) {
    const copia = nome.replace(/^[^/]+/, deposito);
    let esito = docker(["pull", "--quiet", copia]);
    for (const secondi of PAUSE) {
      if (!limiteRegistro(esito)) break;
      pausa(secondi);
      esito = docker(["pull", "--quiet", copia]);
    }
    if (limiteRegistro(esito)) {
      scrivi(`${deposito} rifiuta l'immagine per il limite di scaricamento, dopo ${PAUSE.length + 1} tentativi.`);
      continue;
    }
    // Chi usa l'immagine la cerca col nome di public.ecr.aws, anche con --pull=never: quel nome lo
    // prende solo una copia già verificata.
    if (esito.status === 0 && copia !== nome && verificata(copia)) esito = docker(["tag", copia, nome]);
    if (esito.status !== 0 || !verificata(nome)) {
      const motivo = esito.error?.message || esito.stderr?.trim() || "non si trova dopo lo scaricamento";
      throw new Error(`Immagine ${nome} non scaricata da ${deposito}: ${motivo}`);
    }
    scrivi(`Immagine ${nome}: arrivata da ${deposito}, impronta verificata.`);
    return deposito;
  }
  throw new Error(`Immagine ${nome} non scaricata: ${DEPOSITI.join(", ")} la rifiutano per il limite di scaricamento.`);
}
