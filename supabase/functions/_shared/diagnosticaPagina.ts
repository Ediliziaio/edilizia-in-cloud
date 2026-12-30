// Contratto condiviso da browser e Edge Function. Il server ricostruisce sempre
// la diagnostica da elementi riconosciuti, anche per i vecchi client.
const nomi = new Set(["TypeError","RangeError","ReferenceError","SyntaxError","ChunkLoadError",
  "NetworkError","AbortError","NotFoundError","SecurityError","QuotaExceededError","TimeoutError"]);
const sezioni = new Set(("azienda admin campo tecnico dipendente cliente partner agenzia produttore commercialista " +
  "login ordini clienti commesse magazzino impostazioni personale attivita scadenzario marketing fatturazione " +
  "preventivi documenti fornitori pagamenti fatture contatti opportunita calendario planimetrie sopralluoghi " +
  "fatturazione-elettronica automazioni agenti-ai silvio-ai aziende abbonamenti piani ticket assistenza " +
  "acquisti-materiali whatsapp email dashboard progetti cantieri ore timbratura materiali utenti rapportini " +
  "nuovo modifica nuovo-template dettaglio firma fatturato contabilita-fiscale scadenze").split(" "));

function pagina(percorso: unknown) {
  if (typeof percorso !== "string") return "Non condivisa";
  const path = percorso.slice(0, 512).replace(/^https:\/\/app\.ediliziaincloud\.com(?=\/)/, "").split(/[?#]/)[0];
  const parti = path.split("/");
  if (parti[0] || !/^(azienda|admin|campo|tecnico|dipendente|cliente|partner|agenzia|produttore|commercialista|login)$/.test(parti[1])) return "Non condivisa";
  const out: string[] = [];
  for (const voce of parti.slice(1, 6)) {
    if (!sezioni.has(voce)) break;
    out.push(voce);
  }
  return "/" + out.join("/");
}

const messaggi = [
  "Failed to fetch", "Load failed", "NetworkError when attempting to fetch resource.",
  "Failed to fetch dynamically imported module", "Importing a module script failed.",
  "Maximum update depth exceeded", "Maximum call stack size exceeded", "Too many re-renders",
  "Rendered more hooks than during the previous render", "Rendered fewer hooks than expected",
  "Objects are not valid as a React child", "Invalid hook call", "Invalid time value",
  "Invalid array length", "Unexpected end of JSON input", "Unexpected token", "Invalid URL",
  "Cannot convert undefined or null to object", "Cannot access before initialization",
  "Failed to execute 'removeChild' on 'Node'", "Failed to execute 'insertBefore' on 'Node'",
  "The operation was aborted", "The operation timed out", "ResizeObserver loop limit exceeded",
  "permission denied for table", "duplicate key value violates unique constraint",
  "Cannot read properties of undefined", "Cannot read properties of null",
  "Cannot set properties of undefined", "Cannot set properties of null",
  "Value is not a function", "Value is not iterable", "Variable is not defined",
  "Loading chunk failed", "Errore applicativo non classificato",
];

function messaggio(input: unknown) {
  const testo = typeof input === "string" ? input.slice(0, 500).trim() : "";
  const react = /^Minified React error #(\d{1,4})\b/.exec(testo);
  if (react) return "Minified React error #" + react[1];
  const accesso = /^(Cannot (?:read|set) properties of (?:undefined|null)) \((reading|setting) ['"](map|filter|reduce|length|id|name|value|data|status|current|find|includes|split|trim|toString|forEach|push|then|slice|replace|message)['"]\)/.exec(testo);
  if (accesso) return accesso[1] + " (" + accesso[2] + " '" + accesso[3] + "')";
  const nota = messaggi.find(m => testo.startsWith(m));
  if (nota) return nota;
  if (/ is not a function\b/.test(testo)) return "Value is not a function";
  if (/ is not iterable\b/.test(testo)) return "Value is not iterable";
  if (/ is not defined\b/.test(testo)) return "Variable is not defined";
  if (/^Cannot access .+ before initialization/.test(testo)) return "Cannot access before initialization";
  if (/^Loading (?:CSS )?chunk .+ failed/.test(testo)) return "Loading chunk failed";
  return "Errore applicativo non classificato";
}

// Conserva solo file applicativi noti e coordinate. Mai host, cartelle, valori,
// nomi arbitrari di funzione, query, frammenti o la prima riga libera dello stack.
function traccia(raw: unknown) {
  if (typeof raw !== "string") return "";
  const frames: string[] = [];
  for (const riga of raw.slice(0, 8192).split("\n").slice(0, 32)) {
    const m = /(?:^|[\s(/@])([A-Za-z0-9_-]{1,96})\.(js|mjs|jsx|tsx|ts):(\d{1,7}):(\d{1,7})\)?$/.exec(riga.trim());
    if (!m) continue;
    const nome = m[1].split("-")[0];
    const modulo = /^(index|main|App|ErrorBoundary|CompanyLayout|AdminLayout|AssistenteVisivo|CursoreModuli|QuoteBuilder|OrderDetail|Orders|OrderList|OrdersList|PlanDetail|EditorConSalvataggio|SignaturePad|react|vendor)$/.test(nome) ? nome : "bundle";
    frames.push(modulo + "." + m[2] + ":" + m[3] + ":" + m[4]);
    if (frames.length === 5) break;
  }
  return frames.join("\n");
}

export function diagnosticaPagina(nome: unknown, percorso: unknown, errore?: unknown, stack?: unknown) {
  const righe = traccia(stack);
  return {
    error_name: typeof nome === "string" && nomi.has(nome) ? nome : "Error",
    error_message: messaggio(errore),
    url: pagina(percorso),
    ...(righe ? { stack: righe } : {}),
  };
}
