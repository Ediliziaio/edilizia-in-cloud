import { cn } from "@/lib/utils";
import { StatoVisura, servizioTest, provaDisponibile } from "./Visura";
import { useState } from "react";
import {
  Eye,
  ArrowLeft,
  Columns3,
  Download,
  List,
  Paperclip,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import {
  campo,
  testo,
  stati,
  euro,
  fileLocale,
  nuovoId,
  type Dati,
  type Salva,
  type Scarica,
  type Richiesta,
} from "./modello";
type Props = {
  pratica?: string;
  selezionaPratica?: (id: string) => void;
  dati: Dati;
  salva: Salva;
  scarica: Scarica;
  admin?: boolean;
};
const data = (v: string) =>
  new Date(v).toLocaleString("it-IT", {
    dateStyle: "short",
    timeStyle: "short",
  });
const codice = (r: Richiesta) => r.id.slice(0, 8).toUpperCase();
function consentiti(d: Dati, r: Richiesta) {
  const lista = d.schede.find((s) => s.id === r.servizio)?.flusso;
  return stati.filter(
    (s) =>
      s === r.stato ||
      (!["Accettata", "Consegnata", "Rifiutata"].includes(s) &&
        (!lista?.length || lista.includes(s) || s === "Ricevuta")),
  );
}
export function Richieste(props: Props) {
  const { dati, admin, salva } = props;
  const [q, cerca] = useState(""),
    [stato, filtra] = useState(""),
    [azienda, scegli] = useState(""),
    [interno, seleziona] = useState("");
  const id = props.pratica ?? interno,
    apri = props.selezionaPratica ?? seleziona;
  const [kanban, vista] = useState(false);
  const [preventivo, offri] = useState(false);
  const [errore, avvisa] = useState("");
  const righe = dati.richieste;
  const corrente = righe.find((r) => r.id === id);
  const elenco = righe.filter(
    (r) =>
      (!azienda || r.azienda === azienda) &&
      (!stato || r.stato === stato) &&
      [
        codice(r),
        r.nome,
        r.referente,
        r.risposte?.Referente,
        r.risposte?.Email,
        r.risposte?.Telefono,
        r.voce,
        r.partner,
        r.cantiere,
        r.titolo,
        r.gestione?.responsabile,
        r.risposte?.["Partita IVA"],
        ...r.eventi.filter((e) => !e.interno).map((e) => e.file),
      ]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  async function sposta(r: Richiesta, v: string) {
    if (v === r.stato) return;
    if (!consentiti(dati, r).includes(v)) {
      avvisa("Apri il dettaglio per verificare i passaggi disponibili.");
      return;
    }
    if (v === "Preventivo inviato") {
      offri(true);
      apri(r.id);
      return;
    }
    avvisa("");
    await salva({
      tipo: "stato",
      dati: { id: r.id, versione: r.versione, stato: v },
    });
  }
  if (corrente)
    return (
      <Pratica
        key={id}
        {...props}
        r={corrente}
        offerta={preventivo}
        chiudi={() => {
          offri(false);
          apri("");
        }}
      />
    );
  function card(r: Richiesta) {
    return (
      <Card
        key={r.id}
        draggable={admin && kanban}
        onDragStart={(e) => e.dataTransfer.setData("text/plain", r.id)}
        className="flex flex-wrap items-center gap-3 p-4 text-sm transition-colors hover:border-orange-300"
      >
        <button
          className="min-w-40 flex-1 text-left"
          onClick={() => apri(r.id)}
        >
          <p className="text-xs text-muted-foreground">
            {admin && r.nome + " · "}#{codice(r)} · {data(r.data)}
          </p>
          <h3 className="my-1 font-semibold">
            {r.titolo} · {r.voce}
          </h3>
          <p className="text-muted-foreground">
            {[
              r.gestione?.condivisa
                ? "Condivisa con " +
                  dati.partner.find((p) => p.id === r.gestione.partnerId)?.nome
                : r.partner,
              r.cantiere,
              r.gestione?.responsabile,
              r.gestione?.scadenza,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </button>
        <strong>
          {r.preventivo != null
            ? euro(r.preventivo)
            : r.risposte?.Tipo === "Richiesta di contatto"
              ? "Ricontatto"
              : r.prezzo}
        </strong>
        {admin ? (
          <select
            aria-label={"Stato " + r.nome + " " + r.titolo}
            value={r.stato}
            className={campo + " !w-auto max-w-full"}
            onChange={(e) => void sposta(r, e.target.value)}
          >
            {consentiti(dati, r).map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        ) : (
          <span className="rounded-full bg-muted px-3 py-1">{r.stato}</span>
        )}
        <Button size="sm" variant="outline" onClick={() => apri(r.id)}>
          Dettagli
        </Button>
      </Card>
    );
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Input
          type="search"
          className="min-w-0 basis-full lg:min-w-48 lg:flex-1 max-lg:!min-h-11"
          aria-label="Cerca per codice, servizio o referente"
          placeholder="Codice, servizio o referente"
          value={q}
          onChange={(e) => cerca(e.target.value)}
        />
        {admin && (
          <select
            className={cn(campo, "w-auto max-w-full h-11 lg:h-10")}
            aria-label="Filtra azienda"
            value={azienda}
            onChange={(e) => scegli(e.target.value)}
          >
            <option value="">Tutte le aziende</option>
            {dati.aziende.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nome}
              </option>
            ))}
          </select>
        )}
        <select
          className={cn(campo, "w-auto h-11 lg:h-10")}
          value={stato}
          aria-label="Filtra stato"
          onChange={(e) => filtra(e.target.value)}
        >
          <option value="">Tutti gli stati</option>
          {stati.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
        {admin && (
          <Button className="max-lg:!min-h-11" variant="outline" onClick={() => vista(!kanban)}>
            {kanban ? (
              <>
                <List />
                Elenco
              </>
            ) : (
              <>
                <Columns3 />
                Kanban
              </>
            )}
          </Button>
        )}
      </div>
      {errore && <p role="alert">{errore}</p>}
      {!elenco.length ? (
        <Card className="p-8 text-center text-sm text-muted-foreground">
          Nessuna richiesta trovata.
        </Card>
      ) : kanban ? (
        <div className="flex gap-3 overflow-x-auto pb-5">
          {stati
            .filter(
              (v) =>
                !["Accettata", "Consegnata", "Rifiutata"].includes(v) ||
                elenco.some((r) => r.stato === v),
            )
            .map((v) => {
              const col = elenco.filter((r) => r.stato === v);
              return (
                <section
                  key={v}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const r = elenco.find(
                      (x) => x.id === e.dataTransfer.getData("text/plain"),
                    );
                    if (r) void sposta(r, v);
                  }}
                  className="min-h-64 w-72 shrink-0 space-y-3 rounded-xl bg-muted/60 p-3"
                >
                  <h3 className="text-sm font-semibold">
                    {v} · {col.length}
                  </h3>
                  {col.map(card)}
                </section>
              );
            })}
        </div>
      ) : (
        elenco.map(card)
      )}
    </div>
  );
}
function Pratica({
  r,
  dati,
  admin,
  chiudi,
  offerta,
  salva,
  scarica,
}: Props & { r: Richiesta; chiudi: () => void; offerta: boolean }) {
  const [modo, imposta] = useState(offerta ? "Preventivo" : "Messaggio");
  const [errore, avvisa] = useState("");
  const [busy, attendi] = useState(false);
  const [op, rinnova] = useState(nuovoId);
  const [stato, cambia] = useState(r.stato);
  const base = { id: r.id, versione: r.versione };
  const visura =
    !admin &&
    servizioTest &&
    r &&
    provaDisponibile(r.servizio, r.voce) &&
    ["sandbox", "facsimile"].includes(r.risposte?.Ambiente || "");
  const g = r.gestione;
  const consegna =
    r.stato === "Consegnata"
      ? [...r.eventi]
          .reverse()
          .find((e) => e.tipo === "consegna" && e.documento)
      : undefined;
  return (
    <div className="space-y-3 text-sm">
      <Button size="sm" variant="outline" onClick={chiudi}>
        <ArrowLeft />
        Richieste
      </Button>
      <Card className="space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">
            #{codice(r)} · {r.titolo}
          </h2>
          <strong>{r.stato}</strong>
        </div>
        <p>
          {[r.nome, r.voce, r.cantiere, r.partner, data(r.data)]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {visura && <StatoVisura key={r.id} r={r} />}
        {!admin && consegna && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-900 dark:bg-emerald-950">
            <div className="min-w-0">
              <h3 className="font-semibold">Documento pronto</h3>
              <p className="break-all">
                {consegna.file} · {consegna.mittente}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {/\.pdf$/i.test(consegna.file || "") && (
                <Button
                  variant="outline"
                  onClick={() => void scarica(consegna.documento!, true)}
                >
                  <Eye />
                  Anteprima PDF
                </Button>
              )}
              <Button
                variant="outline"
                onClick={() => void scarica(consegna.documento!)}
              >
                <Download />
                Scarica documento
              </Button>
            </div>
          </div>
        )}
        {!admin && !visura && r.stato === "Ricevuta" && (
          <p role="status" className="rounded-lg bg-muted p-3">
            {r.risposte?.Tipo === "Richiesta di contatto"
              ? "Richiesta di contatto ricevuta. Non hai acquistato servizi né conferito incarichi."
              : "Richiesta ricevuta. Qui troverai i messaggi e i documenti della pratica."}
          </p>
        )}
        {admin && r.referente && (
          <p className="break-words">Referente · {r.referente}</p>
        )}
        {r.risposte?.Tipo !== "Richiesta di contatto" && (
          <p>
            Prezzo alla richiesta · {r.prezzo}
            {r.iva != null ? " + IVA " + r.iva + "%" : ""}
          </p>
        )}
        {r.preventivo != null && (
          <strong>Preventivo · {euro(r.preventivo)}</strong>
        )}
        <dl className="grid gap-2 sm:grid-cols-2">
          {Object.entries(r.risposte || {})
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div key={k}>
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="break-words">
                  {k === "Ambiente" && v === "sandbox" ? "Prova" : v}
                </dd>
              </div>
            ))}
        </dl>
        {!admin && r.stato === "Preventivo inviato" && (
          <div className="flex flex-wrap gap-2">
            {["Accettata", "Rifiutata"].map((v) => (
              <Button
                variant={v === "Accettata" ? "brand" : "outline"}
                key={v}
                onClick={() =>
                  void salva({ tipo: "stato", dati: { ...base, stato: v } })
                }
              >
                {v === "Accettata"
                  ? "Accetta preventivo"
                  : "Rifiuta preventivo"}
              </Button>
            ))}
          </div>
        )}
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          {admin && (
            <Card className="p-4">
              <h3 className="mb-3 font-semibold">Gestione interna</h3>
              <form
                key={r.versione}
                className="grid gap-3 sm:grid-cols-2 [&_label]:grid [&_label]:gap-1"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  const gestione = {
                    ...g,
                    partnerId: f.get("partnerId"),
                    condivisa: f.has("condivisa"),
                    responsabile: f.get("responsabile"),
                    scadenza: f.get("scadenza"),
                    pagamento: f.get("pagamento"),
                    costo: f.get("costo")
                      ? Math.round(Number(f.get("costo")) * 100)
                      : null,
                  };
                  await salva({
                    tipo: "gestione",
                    dati: { ...base, gestione },
                  });
                }}
              >
                <Assegnazione dati={dati} r={r} />
                <label>
                  Responsabile
                  <Input name="responsabile" defaultValue={g.responsabile} />
                </label>
                <label>
                  Scadenza
                  <Input
                    name="scadenza"
                    type="date"
                    defaultValue={g.scadenza}
                  />
                </label>
                <label>
                  Costo €
                  <Input
                    type="number"
                    step=".01"
                    min="0"
                    name="costo"
                    defaultValue={g.costo == null ? "" : g.costo / 100}
                  />
                </label>
                <label>
                  Pagamento · simulazione
                  <select
                    className={campo}
                    name="pagamento"
                    defaultValue={g.pagamento}
                  >
                    {[
                      "Non previsto",
                      "Da incassare",
                      "Pagato",
                      "Rimborsato",
                    ].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
                <Button variant="outline" className="self-end" type="submit">
                  Salva gestione
                </Button>
              </form>
            </Card>
          )}
          <Card className="space-y-3 p-4">
            <div className="flex flex-wrap gap-2">
              {(admin
                ? [
                    "Messaggio",
                    "Nota interna",
                    "Preventivo",
                    "Stato",
                    "Consegna",
                  ]
                : ["Messaggio"]
              ).map((v) => (
                <Button
                  key={v}
                  size="sm"
                  variant={modo === v ? "scelta" : "outline"}
                  onClick={() => {
                    imposta(v);
                    avvisa("");
                  }}
                >
                  {v}
                </Button>
              ))}
            </div>
            <form
              key={modo}
              className="space-y-3"
              onSubmit={async (e) => {
                e.preventDefault();
                if (busy) return;
                const form = e.currentTarget,
                  fd = new FormData(form),
                  doc = fd.get("file") as File;
                attendi(true);
                avvisa("");
                try {
                  const file = doc?.size ? await fileLocale(doc) : undefined;
                  const tipo =
                    modo === "Consegna"
                      ? "consegna"
                      : modo === "Preventivo" || modo === "Stato"
                        ? "stato"
                        : "messaggio";
                  const ok = await salva({
                    tipo,
                    op,
                    dati: {
                      ...base,
                      testo: fd.get("testo"),
                      file,
                      interno: modo === "Nota interna",
                      stato:
                        modo === "Preventivo" ? "Preventivo inviato" : stato,
                      preventivo: Math.round(Number(fd.get("prezzo")) * 100),
                    },
                  });
                  if (ok) {
                    form.reset();
                    rinnova(nuovoId());
                    imposta("Messaggio");
                  } else avvisa("Controlla la pratica e riprova.");
                } catch {
                  avvisa("Allega un PDF, PNG o JPEG fino a 2 MB.");
                } finally {
                  attendi(false);
                }
              }}
            >
              {modo === "Stato" && (
                <select
                  aria-label="Nuovo stato"
                  className={campo}
                  value={stato}
                  onChange={(e) => cambia(e.target.value)}
                >
                  {consentiti(dati, r)
                    .filter(
                      (v) => v !== "Preventivo inviato" && v !== "Consegnata",
                    )
                    .map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                </select>
              )}
              {modo === "Preventivo" && (
                <label>
                  Importo preventivo €
                  <Input
                    name="prezzo"
                    required
                    min="0"
                    step=".01"
                    type="number"
                  />
                </label>
              )}
              <textarea
                name="testo"
                className={testo}
                rows={3}
                maxLength={4000}
                placeholder={
                  modo === "Nota interna"
                    ? "Visibile solo al Super Admin"
                    : "Testo per la pratica"
                }
              />
              {modo !== "Stato" && (
                <label className="grid gap-2">
                  <span className="flex items-center gap-2">
                    <Paperclip size={15} />
                    PDF, PNG o JPEG · massimo 2 MB
                  </span>
                  <input
                    type="file"
                    name="file"
                    required={modo === "Consegna"}
                    accept=".pdf,.jpg,.jpeg,.png"
                  />
                </label>
              )}
              {errore && (
                <p role="alert" className="text-destructive">
                  {errore}
                </p>
              )}
              <Button variant="brand" disabled={busy} type="submit">
                {modo === "Nota interna"
                  ? "Salva nota"
                  : modo === "Consegna"
                    ? "Consegna documento"
                    : modo === "Preventivo"
                      ? "Invia preventivo"
                      : modo === "Stato"
                        ? "Aggiorna stato"
                        : "Invia messaggio"}
              </Button>
            </form>
          </Card>
        </div>
        <Card className="space-y-3 p-4">
          <h3 className="font-semibold">Cronologia e documenti</h3>
          {[...r.eventi].reverse().map((e) => (
            <div
              className={
                "rounded-lg border p-3 " +
                (e.interno ? "bg-orange-50 dark:bg-orange-950" : "")
              }
              key={e.id}
            >
              <p className="text-xs text-muted-foreground">
                {e.mittente} · {data(e.data)}
                {e.interno ? " · Riservato" : ""}
              </p>
              <p className="mt-1 whitespace-pre-line break-words">{e.testo}</p>
              {e.documento && (
                <Button
                  className="mt-2 max-w-full"
                  size="sm"
                  variant="outline"
                  onClick={() => void scarica(e.documento!)}
                >
                  <Download />
                  <span className="truncate">{e.file}</span>
                </Button>
              )}
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}

function Assegnazione({ dati, r }: { dati: Dati; r: Richiesta }) {
  const [id, scegli] = useState(
    r.gestione.partnerId ??
      dati.partner.find((p) => p.nome === r.partner)?.id ??
      "",
  );
  const [attiva, condividi] = useState(!!r.gestione.condivisa);
  const partner = dati.partner.find((p) => p.id === id);
  return (
    <div className="space-y-2 sm:col-span-2">
      <label>
        Partner assegnato
        <select
          className={campo}
          name="partnerId"
          value={id}
          onChange={(e) => {
            scegli(e.target.value);
            condividi(false);
          }}
        >
          <option value="">Interno</option>
          {dati.partner.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nome}
              {p.portale ? " · Portale attivo" : ""}
            </option>
          ))}
        </select>
      </label>
      {partner?.portale ? (
        <label className="!flex items-center rounded-md bg-muted p-3">
          <input
            type="checkbox"
            name="condivisa"
            checked={attiva}
            onChange={(e) => condividi(e.target.checked)}
          />
          Condividi la pratica nel portale partner
        </label>
      ) : (
        partner && <p>Questo partner non ha accesso al portale.</p>
      )}
      <p className="text-xs text-muted-foreground">
        {r.gestione.condivisa
          ? "Pratica condivisa. Per revocare l’accesso togli la spunta e salva."
          : "Salvando con la spunta, il partner vedrà i dati della pratica, i messaggi condivisi e i relativi allegati."}
      </p>
    </div>
  );
}
