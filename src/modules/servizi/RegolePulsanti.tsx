import { useEffect, useState } from "react";
import {
  ChevronRight,
  Plus,
  Save,
  Trash2,
  MousePointerClick,
  Copy,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { sectorLabels } from "@/lib/companyUtils";
import { campo, type Scheda } from "./modello";
import { soglie, pagine, type Pulsante } from "./posizioni";

type Regola = Pulsante & {
  id?: string;
  versione?: number;
  soglia?: number | null;
  pagina: string;
  settore: string;
  attiva: boolean;
};
const settori: Record<string, string> = {
  "*": "Tutti i settori",
  ...sectorLabels,
};
const nuova: Regola = {
  pagina: "",
  settore: "*",
  servizio: "",
  titolo: "",
  voce: null,
  attiva: true,
};
const pubblicato = (s?: Scheda) =>
  !!s?.attivo && s.pubblicazione === "Pubblicato";
async function rpc(azione: string, regola: Regola | null) {
  const { data, error } = await supabase.rpc(
    "servizi_regole" as never,
    { azione, regola: regola ?? {} } as never,
  );
  if (error || !Array.isArray(data)) throw error ?? Error();
  return data as Regola[];
}
export function RegolePulsanti({ schede }: { schede: Scheda[] }) {
  const [lista, setLista] = useState<Regola[]>([]);
  const [r, set] = useState(nuova);
  const [busy, attendi] = useState(true);
  const [errore, avvisa] = useState("");
  const [esito, notifica] = useState("");
  const [filtro, cerca] = useState("");
  const [reload, ricarica] = useState(0);
  useEffect(() => {
    let vivo = true;
    rpc("lista", null)
      .then((rows) => {
        if (vivo) {
          setLista(rows);
          set(rows[0] ?? nuova);
          avvisa("");
          notifica("");
        }
      })
      .catch(() => {
        if (vivo) avvisa("Caricamento non riuscito.");
      })
      .finally(() => {
        if (vivo) attendi(false);
      });
    return () => {
      vivo = false;
    };
  }, [reload]);
  const scheda = (id: string) => schede.find((s) => s.id === id);
  const s = scheda(r.servizio);
  const corrente = lista.find((x) => x.id === r.id) ?? nuova;
  const modificata = JSON.stringify(corrente) !== JSON.stringify(r);
  const conflitto = lista.find(
    (x) => x.id !== r.id && x.pagina === r.pagina && x.settore === r.settore,
  );
  function apri(x: Regola) {
    if (modificata && !window.confirm("Abbandonare le modifiche non salvate?"))
      return;
    set(x);
    avvisa("");
    notifica("");
  }
  function modifica(p: Partial<Regola>) {
    set({ ...r, ...p });
    notifica("");
    avvisa("");
  }
  async function salva(azione: "salva" | "elimina") {
    if (busy) return;
    if (
      azione === "elimina" &&
      !window.confirm("Eliminare il pulsante «" + corrente.titolo + "»?")
    )
      return;
    attendi(true);
    avvisa("");
    notifica("");
    try {
      const rows = await rpc(azione, { ...r, titolo: r.titolo.trim() });
      setLista(rows);
      if (azione === "elimina" || !r.id) cerca("");
      set(
        (azione === "elimina"
          ? rows[0]
          : rows.find(
              (x) => x.pagina === r.pagina && x.settore === r.settore,
            )) ?? nuova,
      );
      notifica(
        azione === "elimina"
          ? "Pulsante eliminato."
          : "Regola salvata. Il pulsante si aggiorna entro 30 secondi.",
      );
    } catch (e) {
      const code = (e as { code?: string })?.code;
      avvisa(
        code === "40001"
          ? "Un altro amministratore ha modificato la regola. Ricarica prima di continuare."
          : code === "23505"
            ? "Combinazione già presente. Ricarica le regole."
            : "Salvataggio non confermato. Ricarica le regole per verificare.",
      );
    } finally {
      attendi(false);
    }
  }
  const visibili = lista.filter((x) =>
    [pagine[x.pagina], settori[x.settore], scheda(x.servizio)?.titolo, x.titolo]
      .join(" ")
      .toLowerCase()
      .includes(filtro.trim().toLowerCase()),
  );
  const opzioni = (oggetto: Record<string, string>) =>
    Object.entries(oggetto).map(([v, l]) => (
      <option key={v} value={v}>
        {l}
      </option>
    ));
  return (
    <section className="space-y-4 text-sm">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight">
            Pulsanti nelle pagine aziendali
          </h2>
          <p className="text-muted-foreground">
            Una regola per pagina e settore. Quella specifica ha precedenza su
            «Tutti i settori».
          </p>
        </div>
        <Button variant="brand" disabled={busy} onClick={() => apri(nuova)}>
          <Plus />
          Nuovo pulsante
        </Button>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1.12fr_1fr] items-start">
        <Card className="min-w-0 overflow-hidden">
          <div className="flex items-center gap-3 p-4">
            <Input
              type="search"
              aria-label="Cerca pulsanti"
              value={filtro}
              placeholder="Cerca pagina, settore o servizio"
              onChange={(e) => cerca(e.target.value)}
            />
            <span className="whitespace-nowrap text-xs text-muted-foreground">
              {visibili.length} di {lista.length}
            </span>
          </div>
          <div className="max-h-[60vh] overflow-auto divide-y border-t">
            {visibili.map((x) => {
              const attivo =
                x.attiva &&
                pubblicato(scheda(x.servizio)) &&
                (!x.voce || scheda(x.servizio)?.opzioni.includes(x.voce));
              return (
                <button
                  type="button"
                  disabled={busy}
                  key={x.id}
                  aria-pressed={x.id === r.id}
                  onClick={() => apri(x)}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-muted/40 aria-pressed:bg-orange-50 aria-pressed:shadow-[inset_3px_0_0_#f97316] dark:aria-pressed:bg-orange-950/30"
                >
                  <span className="flex-1 min-w-0">
                    <span className="flex flex-wrap gap-2 items-center">
                      <strong>{pagine[x.pagina]}</strong>
                      <span className="rounded-full border bg-background px-2 py-0.5 text-xs">
                        {settori[x.settore]}
                      </span>
                    </span>
                    <span className="mt-1 block truncate text-muted-foreground">
                      {x.titolo}
                    </span>
                  </span>
                  <span
                    className={
                      attivo
                        ? "text-xs text-emerald-700"
                        : "text-xs text-muted-foreground"
                    }
                  >
                    {attivo
                      ? "Attivo"
                      : x.attiva
                        ? "Non disponibile"
                        : "In pausa"}
                  </span>
                  <ChevronRight className="size-4 text-muted-foreground" />
                </button>
              );
            })}
            {!visibili.length && (
              <p className="p-5 text-muted-foreground">
                {busy ? "Caricamento…" : "Nessun pulsante trovato"}
              </p>
            )}
          </div>
        </Card>
        <Card className="min-w-0 p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void salva("salva");
            }}
          >
            <fieldset disabled={busy} className="space-y-3 min-w-0">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-semibold">
                  {r.id ? "Modifica pulsante" : "Nuovo pulsante"}
                </h3>
                <label className="flex gap-2 items-center">
                  <input
                    type="checkbox"
                    className="size-4 accent-orange-600"
                    checked={r.attiva}
                    onChange={(e) => modifica({ attiva: e.target.checked })}
                  />
                  Attivo
                </label>
              </div>
              <div className="grid gap-2 sm:grid-cols-2 [&_label]:grid [&_label]:gap-1.5 [&_label]:min-w-0">
                <label>
                  Settore
                  <select
                    className={campo}
                    value={r.settore}
                    onChange={(e) => modifica({ settore: e.target.value })}
                  >
                    {opzioni(settori)}
                  </select>
                </label>
                <label>
                  Pagina
                  <select
                    required
                    className={campo}
                    value={r.pagina}
                    onChange={(e) =>
                      modifica({
                        pagina: e.target.value,
                        soglia: soglie[e.target.value]?.[1] ?? null,
                      })
                    }
                  >
                    <option value="">Scegli pagina</option>
                    {opzioni(pagine)}
                  </select>
                </label>
                {soglie[r.pagina] && (
                  <label className="col-span-full">
                    {soglie[r.pagina][0]}
                    <Input
                      type="number"
                      min={1}
                      max={soglie[r.pagina][2]}
                      required
                      value={r.soglia ?? ""}
                      onChange={(e) =>
                        modifica({
                          soglia: e.target.value
                            ? Number(e.target.value)
                            : null,
                        })
                      }
                    />
                  </label>
                )}
                <label className="col-span-full">
                  Servizio
                  <select
                    required
                    className={campo}
                    value={r.servizio}
                    onChange={(e) =>
                      modifica({ servizio: e.target.value, voce: null })
                    }
                  >
                    <option value="">Scegli servizio</option>
                    {schede
                      .filter((x) => pubblicato(x) || x.id === r.servizio)
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.titolo}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="col-span-full">
                  Prestazione
                  <select
                    className={campo}
                    disabled={!s}
                    value={r.voce ?? ""}
                    onChange={(e) => modifica({ voce: e.target.value || null })}
                  >
                    <option value="">Apri la scheda del servizio</option>
                    {s?.opzioni.map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
                <label className="col-span-full">
                  Testo del pulsante
                  <Input
                    required
                    minLength={2}
                    maxLength={48}
                    value={r.titolo}
                    onChange={(e) => modifica({ titolo: e.target.value })}
                    placeholder="Es. Richiedi una consulenza"
                  />
                </label>
              </div>
              <div className="rounded-xl bg-muted/50 p-3">
                <p className="mb-2 text-xs font-medium text-muted-foreground">
                  Anteprima · {pagine[r.pagina] || "Pagina aziendale"}
                </p>
                <span className="inline-flex max-w-full items-center gap-2 rounded-full bg-background border border-orange-200 px-3 py-2 font-medium">
                  <MousePointerClick className="size-4 shrink-0 text-orange-600" />
                  <span className="truncate">
                    {r.titolo || "Testo del pulsante"}
                  </span>
                </span>
              </div>
              {conflitto && (
                <p role="alert" className="text-destructive">
                  Esiste già una regola per questa pagina e settore.{" "}
                  <button
                    type="button"
                    className="underline"
                    onClick={() => apri(conflitto)}
                  >
                    Modifica quella esistente
                  </button>
                </p>
              )}
              {s && !pubblicato(s) && (
                <p>Servizio sospeso. Il pulsante resterà nascosto.</p>
              )}
              {r.voce && !s?.opzioni.includes(r.voce) && (
                <p role="alert">
                  Prestazione non più disponibile. Scegline un’altra.
                </p>
              )}
              {errore && (
                <p role="alert" className="text-destructive">
                  {errore}{" "}
                  <button
                    type="button"
                    className="underline"
                    onClick={() => {
                      attendi(true);
                      ricarica((n) => n + 1);
                    }}
                  >
                    Ricarica
                  </button>
                </p>
              )}
              {esito && (
                <p role="status" className="text-emerald-700">
                  {esito}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  type="submit"
                  variant="brand"
                  disabled={
                    !modificata ||
                    !!conflitto ||
                    r.titolo.trim().length < 2 ||
                    !!(r.voce && !s?.opzioni.includes(r.voce))
                  }
                >
                  <Save />
                  Salva regola
                </Button>
                {r.id && (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() =>
                        apri({ ...r, id: undefined, versione: undefined })
                      }
                    >
                      <Copy />
                      Duplica
                    </Button>
                    <Button
                      type="button"
                      className="ml-auto"
                      variant="ghost"
                      aria-label="Elimina pulsante"
                      onClick={() => void salva("elimina")}
                    >
                      <Trash2 className="text-destructive" />
                    </Button>
                  </>
                )}
              </div>
            </fieldset>
          </form>
        </Card>
      </div>
    </section>
  );
}
