/**
 * Censimento delle dipendenze che l'SBOM npm non vede: i moduli remoti delle
 * edge function Deno, le librerie native di Android e iOS, i font e il codice
 * di terzi copiato nel repository.
 *
 * Le licenze dei moduli remoti stanno in una tabella, non indovinate: ognuna è
 * stata letta il 07/12/2026 dal modulo stesso o dal registro npm. Un import
 * remoto nuovo che non è in tabella fa fallire il censimento invece di passare
 * senza licenza: è il guardiano di questa parte.
 */
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { execFileSync } from "node:child_process";

/** Licenza di ogni modulo remoto, letta il 07/12/2026. */
export const LICENZE_REMOTE = {
  "deno.land/std": ["MIT", "denoland/deno_std, file LICENSE"],
  "deno.land/x/xhr": ["MIT", "intestazione di mod.ts, Kitson P. Kelly 2021"],
  "deno.land/x/media_types": ["MIT", "transitiva di x/xhr, stesso autore"],
  "esm.sh/@supabase/supabase-js": ["MIT", "manifesto npm"],
  "esm.sh/cron-parser": ["MIT", "registro npm"],
  "esm.sh/date-fns": ["MIT", "manifesto npm"],
  "esm.sh/fontkit": ["MIT", "manifesto npm"],
  "esm.sh/heic-to": ["LGPL-3.0", "registro npm — vedi THIRD_PARTY_NOTICES.md"],
  "esm.sh/mammoth": ["BSD-2-Clause", "registro npm"],
  "esm.sh/pdf-lib": ["MIT", "manifesto npm"],
  "esm.sh/stripe": ["MIT", "registro npm"],
  "esm.sh/xlsx": ["Apache-2.0", "registro npm (SheetJS)"],
};

// Via la versione, non il nome: `@supabase/supabase-js@2` perde il `@2` e tiene
// l'ambito, perché solo una versione comincia con una cifra.
/** Le maven che non sono androidx/Google, lette il 07/12/2026. */
export const LICENZE_MAVEN = {
  // JUnit 4 è EPL-1.0, non Apache: sta solo nei test, non viene distribuita.
  "junit:junit": "EPL-1.0",
};

const nomeRemoto = (u) =>
  u
    .replace(/^https?:\/\//, "")
    .replace(/^esm\.sh\/v\d+\//, "esm.sh/")
    .replace(/\?.*$/, "")
    .replace(/@(\d[^/@]*)(?=\/|$)/, "");

const radiceModulo = (n) => {
  const p = n.split("/");
  if (p[0] === "deno.land") return p[1] === "x" ? `deno.land/x/${p[2]}` : `deno.land/${p[1]}`;
  if (p[1]?.startsWith("@")) return `${p[0]}/${p[1]}/${p[2]}`;
  return `${p[0]}/${p[1]}`;
};

function scorriTs(cartella, out = []) {
  for (const v of readdirSync(cartella)) {
    const p = join(cartella, v);
    const st = statSync(p);
    if (st.isDirectory()) scorriTs(p, out);
    else if (v.endsWith(".ts") || v.endsWith(".js") || v.endsWith(".mjs")) out.push(p);
  }
  return out;
}

export function raccogliNonNpm(radice) {
  const componenti = [];
  const problemi = [];

  // --- 1. moduli remoti delle edge function -------------------------------
  const remoti = new Map();
  for (const cartella of ["supabase/functions", "shared"]) {
    const d = join(radice, cartella);
    if (!existsSync(d)) continue;
    for (const f of scorriTs(d)) {
      const testo = readFileSync(f, "utf8");
      for (const m of testo.matchAll(/["'](https?:\/\/[^"']+)["']/g)) {
        const url = m[1];
        if (!/^https?:\/\/(esm\.sh|deno\.land|cdn\.|unpkg)/.test(url)) continue;
        const nome = nomeRemoto(url);
        const versione = (url.match(/@(\d[^/?@"']*)/) || [, "non fissata"])[1];
        remoti.set(`${nome}@${versione}`, { nome, versione, url });
      }
    }
  }
  for (const { nome, versione, url } of remoti.values()) {
    const chiave = radiceModulo(nome);
    const voce = LICENZE_REMOTE[chiave];
    if (!voce) problemi.push(`modulo remoto senza licenza in tabella: ${chiave} (${url})`);
    componenti.push({
      nome,
      versione,
      licenza: voce ? voce[0] : "DA VERIFICARE",
      fonte: voce ? voce[1] : "",
      origine: "deno",
      purl: `pkg:deno/${nome}@${versione}`,
    });
  }

  // --- 2. Android: Gradle --------------------------------------------------
  const gradle = join(radice, "android/app/build.gradle");
  if (existsSync(gradle)) {
    const vars = existsSync(join(radice, "android/variables.gradle"))
      ? readFileSync(join(radice, "android/variables.gradle"), "utf8")
      : "";
    const versione = (n) => (vars.match(new RegExp(`${n}\\s*=\\s*'([^']+)'`)) || [, "da variables.gradle"])[1];
    const testo = readFileSync(gradle, "utf8");
    for (const m of testo.matchAll(/(androidTestImplementation|testImplementation|implementation)\s+["']([a-z0-9.]+:[a-z0-9.-]+):([^"']+)["']/gi)) {
      const [, parola, art, ver] = m;
      const ambito = parola === "implementation" ? "runtime" : "test";
      const v = ver.startsWith("$") ? versione(ver.slice(1)) : ver;
      componenti.push({
        nome: art,
        versione: v,
        // androidx e com.google.* sono Apache-2.0: è la licenza di tutto l'AOSP
        // e delle Play Services libraries (più i termini d'uso di Google per i servizi).
        licenza: LICENZE_MAVEN[art] || (/^(androidx|com\.google|com\.android)/.test(art) ? "Apache-2.0" : "DA VERIFICARE"),
        ambito,
        origine: "maven",
        purl: `pkg:maven/${art.replace(":", "/")}@${v}`,
      });
    }
  }

  // --- 3. iOS: Swift Package Manager -------------------------------------
  const risolto = join(radice, "ios/App/App.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved");
  if (existsSync(risolto)) {
    const d = JSON.parse(readFileSync(risolto, "utf8"));
    for (const p of d.pins || d.object?.pins || []) {
      const nome = p.identity || p.package;
      componenti.push({
        nome,
        versione: p.state?.version || p.state?.revision || "revisione",
        // Controparti native dei plugin Capacitor già censiti via npm: stessa
        // origine, stessa licenza (Capacitor e i plugin Ionic sono MIT).
        licenza: "MIT",
        origine: "spm",
        purl: `pkg:swift/${nome}@${p.state?.version || "revisione"}`,
      });
    }
  }

  // --- 4. font e codice di terzi copiato nel repository -------------------
  const versionati = execFileSync("git", ["ls-files"], { cwd: radice, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\n");
  const famiglie = new Map();
  for (const f of versionati) {
    if (!/\.(woff2?|ttf|otf)$/i.test(f)) continue;
    const cartella = dirname(f);
    // In una cartella con più famiglie, un OFL di un'altra famiglia non vale:
    // la licenza deve portare il nome del font, oppure essere quella generica
    // della cartella (OFL.txt, LICENSE, COPYING).
    const famiglia = f.split("/").pop().split(/[-.]/)[0].toLowerCase();
    const vicini = readdirSync(join(radice, cartella));
    const licenza =
      vicini.find((x) => /ofl|licen|copying/i.test(x) && x.toLowerCase().includes(famiglia)) ||
      vicini.find((x) => /^(ofl|licen[cs]e|copying)/i.test(x));
    if (!licenza) problemi.push(`font senza licenza accanto: ${f}`);
    famiglie.set(`${cartella}|${f.split("/").pop().split(/[-.]/)[0]}`, { cartella, file: f, licenza });
  }
  for (const { cartella, file, licenza } of famiglie.values()) {
    componenti.push({
      nome: file.split("/").pop(),
      versione: "copia nel repository",
      licenza: licenza ? "OFL-1.1" : "DA VERIFICARE",
      fonte: licenza ? `${cartella}/${licenza}` : "",
      origine: "font",
      purl: `pkg:generic/${file}`,
    });
  }
  const vendor = join(radice, "public/vendor");
  if (existsSync(vendor)) {
    for (const v of readdirSync(vendor)) {
      componenti.push({
        nome: `public/vendor/${v}`,
        versione: (v.match(/(\d[\d.]*)$/) || [, "-"])[1],
        licenza: v.startsWith("heic-to") ? "LGPL-3.0" : "DA VERIFICARE",
        origine: "vendor",
        purl: `pkg:generic/${v}`,
      });
    }
  }

  return { componenti, problemi };
}
