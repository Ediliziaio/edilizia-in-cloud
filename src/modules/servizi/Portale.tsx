import { etichetta, nomeDocumento } from "./presentazione";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { createClient } from "@supabase/supabase-js";
import {
  ArrowLeft,
  BriefcaseBusiness,
  Download,
  RefreshCw,
  ChevronRight,
  CheckCircle2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  campo,
  testo,
  fileLocale,
  type Richiesta,
  type FileLocale,
} from "./modello";
import "@/index.css";
import "@/styles/marchio.css";

type Incarico = Pick<
  Richiesta,
  | "id"
  | "nome"
  | "titolo"
  | "voce"
  | "cantiere"
  | "risposte"
  | "versione"
  | "data"
  | "eventi"
  | "stato"
> & { flusso?: string[]; scadenza?: string };
type Portale = { nome: string; servizi: string[]; pratiche: Incarico[] };
const url = import.meta.env.VITE_SUPABASE_URL;
const db =
  import.meta.env.DEV &&
  url === "http://127.0.0.1:58980" &&
  location.hostname === "127.0.0.1"
    ? createClient(url, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, {
        auth: { storageKey: "sb-127-auth-token" },
      })
    : null;
const data = (s: string) =>
  new Date(s.length === 10 ? s + "T12:00" : s).toLocaleDateString("it-IT");
const gruppi = [
  "Tutte",
  "Da prendere in carico",
  "In lavorazione",
  "In attesa",
  "Consegnata",
  "Altre",
];
function gruppo(s: string) {
  return ["Ricevuta", "In valutazione", "Accettata"].includes(s)
    ? 1
    : s === "In lavorazione"
      ? 2
      : s === "In attesa"
        ? 3
        : s === "Consegnata"
          ? 4
          : 5;
}
async function rpc<T>(azione: object | null) {
  if (!db) throw Error();
  const { data, error } = await db.rpc("servizi_partner", { azione });
  if (error || !data) throw Error();
  return data as T;
}
function App() {
  const [vista, set] = useState<Portale>(),
    [id, apri] = useState(""),
    [q, cerca] = useState(""),
    [filtro, filtra] = useState(0);
  const [errore, avvisa] = useState(""),
    [busy, attendi] = useState(false);
  const lettura = useRef(false),
    blocco = useRef(false),
    seq = useRef(0);
  async function aggiorna() {
    if (blocco.current || lettura.current || document.hidden) return;
    lettura.current = true;
    const n = ++seq.current;
    try {
      const d = await rpc<Portale>(null);
      if (n === seq.current) {
        set(d);
        avvisa("");
      }
    } catch {
      if (n === seq.current) {
        set(undefined);
        avvisa("Portale non disponibile. Riapri l’accesso partner locale.");
      }
    } finally {
      lettura.current = false;
    }
  }
  useEffect(() => {
    const primaLettura = setTimeout(aggiorna, 0);
    const timer = setInterval(aggiorna, 15000);
    window.addEventListener("focus", aggiorna);
    document.addEventListener("visibilitychange", aggiorna);
    return () => {
      clearTimeout(primaLettura);
      clearInterval(timer);
      window.removeEventListener("focus", aggiorna);
      document.removeEventListener("visibilitychange", aggiorna);
    };
  }, []);
  const elenco = vista?.pratiche ?? [],
    r = elenco.find((x) => x.id === id);
  const righe = elenco.filter(
    (x) =>
      (!filtro || gruppo(x.stato) === filtro) &&
      [x.titolo, x.nome, x.cantiere, x.id.slice(0, 8), x.voce]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  async function esegui(
    tipo: string,
    form?: HTMLFormElement,
    documento?: string,
  ) {
    if (!r || blocco.current) return;
    blocco.current = true;
    attendi(true);
    avvisa("");
    seq.current++;
    try {
      if (tipo === "scarica") {
        const f = await rpc<FileLocale>({ id: r.id, tipo, documento });
        const link = document.createElement("a");
        link.href = URL.createObjectURL(
          new Blob([Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0))], {
            type: "application/octet-stream",
          }),
        );
        link.download = nomeDocumento(f.nome);
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      } else {
        const fd = form ? new FormData(form) : undefined,
          doc = fd?.get("file");
        const file =
          doc instanceof File && doc.size ? await fileLocale(doc) : undefined;
        const aggiornato = await rpc<Portale>({
          id: r.id,
          tipo,
          versione: r.versione,
          op: crypto.randomUUID(),
          file,
          testo: fd?.get("testo"),
        });
        set(aggiornato);
        form?.reset();
      }
    } catch {
      avvisa(
        "Operazione non riuscita. Aggiorna la pratica e verifica l’allegato.",
      );
    } finally {
      attendi(false);
      blocco.current = false;
    }
  }
  const fase = r ? gruppo(r.stato) : 0;
  const ammesso = (s: string) => !r?.flusso?.length || r.flusso.includes(s);
  return (
    <div className="min-h-screen bg-muted/40">
      <header className="border-b bg-background">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 p-5">
          <div className="flex items-center gap-2 font-semibold">
            <BriefcaseBusiness className="text-orange-500" />
            Edilizia in Cloud{" "}
            <span className="font-normal text-muted-foreground">
              / Portale partner
            </span>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <span>{vista?.nome}</span>
            <Button
              variant="outline"
              disabled={busy}
              onClick={async () => {
                await db?.auth.signOut({ scope: "local" });
                location.reload();
              }}
            >
              Esci
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label="Aggiorna pratiche"
              disabled={busy}
              onClick={() => void aggiorna()}
            >
              <RefreshCw />
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl space-y-5 p-5 text-sm">
        {errore && (
          <p role="alert" className="text-destructive">
            {errore}
          </p>
        )}
        {!vista ? (
          !errore && <p>Caricamento pratiche…</p>
        ) : !r ? (
          <>
            <h1 className="text-2xl font-bold">Pratiche assegnate</h1>
            {!!vista.servizi?.length && (
              <div className="flex flex-wrap items-center gap-2">
                <strong>Servizi assegnati</strong>
                {vista.servizi.map((t) => (
                  <span
                    key={t}
                    className="rounded-full border bg-background px-3 py-1 text-xs"
                  >
                    {t}
                  </span>
                ))}
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-3">
              {[1, 2, 4].map((i) => (
                <Card key={i}>
                  <button
                    className="flex w-full items-center justify-between p-5 text-left font-medium hover:bg-muted"
                    onClick={() => filtra(i)}
                  >
                    {gruppi[i]}
                    <strong className="text-2xl">
                      {elenco.filter((x) => gruppo(x.stato) === i).length}
                    </strong>
                  </button>
                </Card>
              ))}
            </div>
            <div className="flex flex-wrap gap-3">
              <Input
                className="min-w-52 flex-1"
                placeholder="Cerca azienda, servizio, cantiere o codice"
                value={q}
                onChange={(e) => cerca(e.target.value)}
              />
              <select
                aria-label="Filtra per stato"
                className={campo + " sm:max-w-60"}
                value={filtro}
                onChange={(e) => filtra(Number(e.target.value))}
              >
                {gruppi.map((v, i) => (
                  <option key={v} value={i}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            {!righe.length && (
              <Card className="p-8 text-center text-muted-foreground">
                {elenco.length
                  ? "Nessun risultato per questi filtri."
                  : "Nessuna pratica assegnata. Qui troverai gli incarichi condivisi dal Super Admin."}
              </Card>
            )}
            {righe.map((x) => (
              <Card key={x.id}>
                <button
                  className="flex w-full flex-wrap items-center gap-3 p-5 text-left transition-colors hover:bg-muted"
                  onClick={() => apri(x.id)}
                >
                  <div className="min-w-48 flex-1">
                    <p className="text-xs text-muted-foreground">
                      #{x.id.slice(0, 8).toUpperCase()} · {x.nome} ·{" "}
                      {data(x.data)}
                    </p>
                    <h2 className="my-1 text-base font-semibold">
                      {x.titolo} · {x.voce}
                    </h2>
                    {x.cantiere}
                  </div>
                  {x.scadenza && <span>Entro il {data(x.scadenza)}</span>}
                  <span className="rounded-full bg-muted px-3 py-1 font-medium">
                    {x.stato}
                  </span>
                  <ChevronRight className="size-4" />
                </button>
              </Card>
            ))}
          </>
        ) : (
          <>
            <Button variant="outline" disabled={busy} onClick={() => apri("")}>
              <ArrowLeft />
              Tutte le pratiche
            </Button>
            <div className="grid items-start gap-4 md:grid-cols-2" key={r.id}>
              <div className="min-w-0 space-y-4">
                <Card className="space-y-3 break-words p-5">
                  <p className="font-medium text-muted-foreground">
                    {r.nome} · #{r.id.slice(0, 8).toUpperCase()}
                  </p>
                  <h1 className="text-2xl font-bold">{r.titolo}</h1>
                  <p>{[r.voce, r.cantiere].filter(Boolean).join(" · ")}</p>
                  {Object.entries(r.risposte ?? {}).map(
                    ([k, v]) =>
                      v && (
                        <p key={k}>
                          <strong>{k}</strong> · {v}
                        </p>
                      ),
                  )}
                  {r.scadenza && <p>Scadenza · {data(r.scadenza)}</p>}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                    <strong>{r.stato}</strong>
                    {[1, 3].includes(fase) && ammesso("In lavorazione") && (
                      <Button
                        disabled={busy}
                        variant="brand"
                        onClick={() => void esegui("prendi")}
                      >
                        {fase === 1
                          ? "Prendi in carico"
                          : "Riprendi lavorazione"}
                      </Button>
                    )}
                    {fase === 4 && (
                      <span className="flex items-center gap-2 text-emerald-700">
                        <CheckCircle2 />
                        Documento disponibile per l’azienda
                      </span>
                    )}
                  </div>
                </Card>
                {fase < 4 && (
                  <Card className="p-5">
                    <form
                      className="space-y-3"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void esegui(
                          (
                            e.nativeEvent as SubmitEvent
                          ).submitter?.getAttribute("value") || "messaggio",
                          e.currentTarget,
                        );
                      }}
                    >
                      <h2 className="font-semibold">
                        Comunicazioni con l’azienda
                      </h2>
                      <textarea
                        className={testo}
                        name="testo"
                        rows={3}
                        maxLength={4000}
                        required
                        placeholder="Scrivi un messaggio o indica cosa manca"
                      />
                      <div className="flex flex-wrap gap-2">
                        <Button
                          disabled={busy}
                          value="messaggio"
                          variant="outline"
                        >
                          Invia messaggio
                        </Button>
                        {fase === 2 && ammesso("In attesa") && (
                          <Button
                            disabled={busy}
                            value="integra"
                            variant="outline"
                          >
                            Richiedi integrazione
                          </Button>
                        )}
                      </div>
                    </form>
                  </Card>
                )}
                {fase === 2 && (
                  <Card className="p-5">
                    <form
                      className="space-y-3"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void esegui("consegna", e.currentTarget);
                      }}
                    >
                      <h2 className="font-semibold">Consegna finale</h2>
                      <p>
                        Il documento sarà visibile all’azienda e al Super Admin.
                        Usa un PDF, PNG o JPEG fino a 2 MB.
                      </p>
                      <Input
                        name="file"
                        type="file"
                        aria-label="Documento finale"
                        accept=".pdf,.png,.jpg,.jpeg"
                        required
                      />
                      <Input
                        name="testo"
                        maxLength={500}
                        placeholder="Nota di consegna facoltativa"
                      />
                      <Button disabled={busy} variant="brand">
                        Consegna documento
                      </Button>
                    </form>
                  </Card>
                )}
              </div>
              <Card className="min-w-0 space-y-3 p-5">
                <h2 className="font-semibold">
                  Messaggi e documenti condivisi
                </h2>
                {!r.eventi.length && <p>Nessun messaggio o documento.</p>}
                {r.eventi.map((e) => (
                  <div
                    key={e.id}
                    className="space-y-2 break-words border-t pt-3"
                  >
                    <p className="text-xs text-muted-foreground">
                      {etichetta(e.mittente)} ·{" "}
                      {new Date(e.data).toLocaleString("it-IT")}
                    </p>
                    <p className="whitespace-pre-line">{etichetta(e.testo)}</p>
                    {e.documento && (
                      <Button
                        variant="outline"
                        className="max-w-full"
                        disabled={busy}
                        onClick={() =>
                          void esegui("scarica", undefined, e.documento)
                        }
                      >
                        <Download />
                        <span className="truncate">
                          {e.file && nomeDocumento(e.file)}
                        </span>
                      </Button>
                    )}
                  </div>
                ))}
              </Card>
            </div>
          </>
        )}
        <p className="text-xs text-muted-foreground">
          Laboratorio locale · Usa solo dati di prova
        </p>
      </main>
    </div>
  );
}
async function autenticazione<T extends { error: { status?: number } | null }>(
  operazione: () => Promise<T>,
) {
  for (let i = 0; i < 3; i++) {
    const risposta = await operazione();
    if (
      !risposta.error ||
      ![502, 503, 504].includes(risposta.error.status ?? 0)
    )
      return risposta;
    if (i < 2)
      await new Promise((resolve) =>
        window.setTimeout(resolve, 1000 * (i + 1)),
      );
  }
  throw Error("Supabase locale non disponibile");
}

function Ingresso() {
  const [accesso, set] = useState<boolean>();
  const [primo, attiva] = useState(false);
  const [errore, avvisa] = useState("");
  const [busy, attendi] = useState(false);
  const [verificato, confermaVerifica] = useState(false);
  useEffect(() => {
    if (db) void db.auth.getSession().then(({ data }) => set(!!data.session));
  }, []);
  if (!db) return <p>Accesso disponibile nel laboratorio locale.</p>;
  if (accesso === undefined) return <p>Verifica accesso…</p>;
  if (accesso) return <App />;
  return (
    <main className="grid min-h-screen place-items-center bg-muted/40 p-4">
      <Card className="w-full max-w-md space-y-5 p-6">
        <div className="flex items-center gap-2 font-semibold">
          <BriefcaseBusiness className="text-orange-500" />
          Edilizia in Cloud
        </div>
        <h1 className="text-2xl font-semibold">Portale partner</h1>
        <div className="flex gap-2">
          {["Accedi", "Primo accesso"].map((t, i) => (
            <Button
              key={t}
              disabled={busy || verificato}
              variant={primo === !!i ? "scelta" : "outline"}
              onClick={() => {
                attiva(!!i);
                avvisa("");
              }}
            >
              {t}
            </Button>
          ))}
        </div>
        <form
          key={String(primo)}
          className="space-y-4 text-sm [&_label]:grid [&_label]:gap-1"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!db || busy) return;
            const dati = new FormData(e.currentTarget);
            const password = String(dati.get("password"));
            avvisa("");
            attendi(true);
            try {
              if (primo) {
                if (password !== dati.get("conferma"))
                  return avvisa("Le password non coincidono.");
                if (!verificato) {
                  const { error } = await autenticazione(() =>
                    db.auth.verifyOtp({
                      type: "recovery",
                      token_hash: String(dati.get("codice")).trim(),
                    }),
                  );
                  if (error)
                    return avvisa(
                      "Codice non valido o scaduto. Chiedi un nuovo codice al Super Admin.",
                    );
                  confermaVerifica(true);
                }
                const { error } = await autenticazione(() =>
                  db.auth.updateUser({ password }),
                );
                if (error)
                  return avvisa(
                    "Password non aggiornata. Prova con una password diversa.",
                  );
              } else {
                const { error } = await autenticazione(() =>
                  db.auth.signInWithPassword({
                    email: String(dati.get("email")).trim(),
                    password,
                  }),
                );
                if (error)
                  return avvisa(
                    "Accesso non riuscito. Verifica email e password e riprova.",
                  );
              }
              set(true);
            } catch {
              avvisa("Supabase locale non risponde. Riprova tra poco.");
            } finally {
              attendi(false);
            }
          }}
        >
          {primo ? (
            <>
              <p>
                Inserisci il codice ricevuto dal Super Admin e scegli una
                password di almeno 12 caratteri.
              </p>
              <label>
                Codice di attivazione
                <Input
                  required
                  name="codice"
                  type="password"
                  autoComplete="one-time-code"
                  readOnly={verificato}
                />
              </label>
            </>
          ) : (
            <label>
              Email
              <Input
                name="email"
                type="email"
                required
                autoComplete="username"
              />
            </label>
          )}
          <label>
            {primo ? "Nuova password" : "Password"}
            <Input
              type="password"
              required
              name="password"
              minLength={primo ? 12 : undefined}
              autoComplete={primo ? "new-password" : "current-password"}
            />
          </label>
          {primo && (
            <label>
              Conferma password
              <Input
                name="conferma"
                type="password"
                required
                autoComplete="new-password"
              />
            </label>
          )}
          {errore && (
            <p role="alert" className="text-destructive">
              {errore}
            </p>
          )}
          <Button
            type="submit"
            className="w-full"
            variant="brand"
            disabled={busy}
          >
            {busy
              ? "Verifica…"
              : primo
                ? "Attiva e accedi"
                : "Entra nel portale"}
          </Button>
        </form>
        <p className="text-xs text-muted-foreground">
          Ambiente locale · Usa solo dati di prova
        </p>
      </Card>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<Ingresso />);
