import { ModelliNota } from "./ModelliNota";
import { RipetiNota, type OperazioniNota } from "./RipetiNota";
import { AnteprimaNota, Dettatura } from "./AnteprimaNota";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { operativa } from "@/hooks/useModalitaProgrammazione";
import {
  spostaGiorno,
  type Giornata,
  type PersonaGiorno,
  type MezzoGiorno,
  type SquadraGiorno,
  type CommessaGiorno,
} from "@/lib/programmazione/giornata";
import { deltaNota } from "@/lib/programmazione/deltaNota";
const AliasNota = lazy(() => import("./AliasNota"));
const AudioNota = lazy(() => import("./AudioNota"));
type Nota = {
  testo: string;
  versione: number;
  conferma?: { nota: number; giornata: number; comando: boolean };
};
type Riga = { giorno: string; versione: number; estratto: string };
export interface Props {
  oggi?: string;
  importaEccezioni?: () => void;
  richiesta?: { tipo: "scrivi" | "detta" };
  admin?: boolean;
  nascosti?: import("@/lib/programmazione/modalita").Pannello[];
  ripetizione?: OperazioniNota;
  fasi?: { id: string; orderId: string; nome: string }[];
  versioneGiornata?: number;
  ai?: boolean;
  alias?: string;
  abilitata?: boolean;
  company: string;
  utente: string;
  giornata: Giornata;
  modificabile: boolean;
  persone: PersonaGiorno[];
  mezzi: MezzoGiorno[];
  squadre: SquadraGiorno[];
  commesse: CommessaGiorno[];
  cambia: (
    fn: (g: Giornata) => Giornata,
    opzioni?: {
      conferma: { nota: number; comando: boolean; versione: number };
    },
  ) => void;
}
function nota<T = Nota>(
  company: string,
  giorno: string,
  params: Record<string, unknown> = {},
) {
  return operativa<T>("programmazione_nota", {
    p_company_id: company,
    p_giorno: giorno,
    ...params,
  });
}
export default function BloccoNote(p: Props) {
  const {
    company,
    utente,
    giornata: { giorno },
  } = p;
  const key = ["appunti", company, utente, giorno];
  const q = useQuery({
    queryKey: key,
    queryFn: () => nota(company, giorno),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  if (q.isError && !q.data)
    return (
      <Button variant="outline" onClick={() => void q.refetch()}>
        Nota non disponibile · Riprova
      </Button>
    );
  if (!q.data) return <p role="status">Apro la nota…</p>;
  return (
    <Editor
      key={JSON.stringify(key)}
      {...p}
      abilitata={p.abilitata && !q.isError}
      iniziale={q.data}
      scope={JSON.stringify(key)}
    />
  );
}
function Editor(p: Props & { iniziale: Nota; scope: string }) {
  const {
    company,
    giornata: { giorno, interventi },
    modificabile,
    scope,
  } = p;
  const [testo, set] = useState(p.iniziale.testo);
  const [pendente, recupero] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem(scope);
    } catch {
      return null;
    }
  });
  const ultimo = useRef(p.iniziale);
  const [versioneNota, versione] = useState(p.iniziale.versione);
  const valore = useRef(testo);
  const attivo = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [stato, status] = useState("Salvata");
  const [ricerca, cerca] = useState("");
  const [righe, mostra] = useState<Riga[]>([]);
  const [fonte, data] = useState(spostaGiorno(giorno, -1));
  const [audio, apriAudio] = useState(false);
  const [suggerisci, opzioni] = useState(false);
  const edit = useRef<HTMLTextAreaElement>(null);
  const voce = useRef<HTMLDetailsElement>(null);
  const [voceAperta, mostraVoce] = useState(false);
  useEffect(() => {
    if (!p.richiesta) return;
    if (p.richiesta.tipo === "detta" && voce.current) {
      voce.current.open = true;
      voce.current.querySelector("summary")?.focus();
      voce.current.scrollIntoView?.({ block: "center" });
    } else {
      edit.current?.focus();
      edit.current?.scrollIntoView?.({ block: "center" });
    }
  }, [p.richiesta]);
  const salva = async () => {
    clearTimeout(timer.current);
    if (attivo.current || valore.current === ultimo.current.testo) return;
    attivo.current = true;
    status("Salvataggio…");
    try {
      const testo = valore.current;
      const delta = deltaNota(ultimo.current.testo, testo);
      ultimo.current = delta
        ? {
            ...(await operativa<Omit<Nota, "testo">>(
              "programmazione_delta_nota",
              {
                p_company_id: company,
                p_giorno: giorno,
                p_versione: ultimo.current.versione,
                ...delta,
              },
            )),
            testo,
          }
        : await nota(company, giorno, {
            p_testo: testo,
            p_versione: ultimo.current.versione,
          });
      versione(ultimo.current.versione);
      attivo.current = false;
      if (valore.current !== testo) {
        void salva();
        return;
      }
      try {
        if (sessionStorage.getItem(scope) === testo)
          sessionStorage.removeItem(scope);
      } catch {
        /* Storage non disponibile in questa sessione. */
      }
      status("Salvata");
    } catch (e) {
      attivo.current = false;
      status(
        (e as { code?: string }).code === "PT409"
          ? "Conflitto. Copia il testo e ricarica prima di unire le versioni."
          : "Salvataggio fallito. Riprova.",
      );
    }
  };
  const flush = useRef(salva);
  useEffect(() => {
    flush.current = salva;
  });
  useEffect(() => {
    const uscita = () => {
      void flush.current();
    };
    window.addEventListener("pagehide", uscita);
    window.addEventListener("online", uscita);
    return () => {
      window.removeEventListener("pagehide", uscita);
      window.removeEventListener("online", uscita);
      uscita();
    };
  }, []);
  function scrivi(t: string) {
    if (!modificabile || t.length > 16000) {
      toast.error("Verifica i permessi e il limite di 16.000 caratteri.");
      return;
    }
    set(t);
    valore.current = t;
    clearTimeout(timer.current);
    try {
      sessionStorage.setItem(scope, t);
    } catch {
      /* Storage non disponibile in questa sessione. */
    }
    if (!attivo.current && t === ultimo.current.testo) {
      status("Salvata");
      return;
    }
    status("Modifiche da salvare");
    timer.current = setTimeout(() => void salva(), 1100);
  }
  function inserisci(t: string) {
    const e = edit.current;
    if (!e) return;
    const k = e.selectionStart;
    scrivi(testo.slice(0, k) + t + testo.slice(e.selectionEnd));
    e.focus();
    requestAnimationFrame(() =>
      e.setSelectionRange(k + t.length, k + t.length),
    );
  }
  async function importa(g: string, v?: number) {
    try {
      const r = await nota(company, g, { p_versione: v });
      if (!r.testo) return toast.info("Nota vuota");
      scrivi([valore.current, r.testo].filter(Boolean).join("\n\n"));
    } catch {
      toast.error("Impossibile leggere la nota");
    }
  }
  const nomi = new Map([
    ...p.persone.map((x) => [x.id, x.nome + " " + x.cognome] as const),
    ...p.mezzi.map((x) => [x.id, x.nome] as const),
  ]);
  const riepilogo = [
    giorno,
    ...interventi.map((i) =>
      [
        i.titolo,
        [i.inizio, i.fine].filter(Boolean).join(" – "),
        [...i.persone, ...i.mezzi]
          .map((id) => nomi.get(id) ?? "Da verificare")
          .join(", "),
        i.note,
      ]
        .filter(Boolean)
        .join(" · "),
    ),
  ].join("\n");
  async function copia(t: string) {
    try {
      await navigator.clipboard.writeText(t);
      toast.success("Copiato");
    } catch {
      toast.error("Seleziona il testo e copialo manualmente");
    }
  }
  const idee = [
    ...nomi.values(),
    ...p.squadre.map((s) => s.nome),
    ...p.commesse.map((c) => c.cliente || c.codice || c.descrizione || ""),
  ].filter(Boolean);
  return (
    <section
      aria-label="Scrittura libera"
      className="min-w-0 space-y-3 rounded-xl border bg-background p-3 text-sm sm:p-5 max-sm:[&_button]:min-h-11"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Appunti privati · {giorno}</h2>
        <span role="status">{stato}</span>
      </header>
      {pendente !== null && pendente !== p.iniziale.testo && (
        <div role="alert">
          C’è una copia locale diversa.{" "}
          <Button
            disabled={!modificabile}
            onClick={() => {
              scrivi(pendente);
              recupero(null);
            }}
          >
            Recupera copia locale
          </Button>
        </div>
      )}
      <textarea
        ref={edit}
        className="min-h-36 w-full rounded-lg border bg-background p-4 text-base leading-7"
        aria-label="Nota della giornata"
        readOnly={!modificabile}
        maxLength={16000}
        placeholder="Cantiere Rossi a Milano, Marco e Alex con il Daily…"
        value={testo}
        onChange={(e) => scrivi(e.target.value)}
      />
      <div className="flex flex-wrap items-start gap-2">
        {modificabile && (
          <Button
            className="min-h-11"
            variant="outline"
            onClick={() => void salva()}
          >
            Salva nota
          </Button>
        )}
        {modificabile && (
          <details
            ref={voce}
            onToggle={(evento) => {
              const aperta = evento.currentTarget.open;
              mostraVoce(aperta);
              if (!aperta) apriAudio(false);
            }}
            className="min-w-0 open:w-full [&[open]>summary]:mb-2"
          >
            <summary className="cursor-pointer rounded-lg border px-4 py-3 font-medium">
              Detta a voce
            </summary>
            {voceAperta &&
              modificabile &&
              p.ai &&
              (audio ? (
                <Suspense fallback={<p>Carico registratore…</p>}>
                  <AudioNota
                    company={company}
                    chiudi={() => apriAudio(false)}
                    aggiungi={(s) => {
                      const unito = [valore.current, s]
                        .filter(Boolean)
                        .join(" ");
                      if (unito.length > 16000) {
                        toast.error(
                          "Nota troppo lunga. Riduci la trascrizione.",
                        );
                        return false;
                      }
                      scrivi(unito);
                      return true;
                    }}
                  />
                </Suspense>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => apriAudio(true)}
                >
                  Registra e trascrivi con AI
                </Button>
              ))}
            {voceAperta && modificabile && !audio && (
              <Dettatura
                aggiungi={(t) =>
                  scrivi([valore.current, t].filter(Boolean).join(" "))
                }
              />
            )}
          </details>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Nota privata. Controlla le schede prima di confermare.
      </p>
      {modificabile && /\bripeti\b/i.test(testo) ? (
        <RipetiNota
          key={JSON.stringify([testo, versioneNota, p.versioneGiornata])}
          ops={p.ripetizione}
          nota={versioneNota}
          revisione={p.versioneGiornata ?? 0}
          testo={testo}
          pronta={!!p.abilitata && stato === "Salvata"}
        />
      ) : (
        modificabile && (
          <AnteprimaNota
            {...p}
            versioneNota={versioneNota}
            conferma={p.iniziale.conferma}
            testo={testo}
            pronta={!!p.abilitata && stato === "Salvata"}
          />
        )
      )}
      <details>
        <summary className="cursor-pointer py-2 font-medium">
          Strumenti di scrittura
        </summary>
        <div className="flex flex-wrap gap-2">
          {modificabile && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => inserisci("\n# ")}
              >
                Titolo
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => inserisci("\n• ")}
              >
                Elenco
              </Button>
              <Button
                size="sm"
                variant="outline"
                aria-pressed={suggerisci}
                onClick={() => opzioni(!suggerisci)}
              >
                Suggerimenti
              </Button>
            </>
          )}
          <Button size="sm" variant="outline" onClick={() => void copia(testo)}>
            Copia testo
          </Button>
        </div>
        {suggerisci && (
          <div className="flex flex-wrap gap-2">
            {idee
              .filter((n) =>
                n
                  .toLowerCase()
                  .includes(testo.split(/\s/).at(-1)?.toLowerCase() || ""),
              )
              .slice(0, 8)
              .map((n, k) => (
                <button
                  className="rounded border p-2"
                  key={k}
                  onClick={() => {
                    const e = edit.current;
                    if (e)
                      e.selectionStart =
                        e.selectionEnd -
                        (testo.slice(0, e.selectionEnd).split(/\s/).at(-1)
                          ?.length ?? 0);
                    inserisci(n + " ");
                  }}
                >
                  {n}
                </button>
              ))}
          </div>
        )}
      </details>
      {modificabile && p.admin && (
        <Suspense fallback={null}>
          <AliasNota
            company={company}
            testo={testo}
            nomi={[...nomi.values(), ...p.squadre.map((s) => s.nome)]}
          />
        </Suspense>
      )}
      {modificabile && !p.nascosti?.includes("modelli") && (
        <ModelliNota
          company={company}
          giorno={giorno}
          versione={versioneNota}
          pronta={!!testo.trim() && stato === "Salvata" && versioneNota > 0}
          importa={importa}
        />
      )}
      {modificabile && (
        <details>
          <summary className="cursor-pointer py-2">Esempi di comandi</summary>
          Per copiare più date scrivi “Ripeti giornata per 3 giorni” oppure
          “Ripeti giornata fino al 31/12/2026 feriali tranne venerdì”. Puoi
          anche scrivere più modifiche, una per riga.
        </details>
      )}
      {!p.nascosti?.includes("storico") && (
        <details>
          <summary className="cursor-pointer">
            Cronologia e copia da un’altra data
          </summary>
          <div className="my-2 flex flex-wrap gap-2">
            <input
              className="rounded border p-2"
              aria-label="Data da copiare"
              type="date"
              value={fonte}
              onChange={(e) => data(e.target.value)}
            />
            <Button
              disabled={!modificabile || !fonte}
              onClick={() => void importa(fonte)}
            >
              Aggiungi alla nota
            </Button>
            <input
              className="rounded border p-2"
              aria-label="Cerca nello storico"
              placeholder="Parola nello storico"
              value={ricerca}
              onChange={(e) => cerca(e.target.value)}
            />
            <Button
              variant="outline"
              onClick={async () => {
                try {
                  const r = await nota<Riga[]>(company, giorno, {
                    p_ricerca: ricerca.trim(),
                  });
                  mostra(r);
                  if (!r.length) toast.info("Nessuna versione trovata");
                } catch {
                  toast.error("Cronologia non disponibile");
                }
              }}
            >
              {ricerca.trim() ? "Cerca" : "Versioni della giornata"}
            </Button>
          </div>
          {righe.map((r) => (
            <button
              key={r.giorno + r.versione}
              className="block w-full truncate border-b py-2 text-left"
              disabled={!modificabile}
              onClick={() => void importa(r.giorno, r.versione)}
            >
              + {r.giorno} · v{r.versione} · {r.estratto}
            </button>
          ))}
        </details>
      )}
      {!p.nascosti?.includes("riepilogo") && (
        <div className="rounded-lg bg-muted p-3">
          <strong>Programmazione corrente</strong>
          <pre className="my-2 whitespace-pre-wrap break-words font-sans">
            {riepilogo}
          </pre>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void copia(riepilogo)}
          >
            Copia riepilogo
          </Button>
        </div>
      )}
    </section>
  );
}
