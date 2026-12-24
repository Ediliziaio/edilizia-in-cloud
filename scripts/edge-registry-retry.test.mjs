import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { limiteRegistro, preparaImmagine } from "./edge-registry-retry.mjs";

const ECR = "public.ecr.aws/supabase/edge-runtime:v1";
const GHCR = "ghcr.io/supabase/edge-runtime:v1";
const HUB = "docker.io/supabase/edge-runtime:v1";
const IMPRONTA = `sha256:${"a".repeat(64)}`;
const ALTRA = `sha256:${"b".repeat(64)}`;
const LIMITE = "Error response from daemon: toomanyrequests: Data limit exceeded";
// Come le scrivono Docker 28 (la prima) e Docker 29 (le altre), secondo il deposito e il punto del rifiuto.
const FRASI_DEL_LIMITE = [
  LIMITE,
  "error from registry: Data limit exceeded",
  "error from registry: Rate exceeded",
  "error from registry: You have reached your unauthenticated pull rate limit. https://www.docker.com/increase-rate-limit",
  "error from registry: retry-after: 96.526µs, allowed: 44000/minute",
  "unexpected status from HEAD request to https://public.ecr.aws/v2/supabase/edge-runtime/manifests/v1: 429 Too Many Requests",
];
const quattro = (immagine) => Array(4).fill(immagine);

// Tre depositi e un magazzino locale. Ogni deposito risponde un'impronta (scaricata) o un errore;
// l'ultima risposta dell'elenco vale anche per i tentativi dopo.
function dockerFinto({ ecr = [IMPRONTA], ghcr = [IMPRONTA], hub = [IMPRONTA], locali = {} } = {}) {
  const risposte = { "public.ecr.aws": [...ecr], "ghcr.io": [...ghcr], "docker.io": [...hub] };
  const finto = { scaricate: [], pause: [], righe: [], locali };
  const docker = ([comando, ...resto]) => {
    const immagine = resto.at(-1);
    if (comando === "tag") locali[immagine] = locali[resto[0]];
    if (comando === "image") {
      if (!(immagine in locali)) return { status: 1, stdout: "", stderr: "No such image" };
      return { status: 0, stdout: JSON.stringify([`deposito@${locali[immagine]}`]), stderr: "" };
    }
    if (comando === "pull") {
      finto.scaricate.push(immagine);
      const elenco = risposte[immagine.split("/")[0]];
      const risposta = elenco.length > 1 ? elenco.shift() : elenco[0];
      if (!risposta.startsWith("sha256:")) return { status: 1, stdout: "", stderr: risposta };
      locali[immagine] = risposta;
    }
    return { status: 0, stdout: "", stderr: "" };
  };
  finto.prepara = () => preparaImmagine(ECR, IMPRONTA, {
    docker, pausa: (secondi) => finto.pause.push(secondi), scrivi: (riga) => finto.righe.push(riga),
  });
  return finto;
}

test("riconosce solo il rifiuto per il limite", () => {
  for (const stderr of FRASI_DEL_LIMITE) {
    assert.equal(limiteRegistro({ status: 1, stderr }), true);
    assert.equal(limiteRegistro({ status: 0, stderr }), false);
    assert.equal(limiteRegistro({ status: null, stderr, error: new Error("timeout") }), false);
  }
  for (const stderr of ["permission denied", "manifest unknown", "no space left on device", undefined]) {
    assert.equal(limiteRegistro({ status: 1, stderr }), false);
  }
});

test("se il primo deposito risponde non si va altrove", () => {
  const finto = dockerFinto();
  assert.equal(finto.prepara(), "public.ecr.aws");
  assert.deepEqual([finto.scaricate, finto.pause], [[ECR], []]);
  assert.deepEqual(finto.righe, [`Immagine ${ECR}: arrivata da public.ecr.aws, impronta verificata.`]);
});

test("un limite che passa entro i tentativi resta sul primo deposito", () => {
  const finto = dockerFinto({ ecr: [LIMITE, LIMITE, IMPRONTA] });
  assert.equal(finto.prepara(), "public.ecr.aws");
  assert.deepEqual([finto.scaricate, finto.pause], [[ECR, ECR, ECR], [5, 10]]);
});

test("limite: dopo i tentativi il secondo deposito, col nome originale", () => {
  const finto = dockerFinto({ ecr: [LIMITE] });
  assert.equal(finto.prepara(), "ghcr.io");
  assert.deepEqual([finto.scaricate, finto.pause], [[...quattro(ECR), GHCR], [5, 10, 15]]);
  assert.equal(finto.locali[ECR], IMPRONTA);
  assert.deepEqual(finto.righe, [
    "public.ecr.aws rifiuta l'immagine per il limite di scaricamento, dopo 4 tentativi.",
    `Immagine ${ECR}: arrivata da ghcr.io, impronta verificata.`,
  ]);
});

test("se rifiuta anche il secondo si arriva al terzo", () => {
  const finto = dockerFinto({ ecr: [LIMITE], ghcr: [LIMITE] });
  assert.equal(finto.prepara(), "docker.io");
  assert.deepEqual(finto.scaricate, [...quattro(ECR), ...quattro(GHCR), HUB]);
  assert.equal(finto.locali[ECR], IMPRONTA);
});

test("un errore diverso emerge subito, col suo motivo e senza ripiego", () => {
  const primo = dockerFinto({ ecr: ["manifest unknown"] });
  assert.throws(primo.prepara, /non scaricata da public\.ecr\.aws: manifest unknown/);
  assert.deepEqual([primo.scaricate, primo.pause], [[ECR], []]);
  const secondo = dockerFinto({ ecr: [LIMITE], ghcr: ["manifest unknown"] });
  assert.throws(secondo.prepara, /non scaricata da ghcr\.io: manifest unknown/);
  assert.equal(secondo.scaricate.includes(HUB), false);
});

test("un'impronta diversa ferma il controllo, da qualunque parte arrivi", () => {
  for (const [finto, scaricate] of [
    [dockerFinto({ locali: { [ECR]: ALTRA } }), []],
    [dockerFinto({ ecr: [ALTRA] }), [ECR]],
    [dockerFinto({ ecr: [LIMITE], ghcr: [ALTRA] }), [...quattro(ECR), GHCR]],
  ]) {
    assert.throws(finto.prepara, new RegExp(`impronta diversa. Attesa ${IMPRONTA}, trovata ${ALTRA}`));
    assert.deepEqual(finto.scaricate, scaricate);
    // Una copia sbagliata arrivata da un altro deposito non prende il nome originale.
    if (scaricate.includes(GHCR)) assert.equal(ECR in finto.locali, false);
  }
});

test("se rifiutano tutti e tre il motivo è scritto", () => {
  const finto = dockerFinto({ ecr: [LIMITE], ghcr: [LIMITE], hub: [LIMITE] });
  assert.throws(finto.prepara, /public\.ecr\.aws, ghcr\.io, docker\.io la rifiutano per il limite di scaricamento/);
  assert.deepEqual([finto.scaricate.length, finto.righe.length, finto.locali], [12, 3, {}]);
});

test("un'immagine già presente e verificata non si riscarica", () => {
  const finto = dockerFinto({ locali: { [ECR]: IMPRONTA } });
  assert.equal(finto.prepara(), "questo computer");
  assert.deepEqual(finto.scaricate, []);
});

// Da qui il controllo vero, con un `docker` e uno `sleep` finti nel PATH e un progetto di una funzione.
const CONTROLLO = fileURLToPath(new URL("./qa-edge-bundle-budget.mjs", import.meta.url));
const DOCKER_SH = `#!/bin/sh
echo "$*" >> "$FINTO/comandi"
for ultimo; do :; done
file="$FINTO/$(echo "$ultimo" | tr '/:' '__')"
case "$1" in
  image) [ -f "$file" ] && cat "$file" ;;
  tag) cp "$FINTO/$(echo "$2" | tr '/:' '__')" "$file" ;;
  pull)
    case " $RIFIUTANO " in *" \${ultimo%%/*} "*) echo "${LIMITE}" >&2; exit 1 ;; esac
    echo "[\\"deposito@$IMPRONTA\\"]" > "$file" ;;
  run)
    if [ -n "$ERRORE_COMPILATORE" ]; then echo "$ERRORE_COMPILATORE" >&2; exit 1; fi
    for a; do case "$a" in *:/out) echo pacchetto > "\${a%:/out}/output.eszip" ;; esac; done ;;
esac
`;

function esegui(t, ambiente) {
  const cartella = mkdtempSync(join(tmpdir(), "eic-docker-finto-"));
  t.after(() => rmSync(cartella, { recursive: true, force: true }));
  for (const percorso of ["progetto/supabase/functions/prova", "progetto/shared", "progetto/src"]) {
    mkdirSync(join(cartella, percorso), { recursive: true });
  }
  writeFileSync(join(cartella, "progetto/supabase/config.toml"), "[functions.prova]\n");
  writeFileSync(join(cartella, "docker"), DOCKER_SH, { mode: 0o755 });
  writeFileSync(join(cartella, "sleep"), "#!/bin/sh\n", { mode: 0o755 });
  const rapporto = join(cartella, "rapporto.json");
  const esito = spawnSync(process.execPath, [CONTROLLO, rapporto, `--source=${join(cartella, "progetto")}`], {
    encoding: "utf8",
    env: {
      ...process.env, ...ambiente, FINTO: cartella, TMPDIR: cartella, PATH: `${cartella}:${process.env.PATH}`,
      IMPRONTA: readFileSync(CONTROLLO, "utf8").match(/sha256:[0-9a-f]{64}/)[0],
    },
  });
  const comandi = readFileSync(join(cartella, "comandi"), "utf8").trim().split("\n");
  return { ...esito, rapporto: JSON.parse(readFileSync(rapporto, "utf8")), quanti: (comando) => comandi.filter((c) => c.startsWith(comando)).length };
}

test("il controllo dei PDF compatti prosegue col secondo deposito e dice da dove arriva l'immagine", (t) => {
  const { status, stdout, rapporto, quanti } = esegui(t, { RIFIUTANO: "public.ecr.aws" });
  assert.equal(status, 0);
  assert.match(stdout, /edge-runtime:v[\d.]+: arrivata da ghcr\.io, impronta verificata/);
  assert.equal(rapporto.imageSource, "ghcr.io");
  assert.equal(rapporto.functions[0].ok, true);
  assert.deepEqual([quanti("pull"), quanti("run --rm --pull=never")], [5, 1]);
});

test("un 429 dentro la compilazione è un errore della compilazione: niente tentativi né ripiego", (t) => {
  const { status, rapporto, quanti } = esegui(t, { ERRORE_COMPILATORE: "Module not found https://esm.sh/x: 429 Too Many Requests" });
  assert.equal(status, 1);
  assert.deepEqual([rapporto.functions[0].ok, rapporto.functions[0].error], [false, "module_not_found"]);
  assert.deepEqual([quanti("pull"), quanti("run")], [1, 1]);
});

test("se rifiutano tutti e tre il controllo è rosso, col motivo nel registro e nel rapporto", (t) => {
  const { status, stderr, rapporto, quanti } = esegui(t, { RIFIUTANO: "public.ecr.aws ghcr.io docker.io" });
  assert.equal(status, 1);
  assert.match(stderr, /non scaricata: public\.ecr\.aws, ghcr\.io, docker\.io la rifiutano per il limite/);
  assert.match(rapporto.imageError, /la rifiutano per il limite/);
  assert.deepEqual([rapporto.functions, quanti("pull"), quanti("run")], [[], 12, 0]);
});
