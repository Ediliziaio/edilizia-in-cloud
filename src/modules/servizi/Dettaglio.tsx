import { soloContatto } from "./contatto";
import { RichiediContatto } from "./RichiediContatto";
import { proposte } from "./propostePopup";
import { fotoPopup, testiPopup } from "./configPopup";
import { aiutoVoce } from "./testiFinestra";
import { compila, type Contesto } from "./Contesto";
import { pagine } from "./posizioni";
import { useSandbox, servizioTest, provaDisponibile } from "./Visura";
import { azioni } from "./posizioni";
import { Riferimenti } from "./Riferimenti";
import { useState } from "react";
import {
  CheckCircle2,
  ArrowLeft,
  ArrowRight,
  Check,
  Clock3,
  ClipboardCheck,
  ChevronDown,
  Send,
  Bookmark,
  Info,
  Handshake,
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
  finestra = false,
  torna = "Catalogo",
  invia,
  iniziale,
  contesto,
  mancante,
  bozza,
  salvaBozza,
  correlato,
}: {
  azienda?: string;
  dati: Dati;
  s: Scheda;
  indietro: () => void;
  finestra?: boolean;
  torna?: string;
  invia?: Salva;
  iniziale?: string;
  contesto?: Contesto | null;
  mancante?: boolean;
  bozza?: Bozza;
  salvaBozza?: (b: Bozza) => void;
  correlato?: (id: string) => void;
}) {
  const [id] = useState(() => bozza?.id || nuovoId());
  const [voce, scegli] = useState(
    [bozza?.voce, iniziale].find((v) => v && s.opzioni.includes(v)) ||
      s.opzioni[0],
  );
  const [cantiere, cambia] = useState(
    bozza?.cantiere ?? (s.id === "enea" ? contesto?.luogo : "") ?? "",
  );
  const [risposte, scrivi] = useState<Record<string, string>>(
    () => bozza?.risposte ?? compila(contesto),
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
  const contatto = soloContatto(s);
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
    provaDisponibile(s.id, voce) &&
    api &&
    s.fornitore === "Openapi";
  const iban = voce === "Verifica IBAN e intestatario";
  const ipoteca = voce === "Ispezione ipotecaria";
  const esempio = iban
    ? "Conto di prova · IT60 … 3456"
    : ipoteca
      ? "Roma 1 · Fabbricati · Foglio 872 · Particella 405 · Sub 5"
      : "12485671007";
  const disponibilita = useSandbox(visura);
  const [ambiente, cambiaAmbiente] = useState(bozza?.risposte.Ambiente || "");
  const canale =
    ambiente || (disponibilita === "pronta" ? "sandbox" : "facsimile");
  const demo = canale === "facsimile";
  const marketing = s.id === "marketing";
  const [obiettivi, ricorda] = useState<Record<string, string>>({});
  const guidata =
    marketing ||
    (finestra &&
      (s.id === "incassi" ||
        s.opzioni.some((x) => s.popup?.voci?.[x]?.descrizione?.trim())));
  const popup = testiPopup(s, voce);
  const conFile = s.campi.some((f) => f.tipo === "File");
  const bozzaAttuale = {
    id,
    servizio: s.id,
    voce,
    cantiere,
    risposte: visura
      ? {
          ...Object.fromEntries(
            Object.entries(risposte).filter(
              ([k]) =>
                s.campi.some((f) => f.nome === k) ||
                ["Impresa", "P. IVA di riferimento", "Immobile"].includes(k),
            ),
          ),
          Ambiente: canale,
          [iban
            ? "Beneficiario di esempio"
            : ipoteca
              ? "Immobile di esempio"
              : "Partita IVA"]: esempio,
        }
      : Object.fromEntries(
          Object.entries(risposte).filter(
            ([k]) =>
              !api ||
              ![
                "Ambiente",
                "Partita IVA",
                "Beneficiario di esempio",
                "Immobile di esempio",
              ].includes(k),
          ),
        ),
  };
  return (
    <div data-editor-servizi className="space-y-4">
      {!finestra && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Button
            size="sm"
            variant="ghost"
            className="-ml-2"
            onClick={indietro}
          >
            <ArrowLeft />
            {invia ? torna : "Torna alla modifica"}
          </Button>
          <span aria-hidden>/</span>
          <span className="truncate">{s.area}</span>
        </div>
      )}
      <div
        className={
          finestra
            ? "grid items-start gap-5 lg:grid-cols-[minmax(0,1.18fr)_minmax(390px,1fr)]"
            : "grid items-start gap-5 lg:grid-cols-[minmax(0,1.55fr)_minmax(340px,1fr)]"
        }
      >
        <Card className="min-w-0 overflow-hidden">
          <div className="relative">
            <Foto
              s={
                finestra
                  ? fotoPopup(s, voce)
                  : s.id === "enea" &&
                      voce === "Serramenti e infissi" &&
                      !s.copertina
                    ? {
                        ...s,
                        copertina:
                          "/module-art/serramenti-finestre-cover-02.jpg",
                      }
                    : s
              }
            />
            {finestra && (
              <div className="absolute inset-0 break-words flex flex-col justify-end bg-gradient-to-t from-[#071c38]/95 via-[#071c38]/35 to-transparent px-5 pb-4 text-white">
                <span className="mb-1 flex items-center gap-2 text-xs font-medium">
                  <span className="w-5 h-0.5 bg-orange-400" />
                  {s.area}
                </span>
                <h2 className="text-xl sm:text-2xl font-bold tracking-tight leading-tight">
                  {popup.titolo}
                </h2>
              </div>
            )}
          </div>
          <div
            className={
              finestra
                ? "space-y-4 p-4 text-sm sm:p-5"
                : "space-y-5 p-4 text-sm sm:p-5"
            }
          >
            <div>
              {!finestra && (
                <h2 className="text-2xl font-bold tracking-tight text-foreground">
                  {s.titolo}
                </h2>
              )}
              <p
                className={
                  finestra
                    ? "leading-relaxed text-foreground"
                    : "mt-1 leading-relaxed text-muted-foreground"
                }
              >
                {finestra ? popup.intro : s.descrizione}
              </p>
              {api && (
                <p className="mt-2 text-sm font-medium text-orange-700 dark:text-orange-400">
                  {visura
                    ? voce + " · Prova"
                    : "Servizio digitale · Simulazione locale"}
                </p>
              )}
              {!api && partner && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {partner.logo ? (
                    <img
                      src={partner.logo}
                      alt=""
                      className={
                        partner.logo === "/servizi/pratica-rapida.png"
                          ? "w-36 max-w-full rounded-md bg-white p-2"
                          : "size-8 object-contain"
                      }
                    />
                  ) : (
                    <Handshake className="size-5 text-orange-600" />
                  )}
                  <div>
                    <span className="text-muted-foreground">
                      {finestra ? "Con " : "Partner "}
                    </span>
                    <strong>{nomePartner(dati, s)}</strong>
                    {partner.profilo && <p>{partner.profilo}</p>}
                  </div>
                </div>
              )}
            </div>
            {(s.opzioni.length > 1 ||
              (finestra && s.popup?.voci?.[voce]?.descrizione?.trim())) && (
              <fieldset className="min-w-0 border-t pt-3">
                <legend className="pr-3 font-semibold">
                  {finestra
                    ? popup.scelta
                    : s.id === "polizze"
                      ? "Scegli una copertura"
                      : "Scegli una prestazione"}
                </legend>
                <div
                  className={guidata ? "grid gap-2" : "flex flex-wrap gap-2"}
                >
                  {s.opzioni.map((x) => {
                    const proposta = guidata ? proposte[x] : undefined;
                    const Icona = proposta?.[0];
                    const descrizione =
                      (finestra && s.popup?.voci?.[x]?.descrizione?.trim()) ||
                      proposta?.[1];
                    const scelta = voce === x;
                    return (
                      <button
                        type="button"
                        key={x}
                        aria-label={x}
                        aria-pressed={scelta}
                        onClick={() => {
                          scegli(x);
                          if (finestra && marketing && x !== voce) {
                            ricorda({
                              ...obiettivi,
                              [voce]: risposte.Obiettivo || "",
                            });
                            scrivi({
                              ...risposte,
                              Obiettivo:
                                obiettivi[x] ??
                                (x === iniziale
                                  ? compila(contesto).Obiettivo || ""
                                  : ""),
                            });
                          }
                        }}
                        className={`flex items-center gap-3 rounded-xl border px-3 text-left transition-colors hover:border-orange-400 focus-visible:ring-2 focus-visible:ring-orange-500 ${marketing ? "py-3" : "py-2"} ${scelta ? "border-orange-400 bg-orange-50/80 dark:bg-orange-950/30" : "bg-card"}`}
                      >
                        {Icona && (
                          <Icona
                            className={`size-5 shrink-0 ${scelta ? "text-orange-600" : "text-muted-foreground"}`}
                          />
                        )}
                        <span className="flex-1">
                          <span className="font-semibold">{x}</span>
                          {descrizione && (
                            <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                              {descrizione}
                            </span>
                          )}
                        </span>
                        {(guidata || scelta) && (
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
            {!contatto && s.requisito && (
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
                contatto
                  ? undefined
                  : finestra
                    ? s.passi
                    : s.passi ||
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
                    {!finestra && k === "Come funziona" && (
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
            "Dove trovo l’esito? | Apri Le mie richieste e seleziona la pratica.\nL’invio comporta un addebito? | L’invio non comporta pagamenti automatici."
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
        <div
          className={
            "order-2 min-w-0 space-y-4 lg:order-1 lg:col-start-2 lg:row-start-1 lg:row-span-2 lg:sticky " +
            (finestra ? "lg:top-0" : "lg:top-16")
          }
        >
          <Card
            className={
              finestra ? "min-w-0 p-4 sm:p-5 shadow-sm" : "min-w-0 p-4 sm:p-5"
            }
          >
            {contatto ? (
              <RichiediContatto
                id={id}
                servizio={s.id}
                voce={voce}
                invia={invia}
                titolo={popup.modulo}
                pulsante={popup.invia}
              />
            ) : (
              <form
                className={
                  finestra
                    ? "space-y-3.5 text-sm [&_label]:grid [&_label]:gap-1.5 [&_label]:font-medium [&_textarea]:font-normal [&_input]:font-normal"
                    : "space-y-4 text-sm [&_label]:grid [&_label]:gap-1.5"
                }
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
                  {finestra ? popup.modulo : "La tua richiesta"}
                </h3>
                {finestra &&
                  contesto &&
                  Object.keys(compila(contesto)).length > 0 && (
                    <div className="flex items-start gap-2 text-sm text-muted-foreground">
                      <CheckCircle2 className="size-4 mt-0.5 text-emerald-600 shrink-0" />
                      <span>
                        {bozza
                          ? "Bozza ripresa"
                          : contesto.motivo ||
                            "Dati da " + pagine[contesto.evento]}{" "}
                        · Puoi modificare i dati prima dell’invio.
                      </span>
                    </div>
                  )}
                {finestra && popup.aiuto && (
                  <p className="text-sm text-muted-foreground">{popup.aiuto}</p>
                )}
                {mancante && (
                  <p role="status" className="rounded-lg bg-muted p-3 text-xs">
                    Dati di origine non disponibili. Verifica e compila i campi
                    prima di procedere.
                  </p>
                )}
                {!finestra &&
                  contesto &&
                  Object.keys(compila(contesto)).length > 0 && (
                    <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-3 text-sm dark:bg-blue-950/30">
                      <strong>Richiesta precompilata</strong>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {contesto.motivo || pagine[contesto.evento]} · Controlla
                        i dati prima dell’invio.
                      </p>
                    </div>
                  )}
                {api &&
                  ["Impresa", "P. IVA di riferimento", "Immobile"]
                    .filter((k) => k in risposte)
                    .map((k) => (
                      <label key={k}>
                        {k}
                        <Input
                          maxLength={120}
                          value={risposte[k]}
                          onChange={(e) =>
                            scrivi({ ...risposte, [k]: e.target.value })
                          }
                        />
                      </label>
                    ))}
                {visura &&
                  ("Impresa" in risposte ||
                    "Immobile" in risposte ||
                    "P. IVA di riferimento" in risposte) && (
                    <p className="text-xs text-muted-foreground">
                      Questi riferimenti restano nella pratica locale. Il
                      documento di prova riguarda solo i dati di esempio
                      indicati sotto.
                    </p>
                  )}
                <div
                  className={
                    finestra
                      ? "space-y-1.5 rounded-xl border bg-muted/40 p-3.5"
                      : "space-y-2 rounded-xl bg-muted/60 p-4"
                  }
                  aria-live="polite"
                >
                  <p className="font-semibold">{voce}</p>
                  <div className="flex flex-wrap items-baseline justify-between gap-1 border-t pt-2">
                    <span className="text-muted-foreground">
                      {visura ? "Listino demo · nessun addebito" : "Prezzo"}
                    </span>
                    <strong className="text-base">{prezzo(s, voce)}</strong>
                    {s.iva != null ? (
                      <small>IVA {s.iva}% esclusa</small>
                    ) : (
                      s.id === "enea" &&
                      s.centesimi != null && <small>IVA esclusa</small>
                    )}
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
                          Sandbox · Dati di prova
                        </option>
                        <option value="facsimile">Facsimile locale</option>
                      </select>
                    </label>
                    <p role="status" className="text-xs text-muted-foreground">
                      {disponibilita === "assente"
                        ? "Servizio di prova non disponibile. Puoi provare il flusso con un PDF generato in locale."
                        : disponibilita === "errore"
                          ? "Gateway locale non raggiungibile."
                          : disponibilita === "controllo"
                            ? "Verifica configurazione…"
                            : "La prova usa soltanto dati di esempio e non ha valore ufficiale."}
                    </p>
                    <label>
                      {iban
                        ? "IBAN di esempio"
                        : ipoteca
                          ? "Immobile di esempio"
                          : "Partita IVA di esempio"}
                      <span className="rounded-lg border bg-muted/40 p-3 font-medium">
                        {esempio}
                      </span>
                      {iban && (
                        <span>
                          Il PDF indica se il nome del beneficiario corrisponde
                          al conto di prova. Nessun bonifico.
                        </span>
                      )}
                      {ipoteca && (
                        <span>
                          Riceverai l’elenco delle note per l’immobile di prova,
                          se disponibile.
                        </span>
                      )}
                    </label>
                  </div>
                )}
                {api && !visura && iban && (
                  <p className="text-sm text-muted-foreground">
                    Simulazione con dati fittizi. Nessun controllo bancario
                    reale. Non inserire coordinate bancarie.
                  </p>
                )}
                {api &&
                  !visura &&
                  voce !== "Verifica IBAN e intestatario" &&
                  !s.campi.length && (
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
                    {finestra && s.id === "incassi"
                      ? "A che punto è il pagamento?"
                      : "Dettagli della richiesta"}
                    {finestra && !popup.aiuto && aiutoVoce[voce] && (
                      <span className="text-xs font-normal text-muted-foreground">
                        {aiutoVoce[voce]}
                      </span>
                    )}
                    <textarea
                      className={testo}
                      rows={4}
                      maxLength={1500}
                      placeholder={
                        finestra && s.id === "incassi"
                          ? "Es. Il saldo di 2.400 € è scaduto il 10 maggio. Ho inviato due email senza ricevere risposta."
                          : suggerimenti[s.id]
                      }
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
                      {finestra && !popup.aiuto && aiutoVoce[voce] && (
                        <span className="text-xs font-normal text-muted-foreground">
                          {aiutoVoce[voce]}
                        </span>
                      )}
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
                        <textarea
                          className={testo}
                          maxLength={3000}
                          {...props}
                        />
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
                    {!import.meta.env.DEV ? "Il team riceverà la richiesta e potrà condividerla con il partner indicato. Nessun pagamento automatico." : visura
                      ? demo
                        ? "Il PDF sarà un facsimile locale senza valore ufficiale. Nessun dato verrà inviato all’esterno."
                        : "Invieremo solo dati di esempio alla sandbox. Nessun addebito."
                      : api
                        ? "Simulazione con dati di esempio. La richiesta resta nel gestionale locale. Nessun addebito o invio esterno."
                        : finestra
                          ? "Prova locale senza addebiti. Usa dati di esempio. Il Super Admin riceve la richiesta e decide se condividerla con il partner."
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
                  className="w-full whitespace-normal h-auto min-h-10"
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
                  {attesa
                    ? "Invio in corso…"
                    : finestra &&
                        (!visura ||
                          s.popup?.invia?.trim() ||
                          s.popup?.voci?.[voce]?.invia?.trim())
                      ? popup.invia
                      : visura
                        ? demo
                          ? "Genera facsimile locale"
                          : iban
                            ? "Verifica IBAN di prova"
                            : ipoteca
                              ? "Richiedi ispezione di prova"
                              : "Richiedi visura di prova"
                        : invia
                          ? api
                            ? "Simula richiesta"
                            : attesa
                              ? "Invio in corso…"
                              : azioni[s.id] || "Invia richiesta"
                          : "Anteprima"}
                </Button>
                {(salvaBozza || (finestra && !invia)) && (
                  <Button
                    variant={finestra ? "ghost" : "outline"}
                    disabled={attesa || !salvaBozza}
                    className="w-full"
                    type="button"
                    onClick={() =>
                      salvaBozza?.({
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
                    {finestra
                      ? popup.bozza + (conFile ? " senza allegati" : "")
                      : conFile
                        ? "Salva bozza senza allegati"
                        : "Salva bozza"}
                  </Button>
                )}
              </form>
            )}
          </Card>
          {finestra && !contatto && (
            <section className="px-2 pt-1 pb-3 text-sm">
              <h3 className="font-semibold mb-3">Dopo l’invio</h3>
              <ol className="space-y-3">
                {popup.passi.map((t, i) => (
                  <li
                    key={i}
                    className="flex items-start gap-3 text-muted-foreground"
                  >
                    <span className="rounded-full bg-card text-orange-700 dark:text-orange-300 font-semibold shadow-sm size-6 shrink-0 grid place-items-center text-xs">
                      {i + 1}
                    </span>
                    <span>{t}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}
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
