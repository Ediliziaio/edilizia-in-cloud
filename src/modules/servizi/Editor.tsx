import { pagine } from "./posizioni";
import { useState } from "react";
import { ArrowUp, ArrowDown, Eye, Trash2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Foto } from "./Foto";
import { Dettaglio } from "./Dettaglio";
import {
  campo,
  testo,
  importo,
  euro,
  fileLocale,
  stati,
  type Campo,
  type Dati,
  type Scheda,
  type Salva,
} from "./modello";
export const fasi = [
  "Presentazione",
  "Erogazione",
  "Prezzi",
  "Modulo",
  "Pubblicazione",
];
export function Editor({
  iniziale,
  dati,
  salva,
  chiudi,
}: {
  iniziale: Scheda;
  dati: Dati;
  salva: Salva;
  chiudi: () => void;
}) {
  const [s, set] = useState(iniziale);
  const [fase, vai] = useState(0);
  const [preview, vedi] = useState(false);
  const [errore, avvisa] = useState("");
  const [busy, attendi] = useState(false);
  const [righe, scrivi] = useState(s.opzioni.join("\n"));
  const aggiorna = (a: Partial<Scheda>) => set((prev) => ({ ...prev, ...a }));
  const input = (key: keyof Scheda, label: string, multi = false) => {
    const props = {
      value: String(s[key] ?? ""),
      onChange: (e: { target: { value: string } }) =>
        aggiorna({ [key]: e.target.value }),
    };
    return (
      <label>
        {label}
        {multi ? (
          <textarea rows={3} className={testo} {...props} />
        ) : (
          <Input {...props} />
        )}
      </label>
    );
  };
  const numero = (
    key: keyof Scheda,
    label: string,
    scala = 1,
    max = 9999999,
  ) => (
    <label>
      {label}
      <Input
        type="number"
        step={key === "ordine" ? 1 : 0.01}
        min={0}
        max={max}
        value={s[key] == null ? "" : Number(s[key]) / scala}
        onChange={(e) =>
          aggiorna({
            [key]:
              e.target.value === ""
                ? null
                : scala === 100
                  ? Math.round(+e.target.value * 100)
                  : +e.target.value,
          })
        }
      />
    </label>
  );
  const select = (
    key: keyof Scheda,
    label: string,
    opzioni: (string | { id: string; nome: string })[],
    vuoto?: string,
  ) => (
    <label>
      {label}
      <select
        className={campo}
        value={String(s[key] ?? "")}
        onChange={(e) => aggiorna({ [key]: e.target.value })}
      >
        {vuoto && <option value="">{vuoto}</option>}
        {opzioni.map((o) =>
          typeof o === "string" ? (
            <option key={o}>{o}</option>
          ) : (
            <option key={o.id} value={o.id}>
              {o.nome}
            </option>
          ),
        )}
      </select>
    </label>
  );
  const opzioni = righe
    .split("\n")
    .map((v) => v.trim())
    .filter(Boolean);
  const base = importo(s);
  const margine = (n: number | null) =>
    n == null || s.costo == null
      ? "—"
      : euro(n - s.costo) +
        (n ? " · " + (((n - s.costo) * 100) / n).toFixed(1) + "%" : "");
  const scheda = {
    ...s,
    titolo: s.titolo.trim(),
    descrizione: s.descrizione.trim(),
    opzioni,
    attivo: s.pubblicazione === "Pubblicato",
    campi: s.campi.map((f) => ({
      ...f,
      nome: f.nome.trim(),
      scelte: f.scelte.map((x) => x.trim()).filter(Boolean),
    })),
  };
  const problema =
    !scheda.titolo || !scheda.descrizione
      ? "Aggiungi titolo e descrizione."
      : !opzioni.length || new Set(opzioni).size !== opzioni.length
        ? "Inserisci almeno una prestazione, senza doppioni."
        : scheda.campi.some(
              (f) => !f.nome || (f.tipo === "Scelta" && !f.scelte.length),
            ) ||
            new Set(scheda.campi.map((f) => f.nome.toLowerCase())).size !==
              s.campi.length
          ? "Controlla i nomi dei campi e le opzioni."
          : s.dal && s.al && s.dal > s.al
            ? "Controlla il periodo di visibilità."
            : s.faq?.split("\n").some((l) => l.trim() && !l.includes("|"))
              ? "Separa domanda e risposta con |."
              : "";
  function modificaCampo(i: number, a: Partial<Campo>) {
    aggiorna({ campi: s.campi.map((f, k) => (k === i ? { ...f, ...a } : f)) });
  }
  function sposta(i: number, d: number) {
    const x = [...s.campi];
    [x[i], x[i + d]] = [x[i + d], x[i]];
    aggiorna({ campi: x });
  }
  async function immagine(files: FileList | null, galleria = false) {
    if (!files?.length) return;
    attendi(true);
    avvisa("");
    try {
      const items = await Promise.all(
        Array.from(files)
          .slice(0, 3)
          .map((x) => fileLocale(x, true)),
      );
      aggiorna(
        galleria
          ? { galleria: items.map((x) => x.base64) }
          : { copertina: items[0].base64 },
      );
    } catch {
      avvisa("Scegli JPEG, PNG o WebP fino a 300 KB ciascuna.");
    } finally {
      attendi(false);
    }
  }
  if (preview)
    return <Dettaglio dati={dati} s={scheda} indietro={() => vedi(false)} />;
  return (
    <div data-editor-servizi className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-lg font-semibold">
          {iniziale.titolo || "Nuovo servizio"}
        </h2>
        <Button variant="outline" onClick={chiudi}>
          Annulla
        </Button>
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => (problema ? avvisa(problema) : vedi(true))}
        >
          <Eye />
          Anteprima
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        {fasi.map((nome, i) => (
          <Button
            size="sm"
            key={nome}
            variant={i === fase ? "scelta" : "outline"}
            onClick={() => vai(i)}
          >
            {i + 1}. {nome}
          </Button>
        ))}
      </div>
      <Card className="space-y-4 p-5 text-sm [&_label]:grid [&_label]:min-w-0 [&_label]:gap-1.5">
        {fase === 0 && (
          <>
            <div className="grid gap-3 md:grid-cols-2">
              {input("titolo", "Nome servizio")}
              {select("area", "Categoria", dati.categorie)}
            </div>
            {input("descrizione", "Descrizione breve")}
            {input("dettaglio", "Descrizione completa", true)}
            <div className="grid gap-3 md:grid-cols-2">
              {input("destinatari", "A chi è rivolto")}
              {input("chiavi", "Parole chiave")}
              {input("incluso", "Cosa comprende", true)}
              {input("escluso", "Esclusioni", true)}
            </div>
            {input(
              "faq",
              "Domande frequenti · una per riga, domanda | risposta",
              true,
            )}
            <h3 className="font-semibold">Copertina</h3>
            <div className="grid grid-cols-3 gap-2 md:grid-cols-6">
              {Array.from({ length: 22 }, (_, i) => (
                <button
                  key={i}
                  aria-label={"Foto " + (i + 1)}
                  className={
                    "overflow-hidden rounded-lg " +
                    (!s.copertina && s.foto === i
                      ? "ring-2 ring-orange-500"
                      : "")
                  }
                  onClick={() => aggiorna({ foto: i, copertina: "" })}
                >
                  <Foto s={{ foto: i }} />
                </button>
              ))}
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <label>
                Carica copertina · 300 KB
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => void immagine(e.target.files)}
                />
              </label>
              <label>
                Galleria · fino a tre foto
                <input
                  type="file"
                  multiple
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => void immagine(e.target.files, true)}
                />
              </label>
            </div>
            {s.copertina && (
              <img
                className="h-20 rounded-lg"
                alt="Copertina"
                src={s.copertina}
              />
            )}
            {!!s.galleria?.length && (
              <Button
                variant="outline"
                onClick={() => aggiorna({ galleria: [] })}
              >
                Rimuovi galleria
              </Button>
            )}
          </>
        )}
        {fase === 1 && (
          <>
            <div className="grid gap-3 md:grid-cols-2">
              {select("modalita", "Modalità", [
                "Richiesta",
                "Pratica",
                "Consulenza",
                "Preventivo",
                "Appuntamento",
                "Abbonamento",
                "Interna",
                "Partner",
                "API",
                "Collegamento esterno",
              ])}
              {select("partnerId", "Partner", dati.partner, "Gestione interna")}
              {s.modalita === "API" && input("fornitore", "Fornitore API")}
              {input("tempi", "Tempi indicativi")}
              {input("requisito", "Cosa preparare")}
            </div>
            {input("passi", "Come funziona", true)}
            <label>
              Prestazioni, una per riga
              <textarea
                rows={5}
                className={testo}
                value={righe}
                onChange={(e) => scrivi(e.target.value)}
              />
            </label>
            <p className="text-muted-foreground">
              Tutte le modalità raccolgono richieste locali. API, prenotazioni
              esterne e incassi restano disattivati.
            </p>
            <details>
              <summary className="cursor-pointer">
                Stati disponibili · nessuna selezione per tutti
              </summary>
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                {stati
                  .filter(
                    (v) =>
                      ![
                        "Ricevuta",
                        "Consegnata",
                        "Rifiutata",
                        "Accettata",
                      ].includes(v),
                  )
                  .map((v) => (
                    <label className="!flex items-center" key={v}>
                      <input
                        type="checkbox"
                        checked={s.flusso?.includes(v) || false}
                        onChange={(e) =>
                          aggiorna({
                            flusso: e.target.checked
                              ? [...(s.flusso || []), v]
                              : s.flusso?.filter((x) => x !== v),
                          })
                        }
                      />
                      {v}
                    </label>
                  ))}
              </div>
            </details>
          </>
        )}
        {fase === 2 && (
          <>
            <div className="grid gap-3 md:grid-cols-3">
              {numero("centesimi", "Prezzo € · vuoto per preventivo", 100)}
              {numero(
                "costo",
                s.modalita === "API"
                  ? "Costo API per richiesta €"
                  : "Costo partner €",
                100,
              )}
              {numero("iva", "IVA %", 1, 100)}
              {numero("sconto", "Sconto %", 1, 100)}
              {numero(
                "commissione",
                s.modalita === "API"
                  ? "Commissione fornitore %"
                  : "Commissione concordata %",
                1,
                100,
              )}
              <label>
                Periodicità
                <select
                  className={campo}
                  value={s.mensile ? "mese" : "una"}
                  onChange={(e) =>
                    aggiorna({ mensile: e.target.value === "mese" })
                  }
                >
                  <option value="una">Una tantum</option>
                  <option value="mese">Mensile</option>
                </select>
              </label>
            </div>
            <div className="rounded-lg bg-muted p-3">
              Margine lordo sul prezzo scontato, prima di commissioni e IVA ·{" "}
              <strong>{margine(base)}</strong>
            </div>
            <h3 className="font-semibold">
              Prezzi per prestazione · lascia vuoto per usare la tariffa base
            </h3>
            {opzioni.map((o, i) => (
              <div key={i} className="grid items-center gap-2 sm:grid-cols-3">
                <span>{o}</span>
                <Input
                  aria-label={"Prezzo " + o}
                  type="number"
                  min="0"
                  step=".01"
                  placeholder="Prezzo base"
                  value={s.prezzi[o] == null ? "" : Number(s.prezzi[o]) / 100}
                  onChange={(e) =>
                    aggiorna({
                      prezzi: {
                        ...s.prezzi,
                        [o]:
                          e.target.value === ""
                            ? null
                            : Math.round(+e.target.value * 100),
                      },
                    })
                  }
                />
                <small>Margine · {margine(importo(s, o))}</small>
              </div>
            ))}
          </>
        )}
        {fase === 3 && (
          <>
            <p>
              La prestazione è sempre richiesta. Aggiungi solo le informazioni
              necessarie per lavorare la pratica.
            </p>
            {s.campi.map((f, i) => (
              <div key={i} className="space-y-3 rounded-lg border p-3">
                <div className="grid gap-3 md:grid-cols-2">
                  <label>
                    Etichetta
                    <Input
                      value={f.nome}
                      onChange={(e) =>
                        modificaCampo(i, { nome: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    Tipo
                    <select
                      className={campo}
                      value={f.tipo}
                      onChange={(e) =>
                        modificaCampo(i, { tipo: e.target.value })
                      }
                    >
                      {[
                        "Testo",
                        "Testo lungo",
                        "Numero",
                        "Importo",
                        "Data",
                        "Scelta",
                        "Indirizzo",
                        "Cliente",
                        "Cantiere",
                        "Fattura",
                        "Dipendente",
                        "Conferma",
                        "File",
                      ].map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </select>
                  </label>
                </div>
                {f.tipo === "Scelta" && (
                  <label>
                    Opzioni separate da virgola
                    <Input
                      value={f.scelte.join(",")}
                      onChange={(e) =>
                        modificaCampo(i, { scelte: e.target.value.split(",") })
                      }
                    />
                  </label>
                )}
                <div className="flex items-center gap-2">
                  <label className="mr-auto !flex items-center">
                    <input
                      type="checkbox"
                      checked={f.obbligatorio}
                      onChange={(e) =>
                        modificaCampo(i, { obbligatorio: e.target.checked })
                      }
                    />{" "}
                    Obbligatorio
                  </label>
                  <Button
                    size="icon"
                    aria-label="Sposta sopra"
                    disabled={!i}
                    variant="ghost"
                    onClick={() => sposta(i, -1)}
                  >
                    <ArrowUp />
                  </Button>
                  <Button
                    aria-label="Sposta sotto"
                    size="icon"
                    disabled={i === s.campi.length - 1}
                    variant="ghost"
                    onClick={() => sposta(i, 1)}
                  >
                    <ArrowDown />
                  </Button>
                  <Button
                    size="icon"
                    aria-label="Rimuovi campo"
                    variant="ghost"
                    onClick={() =>
                      aggiorna({ campi: s.campi.filter((_, k) => k !== i) })
                    }
                  >
                    <Trash2 />
                  </Button>
                </div>
              </div>
            ))}
            <Button
              variant="outline"
              onClick={() =>
                aggiorna({
                  campi: [
                    ...s.campi,
                    {
                      nome: "",
                      tipo: "Testo",
                      obbligatorio: false,
                      scelte: [],
                    },
                  ],
                })
              }
            >
              <Plus />
              Aggiungi campo
            </Button>
          </>
        )}
        {fase === 4 && (
          <>
            <div className="grid gap-3 md:grid-cols-3">
              {select("pubblicazione", "Pubblicazione", [
                "Bozza",
                "In preparazione",
                "Pubblicato",
                "Sospeso",
                "Archiviato",
              ])}
              {numero("ordine", "Posizione nel catalogo")}
              <fieldset className="col-span-full rounded-lg border p-4">
                <legend className="px-1 font-semibold">
                  Pulsanti nel gestionale
                </legend>
                <p className="mb-3 text-xs text-muted-foreground">
                  Solo per servizi pubblicati e disponibili per l’impresa. Se
                  più servizi usano la stessa pagina, ha priorità il primo in
                  catalogo.
                </p>
                <div className="grid gap-2 sm:grid-cols-3">
                  {Object.entries(pagine).map(([k, t]) => (
                    <label key={k} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={s.pagine?.includes(k) ?? false}
                        onChange={(e) =>
                          aggiorna({
                            pagine: e.target.checked
                              ? [...(s.pagine || []), k]
                              : s.pagine?.filter((v) => v !== k),
                          })
                        }
                      />
                      {t}
                    </label>
                  ))}
                </div>
              </fieldset>
              {input("badge", "Badge")}
              {select("azienda", "Azienda", dati.aziende, "Tutte le aziende")}
              {select("piano", "Piano", dati.piani, "Tutti i piani")}
              {input("province", "Province · RM, MI")}
              <label>
                Dal
                <Input
                  type="date"
                  value={s.dal || ""}
                  onChange={(e) => aggiorna({ dal: e.target.value })}
                />
              </label>
              <label>
                Al
                <Input
                  type="date"
                  value={s.al || ""}
                  onChange={(e) => aggiorna({ al: e.target.value })}
                />
              </label>
              <label className="!flex items-center">
                <input
                  type="checkbox"
                  checked={!!s.evidenza}
                  onChange={(e) => aggiorna({ evidenza: e.target.checked })}
                />{" "}
                In evidenza
              </label>
            </div>
            <details>
              <summary className="cursor-pointer">Servizi correlati</summary>
              <div className="mt-3 grid gap-3 md:grid-cols-3">
                {dati.schede
                  .filter((v) => v.id !== s.id)
                  .map((v) => (
                    <label key={v.id} className="!flex">
                      <input
                        type="checkbox"
                        checked={s.correlati?.includes(v.id) || false}
                        onChange={(e) =>
                          aggiorna({
                            correlati: e.target.checked
                              ? [...(s.correlati || []), v.id]
                              : s.correlati?.filter((x) => x !== v.id),
                          })
                        }
                      />
                      {v.titolo}
                    </label>
                  ))}
              </div>
            </details>
          </>
        )}
        {errore && (
          <p role="alert" className="text-destructive">
            {errore}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant="outline"
            disabled={busy}
            onClick={async () => {
              if (problema) return avvisa(problema);
              attendi(true);
              if (await salva({ tipo: "scheda", dati: scheda })) chiudi();
              else
                avvisa(
                  "Controlla nome, prezzi, dimensioni e revisione del catalogo.",
                );
              attendi(false);
            }}
          >
            Salva · {s.pubblicazione}
          </Button>
          {fase < 4 && (
            <Button variant="brand" onClick={() => vai(fase + 1)}>
              Continua
            </Button>
          )}
        </div>
      </Card>
    </div>
  );
}
