import { useSandbox, servizioTest } from "./Visura";
import { azioni } from "./posizioni";
import { Riferimenti } from "./Riferimenti";
import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clock3,
  ClipboardCheck,
  ChevronDown,
  Megaphone,
  MessagesSquare,
  Target,
  Send,
  Bookmark,
  Info,
  Handshake,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Foto } from "./Foto";
import {
  campo,
  testo,
  prezzo,
  nomePartner,
  nuovoId,
  fileLocale,
  type Dati,
  type Scheda,
  type Salva,
  type FileLocale,
} from "./modello";
const proposte: Record<string, [LucideIcon, string, string]> = {
  "Campagne pubblicitarie": [
    Megaphone,
    "Promuovi i tuoi lavori e raccogli richieste di preventivo nella tua zona.",
    "Vorrei ricevere più richieste per ristrutturazioni complete.",
  ],
  "Gestione social": [
    MessagesSquare,
    "Racconta i tuoi cantieri con foto, video e aggiornamenti sui lavori.",
    "Vorrei mostrare il prima e dopo dei nostri cantieri su Instagram.",
  ],
  "Strategia commerciale": [
    Target,
    "Scegli quali clienti raggiungere e come seguire i contatti fino al preventivo.",
    "Vorrei trasformare più sopralluoghi in contratti firmati.",
  ],
};

export type Bozza = {
  id: string;
  servizio: string;
  voce: string;
  cantiere: string;
  risposte: Record<string, string>;
};
export function Dettaglio({
  azienda,
  dati,
  s,
  indietro,
  invia,
  iniziale,
  bozza,
  salvaBozza,
  correlato,
}: {
  azienda?: string;
  dati: Dati;
  s: Scheda;
  indietro: () => void;
  invia?: Salva;
  iniziale?: string;
  bozza?: Bozza;
  salvaBozza?: (b: Bozza) => void;
  correlato?: (id: string) => void;
}) {
  const [id] = useState(() => bozza?.id || nuovoId());
  const [voce, scegli] = useState(
    [bozza?.voce, iniziale].find((v) => v && s.opzioni.includes(v)) ||
      s.opzioni[0],
  );
  const [cantiere, cambia] = useState(bozza?.cantiere || "");
  const [risposte, scrivi] = useState<Record<string, string>>(
    bozza?.risposte || {},
  );
  const [file, allega] = useState<Record<string, FileLocale>>({});
  const [errore, avvisa] = useState("");
  const [attesa, blocca] = useState(false);
  const partner = dati.partner.find((p) => p.id === s.partnerId);
  const altri = dati.schede
    .filter(
      (x) =>
        x.id !== s.id &&
        (s.correlati?.length ? s.correlati.includes(x.id) : x.area === s.area),
    )
    .slice(0, 4);
  const conCantiere =
    ["Cantiere", "Tecnica"].includes(s.area) || s.id === "polizze";
  const api = s.modalita === "API";
  const suggerimenti: Record<string, string> = {
    legale: "Quale clausola o situazione vuoi far esaminare?",
    incassi:
      "Indica da quanto tempo è scaduta la fattura e i solleciti già inviati.",
    numeri: "Quale commessa o periodo vuoi analizzare?",
    sito: "Quali lavori vuoi mostrare e a quali clienti ti rivolgi?",
    fisco: "Indica il tema generale senza inserire dati fiscali personali.",
  };
  const visura =
    !!invia &&
    servizioTest &&
    s.id === "visure" &&
    api &&
    s.fornitore === "Openapi" &&
    voce === "Visura camerale ordinaria";
  const disponibilita = useSandbox(visura);
  const [ambiente, cambiaAmbiente] = useState(bozza?.risposte.Ambiente || "");
  const canale =
    ambiente || (disponibilita === "pronta" ? "sandbox" : "facsimile");
  const demo = canale === "facsimile";
  const marketing = s.id === "marketing";
  const conFile = s.campi.some((f) => f.tipo === "File");
  const bozzaAttuale = {
    id,
    servizio: s.id,
    voce,
    cantiere,
    risposte: visura
      ? {
          ...Object.fromEntries(
            Object.entries(risposte).filter(([k]) =>
              s.campi.some((f) => f.nome === k),
            ),
          ),
          Ambiente: canale,
          "Partita IVA": "12485671007",
        }
      : Object.fromEntries(
          Object.entries(risposte).filter(
            ([k]) =>
              s.id !== "visure" || !["Ambiente", "Partita IVA"].includes(k),
          ),
        ),
  };
  return (
    <div data-editor-servizi className="space-y-4">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Button size="sm" variant="ghost" className="-ml-2" onClick={indietro}>
          <ArrowLeft />
          {invia ? "Catalogo" : "Torna alla modifica"}
        </Button>
        <span aria-hidden>/</span>
        <span className="truncate">{s.area}</span>
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.55fr)_minmax(340px,1fr)]">
        <Card className="min-w-0 overflow-hidden">
          <Foto s={s} />
          <div className="space-y-5 p-4 text-sm sm:p-5">
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-foreground">
                {s.titolo}
              </h2>
              <p className="mt-1 leading-relaxed text-muted-foreground">
                {s.descrizione}
              </p>
              {api && (
                <p className="mt-2 text-sm font-medium text-orange-700 dark:text-orange-400">
                  {visura
                    ? "Visura di prova · Società di capitali"
                    : s.fornitore + " · Simulazione locale"}
                </p>
              )}
              {!api && partner && (
                <div className="mt-3 flex items-center gap-2">
                  {partner.logo ? (
                    <img
                      src={partner.logo}
                      alt=""
                      className="size-8 object-contain"
                    />
                  ) : (
                    <Handshake className="size-5 text-orange-600" />
                  )}
                  <div>
                    <span className="text-muted-foreground">Partner </span>
                    <strong>{nomePartner(dati, s)}</strong>
                    {partner.profilo && <p>{partner.profilo}</p>}
                  </div>
                </div>
              )}
            </div>
            {s.opzioni.length > 1 && (
              <fieldset className="min-w-0 border-t pt-3">
                <legend className="pr-3 font-semibold">
                  {s.id === "polizze"
                    ? "Scegli una copertura"
                    : "Scegli una prestazione"}
                </legend>
                <div
                  className={marketing ? "grid gap-2" : "flex flex-wrap gap-2"}
                >
                  {s.opzioni.map((x) => {
                    const proposta = marketing ? proposte[x] : undefined;
                    const Icona = proposta?.[0];
                    const scelta = voce === x;
                    return (
                      <button
                        type="button"
                        key={x}
                        aria-label={x}
                        aria-pressed={scelta}
                        onClick={() => scegli(x)}
                        className={`flex items-center gap-3 rounded-xl border px-3 text-left transition-colors hover:border-orange-400 focus-visible:ring-2 focus-visible:ring-orange-500 ${marketing ? "py-3" : "py-2"} ${scelta ? "border-orange-400 bg-orange-50/80 dark:bg-orange-950/30" : "bg-card"}`}
                      >
                        {Icona && (
                          <Icona
                            className={`size-5 shrink-0 ${scelta ? "text-orange-600" : "text-muted-foreground"}`}
                          />
                        )}
                        <span className="flex-1">
                          <span className="font-semibold">{x}</span>
                          {proposta && (
                            <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                              {proposta[1]}
                            </span>
                          )}
                        </span>
                        {(marketing || scelta) && (
                          <span
                            className={`grid size-4 shrink-0 place-items-center rounded-full border ${scelta ? "border-orange-600 bg-orange-600 text-white" : "border-muted-foreground/40"}`}
                          >
                            {scelta && <Check size={12} strokeWidth={3} />}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            )}
            {s.requisito && (
              <div className="flex gap-3 rounded-lg bg-muted/60 p-4">
                <ClipboardCheck className="size-5 shrink-0 text-orange-600" />
                <div>
                  <h3 className="mb-1 font-semibold">Cosa preparare</h3>
                  <p className="whitespace-pre-line">{s.requisito}</p>
                </div>
              </div>
            )}
            {s.dettaglio && (
              <p className="whitespace-pre-line">{s.dettaglio}</p>
            )}
            {s.galleria?.length > 0 && (
              <div className="grid grid-cols-3 gap-2">
                {s.galleria.map((url, i) => (
                  <img
                    key={i}
                    src={url}
                    alt={s.titolo}
                    className="rounded-lg"
                  />
                ))}
              </div>
            )}
            {[
              ["A chi è rivolto", s.destinatari],
              [
                "Come funziona",
                s.passi ||
                  "Dopo l’invio, il team verifica la richiesta. Segui la pratica e scambia messaggi o documenti in “Le mie richieste”.",
              ],

              ["Cosa comprende", s.incluso],
              ["Cosa resta escluso", s.escluso],
            ].map(
              ([k, v]) =>
                v && (
                  <div key={k}>
                    <h3 className="mb-1 font-semibold">{k}</h3>
                    <p className="whitespace-pre-line text-muted-foreground">
                      {v}
                    </p>
                    {k === "Come funziona" && (
                      <ol className="mt-3 grid gap-2 sm:grid-cols-3">
                        {[
                          "Invia la richiesta",
                          api ? "Verifica locale" : "Valutazione del team",
                          "Segui la pratica",
                        ].map((t, i) => (
                          <li
                            className="flex items-center gap-2 text-xs font-medium"
                            key={t}
                          >
                            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-orange-50 text-orange-700">
                              {i + 1}
                            </span>
                            {t}
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                ),
            )}
          </div>
        </Card>
        <Card className="order-3 min-w-0 p-4 lg:order-2 text-sm sm:p-5">
          <h3 className="mb-2 font-semibold">Domande frequenti</h3>
          {(
            s.faq ||
            "Dove trovo l’esito? | Apri Le mie richieste e seleziona la pratica.\nL’invio comporta un addebito? | La prova locale non prevede pagamenti."
          )
            .split("\n")
            .filter(Boolean)
            .map((r, i) => {
              const [domanda, risposta] = r.split("|");
              return (
                <details key={i} className="group border-t py-3 last:pb-0">
                  <summary className="flex cursor-pointer items-center justify-between gap-3 font-medium">
                    {domanda}
                    <ChevronDown className="size-4 transition-transform group-open:rotate-180" />
                  </summary>
                  <p className="pt-2 text-muted-foreground">{risposta}</p>
                </details>
              );
            })}
        </Card>
        <div className="order-2 min-w-0 space-y-4 lg:order-1 lg:col-start-2 lg:row-start-1 lg:row-span-2 lg:sticky lg:top-16">
          <Card className="min-w-0 p-4 sm:p-5">
            <form
              className="space-y-4 text-sm [&_label]:grid [&_label]:gap-1.5"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!invia || attesa) return;
                blocca(true);
                avvisa("");
                const ok = await invia({
                  tipo: "richiesta",
                  op: id,
                  dati: { ...bozzaAttuale, file },
                });
                if (!ok)
                  avvisa(
                    "Invio non confermato. Controlla la connessione o riapri la scheda per aggiornare il listino.",
                  );
                blocca(false);
              }}
            >
              <h3 className="text-lg font-bold tracking-tight">
                La tua richiesta
              </h3>
              <div
                className="space-y-2 rounded-xl bg-muted/60 p-4"
                aria-live="polite"
              >
                <p className="font-semibold">{voce}</p>
                <div className="flex flex-wrap items-baseline justify-between gap-1 border-t pt-2">
                  <span className="text-muted-foreground">
                    {visura ? "Listino demo · nessun addebito" : "Prezzo"}
                  </span>
                  <strong className="text-base">{prezzo(s, voce)}</strong>
                  {s.iva != null && <small>IVA {s.iva}% esclusa</small>}
                </div>
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Clock3 size={14} />
                  {s.tempi || "Tempi da concordare"}
                </p>
              </div>
              {visura && (
                <div className="space-y-3">
                  <label>
                    Modalità di prova
                    <select
                      className={campo}
                      value={canale}
                      onChange={(e) => cambiaAmbiente(e.target.value)}
                    >
                      <option
                        value="sandbox"
                        disabled={disponibilita !== "pronta"}
                      >
                        Openapi Sandbox
                      </option>
                      <option value="facsimile">Facsimile locale</option>
                    </select>
                  </label>
                  <p role="status" className="text-xs text-muted-foreground">
                    {disponibilita === "assente"
                      ? "Sandbox senza token. Puoi provare il flusso con un PDF generato in locale."
                      : disponibilita === "errore"
                        ? "Gateway locale non raggiungibile."
                        : disponibilita === "controllo"
                          ? "Verifica configurazione…"
                          : "Token sandbox configurato. La prova usa i dati di esempio di Openapi."}
                  </p>
                  <label>
                    Partita IVA di esempio
                    <Input readOnly value="12485671007" />
                  </label>
                </div>
              )}
              {api && !visura && !s.campi.length && (
                <label>
                  Riferimenti di prova
                  <Input
                    value={risposte.Riferimenti || ""}
                    maxLength={160}
                    placeholder={
                      /catastal|mappa|planimetr|ipotecar/i.test(voce)
                        ? "Comune, foglio, particella"
                        : s.id === "invii"
                          ? "Descrivi l’operazione da simulare"
                          : "Partita IVA o ragione sociale"
                    }
                    onChange={(e) =>
                      scrivi({ ...risposte, Riferimenti: e.target.value })
                    }
                  />
                </label>
              )}
              {!api && suggerimenti[s.id] && !s.campi.length && (
                <label>
                  Dettagli della richiesta
                  <textarea
                    className={testo}
                    rows={4}
                    maxLength={1500}
                    placeholder={suggerimenti[s.id]}
                    value={risposte.Dettagli || ""}
                    onChange={(e) =>
                      scrivi({ ...risposte, Dettagli: e.target.value })
                    }
                  />
                </label>
              )}
              {marketing && !s.campi.length && (
                <>
                  <label>
                    Zona di intervento
                    <Input
                      placeholder="Es. Milano e provincia"
                      maxLength={120}
                      value={risposte.Zona || ""}
                      onChange={(e) =>
                        scrivi({ ...risposte, Zona: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    Qual è il tuo obiettivo?
                    <textarea
                      className={testo}
                      rows={3}
                      maxLength={1500}
                      placeholder={
                        proposte[voce]?.[2] ||
                        "Indica i lavori che vuoi promuovere"
                      }
                      value={risposte.Obiettivo || ""}
                      onChange={(e) =>
                        scrivi({ ...risposte, Obiettivo: e.target.value })
                      }
                    />
                  </label>
                </>
              )}
              {conCantiere && !s.campi.some((f) => f.tipo === "Cantiere") && (
                <label>
                  Cantiere di riferimento
                  <Input
                    list="eic-rif-Cantiere"
                    value={cantiere}
                    onChange={(e) => cambia(e.target.value)}
                    maxLength={120}
                    placeholder="Indirizzo o nome commessa"
                  />
                </label>
              )}
              {azienda &&
                [
                  ...new Set([
                    ...s.campi.map((f) => f.tipo),
                    ...(conCantiere ? ["Cantiere"] : []),
                  ]),
                ]
                  .filter((t) =>
                    ["Cliente", "Dipendente", "Cantiere", "Fattura"].includes(
                      t,
                    ),
                  )
                  .map((tipo) => (
                    <Riferimenti key={tipo} azienda={azienda} tipo={tipo} />
                  ))}
              {s.id === "polizze" && !s.campi.length && (
                <label>
                  Dettagli della richiesta
                  <textarea
                    className={testo}
                    rows={3}
                    maxLength={1500}
                    placeholder="Indica la durata, il valore dei lavori e le tue esigenze"
                    value={risposte.Dettagli || ""}
                    onChange={(e) =>
                      scrivi({ ...risposte, Dettagli: e.target.value })
                    }
                  />
                </label>
              )}
              {s.campi.map((f) => {
                const props = {
                  required: f.obbligatorio,
                  value: risposte[f.nome] || "",
                  onChange: (e: { target: { value: string } }) =>
                    scrivi({ ...risposte, [f.nome]: e.target.value }),
                };
                return (
                  <label key={f.nome}>
                    {f.nome}
                    {f.obbligatorio ? " *" : ""}
                    {f.tipo === "File" ? (
                      <input
                        type="file"
                        accept=".pdf,.png,.jpeg,.jpg"
                        required={f.obbligatorio}
                        onChange={async (e) => {
                          const input = e.currentTarget,
                            doc = input.files?.[0];
                          const next = { ...file };
                          delete next[f.nome];
                          allega(next);
                          scrivi({ ...risposte, [f.nome]: "" });
                          if (!doc) return;
                          blocca(true);
                          avvisa("");
                          try {
                            const v = await fileLocale(doc);
                            allega({ ...next, [f.nome]: v });
                            scrivi({ ...risposte, [f.nome]: v.nome });
                          } catch {
                            input.value = "";
                            avvisa("Allega un PDF, PNG o JPEG fino a 2 MB.");
                          } finally {
                            blocca(false);
                          }
                        }}
                      />
                    ) : f.tipo === "Conferma" ? (
                      <input
                        type="checkbox"
                        checked={props.value === "Sì"}
                        required={f.obbligatorio}
                        onChange={(e) =>
                          scrivi({
                            ...risposte,
                            [f.nome]: e.target.checked ? "Sì" : "",
                          })
                        }
                      />
                    ) : f.tipo === "Scelta" ? (
                      <select className={campo} {...props}>
                        <option value="">Seleziona</option>
                        {f.scelte.map((x) => (
                          <option key={x}>{x}</option>
                        ))}
                      </select>
                    ) : f.tipo === "Testo lungo" ? (
                      <textarea className={testo} maxLength={3000} {...props} />
                    ) : (
                      <Input
                        list={"eic-rif-" + f.tipo}
                        {...props}
                        type={
                          f.tipo === "Data"
                            ? "date"
                            : ["Numero", "Importo"].includes(f.tipo)
                              ? "number"
                              : "text"
                        }
                        step="any"
                        maxLength={500}
                        placeholder={f.tipo}
                      />
                    )}
                  </label>
                );
              })}
              <p className="flex gap-2 text-xs leading-relaxed text-muted-foreground">
                <Info className="mt-0.5 size-4 shrink-0" />
                <span>
                  {visura
                    ? demo
                      ? "Il PDF sarà un facsimile locale senza valore ufficiale. Nessun dato verrà inviato a Openapi."
                      : "Invio alla sandbox Openapi della sola partita IVA di esempio. Nessun acquisto in produzione."
                    : api
                      ? "Simulazione con dati di esempio. La richiesta resta nel gestionale locale. Nessun acquisto o invio a Openapi."
                      : "Prova locale senza addebiti. Il Super Admin riceve la richiesta e può condividerla con il partner. Usa dati di esempio."}
                </span>
              </p>
              {errore && (
                <p role="alert" className="text-destructive">
                  {errore}
                </p>
              )}
              <Button
                variant="brand"
                className="w-full"
                disabled={
                  !invia ||
                  attesa ||
                  (visura &&
                    (disponibilita === "errore" ||
                      disponibilita === "controllo" ||
                      (!demo && disponibilita !== "pronta")))
                }
                type="submit"
              >
                <Send />
                {visura
                  ? demo
                    ? "Genera facsimile locale"
                    : "Richiedi visura in sandbox"
                  : invia
                    ? api
                      ? "Simula richiesta"
                      : azioni[s.id] || "Invia richiesta locale"
                    : "Anteprima"}
              </Button>
              {salvaBozza && (
                <Button
                  variant="outline"
                  className="w-full"
                  type="button"
                  onClick={() =>
                    salvaBozza({
                      ...bozzaAttuale,
                      risposte: Object.fromEntries(
                        Object.entries(bozzaAttuale.risposte).filter(
                          ([nome]) =>
                            !s.campi.some(
                              (f) => f.tipo === "File" && f.nome === nome,
                            ),
                        ),
                      ),
                    })
                  }
                >
                  <Bookmark />
                  {conFile ? "Salva bozza senza allegati" : "Salva bozza"}
                </Button>
              )}
            </form>
          </Card>
          {correlato && altri.length > 0 && (
            <Card className="min-w-0 space-y-3 p-4 text-sm sm:p-5">
              <h3 className="font-semibold">Servizi correlati</h3>
              {altri.map((a) => (
                <button
                  key={a.id}
                  onClick={() => correlato(a.id)}
                  className="flex w-full items-center gap-3 text-left font-medium transition-colors hover:text-orange-600"
                >
                  <span className="w-24 shrink-0 overflow-hidden rounded-md">
                    <Foto s={a} />
                  </span>
                  <span className="flex-1">{a.titolo}</span>
                  <ArrowRight className="size-4 shrink-0" />
                </button>
              ))}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
