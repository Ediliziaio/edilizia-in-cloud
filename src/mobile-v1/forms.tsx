import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  Plus,
  Trash2,
  Camera,
  FileText,
  Check,
  ArrowLeft,
  Download,
  Loader2,
} from "lucide-react";
import type {
  Actor,
  Client,
  Command,
  Cost,
  Invoice,
  Opportunity,
  Photo,
  Quote,
  Report,
  Repository,
  Stage,
  Workspace,
} from "./model";
import { gross, money, num, quoteTotals, today, uid } from "./model";
import { readDraft, writeDraft, draftKey } from "./demoRepository";
import { Button, Field, Notice, Spinner } from "./ui";
import { quoteDocument, download } from "./documents";

export interface FormProps {
  kind: string;
  id: string;
  siteId: string;
  stageId: string;
  data: Workspace;
  actor: Actor;
  repo: Repository;
  onSaved: (d: Workspace) => void;
  onClose: () => void;
}
type Values = Record<string, unknown>;
const message = (e: unknown) =>
  e instanceof Error
    ? e.message
    : "Operazione non riuscita. La bozza è conservata.";
async function photo(file: File): Promise<Photo> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type))
    throw new Error("Scegli una foto JPG, PNG o WebP.");
  if (file.size > 15 * 1024 * 1024)
    throw new Error("La foto supera 15 MB. Scegli un file più piccolo.");
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 1440 / Math.max(bitmap.width, bitmap.height));
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Impossibile preparare la foto.");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return { name: file.name, url: canvas.toDataURL("image/jpeg", 0.76) };
}
function initial(p: FormProps): Values {
  const { kind, id, data, siteId, stageId, actor } = p;
  const site = siteId || data.sites[0]?.id || "";
  switch (kind) {
    case "stage":
      return (
        (data.stages.find((s) => s.id === id) as unknown as Values) || {
          id: uid(),
          siteId: site,
          parentId: stageId || null,
          name: "",
          start: "",
          end: "",
          responsible: actor.name,
          planned: null,
          done: 0,
          unit: "m²",
          weight: 1,
          price: 0,
          percent: 0,
          origin: "Manuale",
          blocked: "",
          version: 0,
        }
      );
    case "progress": {
      const s = data.stages.find((s) => s.id === stageId);
      return {
        id: s?.id ?? "",
        value: "",
        mode: "total",
        reason: "",
        version: s?.version ?? 0,
      };
    }
    case "report":
      return {
        id: uid(),
        siteId: site,
        stageId,
        date: today(),
        operator: actor.name,
        people: 1,
        hours: 8,
        description: "",
        quantity: null,
        photos: [],
        issue: "",
        version: 0,
      };
    case "cost":
      return (
        (data.costs.find((c) => c.id === id) as unknown as Values) || {
          id: uid(),
          siteId: site,
          stageId,
          supplier: "",
          category: "Materiali",
          date: today(),
          paymentDate: "",
          net: "",
          vat: 22,
          note: "",
          version: 0,
        }
      );
    case "invoice":
      return (
        (data.invoices.find((i) => i.id === id) as unknown as Values) || {}
      );
    case "opportunity":
      return (
        (data.opportunities.find((o) => o.id === id) as unknown as Values) || {
          id: uid(),
          clientId: data.clients[0]?.id ?? "",
          title: "",
          value: "",
          status: "Nuova",
          responsible: actor.name,
          nextDate: today(),
          next: "",
          notes: "",
          version: 0,
        }
      );
    case "quote": {
      const opportunity = data.opportunities.find((o) => o.id === stageId);
      return (
        (data.quotes.find((q) => q.id === id) as unknown as Values) || {
          id: uid(),
          number: `P-M${data.quotes.length + 1}/26`,
          clientId: opportunity?.clientId ?? data.clients[0]?.id ?? "",
          opportunityId: opportunity?.id ?? "",
          title: opportunity?.title ?? "",
          lines: [],
          discount: 0,
          vat: 10,
          notes: "Validità 30 giorni. Tempi di esecuzione da concordare.",
          status: "Bozza",
          version: 0,
        }
      );
    }
    case "client":
      return { id: uid(), name: "", phone: "", email: "" };
    default:
      return { siteId: site, stageId, text: "" };
  }
}
export default function Editor(p: FormProps) {
  const key = draftKey(p.actor, p.kind, p.id || `${p.siteId}:${p.stageId}`);
  const [v, setV] = useState<Values>(() => initial(p));
  const [ready, setReady] = useState(false),
    [step, setStep] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false),
    [draftStatus, setDraftStatus] = useState(""),
    [photoBusy, setPhotoBusy] = useState(false);
  const [newClient, setNewClient] = useState(false),
    [clientName, setClientName] = useState(""),
    [clientPhone, setClientPhone] = useState("");
  const clientOperation = useRef(uid()),
    clientId = useRef(uid());
  const op = useRef<string>(uid()),
    submitting = useRef(false),
    draftChain = useRef(Promise.resolve());
  useEffect(() => {
    let active = true;
    readDraft(key)
      .then((d) => {
        if (active) {
          if (d && Object.keys(d).length) {
            if (typeof d._operationId === "string") op.current = d._operationId;
            const { _operationId: _id, ...fields } = d;
            setV(fields);
            setDraftStatus("Bozza recuperata");
          }
          setReady(true);
        }
      })
      .catch(() => {
        if (active) {
          setReady(true);
          setDraftStatus("Impossibile leggere le bozze");
        }
      });
    return () => {
      active = false;
    };
  }, [key]);
  function change(patch: Values) {
    const next = { ...v, ...patch };
    setV(next);
    setError("");
    setSaved(false);
    setDraftStatus("Salvataggio bozza…");
    draftChain.current = draftChain.current
      .then(() => writeDraft(key, { ...next, _operationId: op.current }))
      .then(() => setDraftStatus("Bozza salvata sul dispositivo"))
      .catch(() =>
        setDraftStatus("Bozza non salvata: mantieni aperto il modulo"),
      );
  }
  const text = (name: string) => String(v[name] ?? "");
  const n = (name: string) => Number(v[name] ?? 0);
  const input = (
    name: string,
    type = "text",
    props: React.InputHTMLAttributes<HTMLInputElement> = {},
  ) => (
    <input
      {...props}
      type={type}
      value={text(name)}
      onChange={(e) => change({ [name]: e.target.value })}
    />
  );
  const select = (
    name: string,
    options: { id: string; name: string }[],
    empty?: string,
  ) => (
    <select
      value={text(name)}
      onChange={(e) =>
        change({
          [name]: e.target.value,
          ...(name === "siteId" ? { stageId: "" } : {}),
        })
      }
    >
      {empty && <option value="">{empty}</option>}
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </select>
  );
  const area = (name: string, placeholder = "") => (
    <textarea
      value={text(name)}
      rows={3}
      placeholder={placeholder}
      onChange={(e) => change({ [name]: e.target.value })}
    />
  );
  const sites = (
    <Field label="Cantiere">{select("siteId", p.data.sites)}</Field>
  );
  const stages = (
    <Field label="Lavorazione">
      {select(
        "stageId",
        p.data.stages.filter((s) => s.siteId === text("siteId")),
        "Attività generale",
      )}
    </Field>
  );
  const clients = (
    <>
      <Field label="Cliente">
        {select("clientId", p.data.clients, "Seleziona il cliente")}
      </Field>
      {p.actor.access.clients && !newClient && (
        <button
          type="button"
          className="mv-link"
          onClick={() => setNewClient(true)}
        >
          <Plus size={15} />
          Nuovo cliente
        </button>
      )}
      {newClient && (
        <div className="mv-summary">
          <Field label="Nome del nuovo cliente">
            <input
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
            />
          </Field>
          <Field label="Telefono del nuovo cliente">
            <input
              type="tel"
              value={clientPhone}
              onChange={(e) => setClientPhone(e.target.value)}
            />
          </Field>
          <Button
            secondary
            disabled={busy || !clientName.trim()}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                const data = await p.repo.execute(
                  {
                    operationId: clientOperation.current,
                    expectedRevision: p.data.revision,
                    type: "client",
                    value: {
                      id: clientId.current,
                      name: clientName.trim(),
                      phone: clientPhone,
                      email: "",
                    },
                  },
                  p.actor,
                );
                p.onSaved(data);
                change({ clientId: clientId.current });
                setNewClient(false);
                clientOperation.current = uid();
                clientId.current = uid();
              } catch (e) {
                setError(message(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            Crea e seleziona cliente
          </Button>
          <button
            type="button"
            className="mv-link"
            onClick={() => setNewClient(false)}
          >
            Annulla
          </button>
        </div>
      )}
    </>
  );
  const selected = p.data.stages.find((s) => s.id === text("stageId"));
  const steps =
    p.kind === "quote"
      ? ["Cliente", "Lavori", "Totali"]
      : p.kind === "report"
        ? ["Attività", "Riepilogo"]
        : [];
  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const base = {
        operationId: op.current,
        expectedRevision: p.data.revision,
      };
      let command: Command;
      switch (p.kind) {
        case "stage":
          command = {
            ...base,
            type: "stage",
            value: {
              ...v,
              planned: text("planned") === "" ? null : n("planned"),
              done: n("done"),
              price: n("price"),
              weight: n("weight"),
            } as unknown as Stage,
          };
          break;
        case "progress":
          if (text("value") === "")
            throw new Error("Inserisci la quantità o la percentuale.");
          command = {
            ...base,
            type: "progress",
            id: text("id"),
            value: n("value"),
            mode: text("mode") as "total" | "increment",
            reason: text("reason"),
            version: n("version"),
          };
          break;
        case "report":
          command = {
            ...base,
            type: "report",
            value: {
              ...v,
              hours: n("hours"),
              people: n("people"),
              quantity: text("quantity") === "" ? null : n("quantity"),
            } as unknown as Report,
          };
          break;
        case "cost":
          command = {
            ...base,
            type: "cost",
            value: { ...v, net: n("net"), vat: n("vat") } as unknown as Cost,
          };
          break;
        case "invoice":
          command = {
            ...base,
            type: "invoice",
            value: v as unknown as Invoice,
          };
          break;
        case "opportunity":
          command = {
            ...base,
            type: "opportunity",
            value: { ...v, value: n("value") } as unknown as Opportunity,
          };
          break;
        case "quote":
          command = {
            ...base,
            type: "quote",
            value: {
              ...v,
              discount: n("discount"),
              vat: n("vat"),
              status: "Bozza",
            } as unknown as Quote,
          };
          break;
        case "client":
          command = { ...base, type: "client", value: v as unknown as Client };
          break;
        default:
          command = {
            ...base,
            type: "issue",
            siteId: text("siteId"),
            stageId: text("stageId"),
            text: text("text"),
          };
      }
      const result = await p.repo.execute(command, p.actor);
      p.onSaved(result);
      await draftChain.current;
      await writeDraft(key, {});
      setSaved(true);
      setDraftStatus("Salvato nella preview");
      if (p.kind === "quote") {
        const q = result.quotes.find((q) => q.id === v.id);
        if (q) setV(q as unknown as Values);
        op.current = uid();
      }
    } catch (e) {
      setError(message(e));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  if (!ready) return <Spinner />;
  if (saved)
    return (
      <div className="mv-form">
        <div className="mv-success">
          <span>
            <Check size={28} />
          </span>
          <h3>
            {p.kind === "quote"
              ? "Bozza preventivo salvata"
              : "Registrazione completata"}
          </h3>
          <p>
            {p.kind === "report"
              ? "Il rapportino è disponibile nel diario e nella lavorazione."
              : "I dati sono conservati nella preview sul dispositivo."}
          </p>
        </div>
        {p.kind === "quote" && (
          <>
            <Button
              onClick={async () => {
                setBusy(true);
                try {
                  await download(
                    await quoteDocument(v as unknown as Quote, p.data),
                    `${text("number").replaceAll("/", "-")}.pdf`,
                  );
                } catch (e) {
                  setError(message(e));
                } finally {
                  setBusy(false);
                }
              }}
              disabled={busy}
            >
              {busy ? <Loader2 className="mv-spin" /> : <Download />}Genera PDF
              dimostrativo
            </Button>
            <Button secondary onClick={() => setSaved(false)}>
              Continua a modificare
            </Button>
          </>
        )}
        <Button secondary={p.kind === "quote"} onClick={p.onClose}>
          Torna alla scheda
        </Button>
        {error && <Notice error>{error}</Notice>}
      </div>
    );
  const summary = (
    <div className="mv-summary">
      <span>
        Cantiere<b>{p.data.sites.find((s) => s.id === text("siteId"))?.name}</b>
      </span>
      <span>
        Lavorazione<b>{selected?.name || "Attività generale"}</b>
      </span>
      <span>
        Giornata<b>{text("date")}</b>
      </span>
      <span>
        Ore uomo<b>{num(n("hours") * n("people"))} h</b>
      </span>
      <p>{text("description")}</p>
      {text("quantity") !== "" && (
        <Notice>
          La demo aggiungerà {text("quantity")} {selected?.unit || "%"} una sola
          volta. Nel gestionale l’avanzamento segue l’approvazione.
        </Notice>
      )}
    </div>
  );
  let fields: ReactNode = null;
  if (p.kind === "stage")
    fields = (
      <>
        {!p.id && sites}
        <Field label={v.parentId ? "Nome della sottofase" : "Nome della fase"}>
          {input("name", "text", {
            required: true,
            placeholder: "Es. Posa rivestimenti",
          })}
        </Field>
        <div className="mv-field-grid">
          <Field label="Inizio previsto">{input("start", "date")}</Field>
          <Field label="Fine prevista">{input("end", "date")}</Field>
        </div>
        <Field label="Responsabile">{input("responsible")}</Field>
        <details className="mv-details">
          <summary>Quantità, origine e dettagli</summary>
          <Field
            label="Quantità prevista"
            hint="Lascia vuoto per misurare in percentuale."
          >
            {input("planned", "number", { step: "0.001", min: 0.001 })}
          </Field>
          <div className="mv-field-grid">
            <Field label="Unità di misura">
              {select(
                "unit",
                ["m²", "m", "m³", "pz", "h", "corpo", "%"].map((id) => ({
                  id,
                  name: id,
                })),
              )}
            </Field>
            <Field label="Prezzo unitario · €">
              {input("price", "number", { min: 0, step: 0.01 })}
            </Field>
          </div>
          <Field
            label="Peso nel calcolo"
            hint="Peso relativo: le unità di misura diverse non si sommano."
          >
            {input("weight", "number", { min: 1, step: 1, required: true })}
          </Field>
          <Field label="Origine">
            {select(
              "origin",
              ["Manuale", "Computo", "Preventivo", "Extra"].map((id) => ({
                id,
                name: id,
              })),
            )}
          </Field>
          <Field
            label="Motivo del blocco"
            hint="Svuota il campo quando il problema è risolto."
          >
            {area("blocked")}
          </Field>
        </details>
      </>
    );
  if (p.kind === "progress") {
    const s = p.data.stages.find((s) => s.id === text("id")),
      max = s?.planned ?? 100,
      before = s?.planned == null ? s?.percent : s?.done,
      after =
        text("mode") === "increment" ? (before ?? 0) + n("value") : n("value");
    fields = (
      <>
        <div className="mv-summary">
          <h3>{s?.name}</h3>
          <p>
            Già eseguito:{" "}
            <b>
              {num(before ?? 0)} / {num(max)} {s?.unit || "%"}
            </b>
          </p>
        </div>
        <Field label="Come vuoi registrare?">
          {select("mode", [
            { id: "total", name: "Totale cumulativo eseguito" },
            { id: "increment", name: "Quantità aggiuntiva di oggi" },
          ])}
        </Field>
        <Field
          label={
            text("mode") === "total"
              ? "Nuovo totale eseguito"
              : "Da aggiungere al totale"
          }
          hint={`${text("mode") === "total" ? "Sostituisce il totale precedente." : "Si aggiunge una sola volta."} Unità: ${s?.unit || "%"}.`}
        >
          {input("value", "number", {
            min: 0,
            max,
            step: 0.001,
            required: true,
          })}
        </Field>
        {text("value") !== "" && (
          <Notice>
            Il totale diventa{" "}
            <b>
              {num(after)} {s?.unit || "%"}
            </b>{" "}
            su {num(max)}.
          </Notice>
        )}
        <Field
          label="Motivo / nota"
          hint="Obbligatorio se correggi il totale al ribasso."
        >
          {area("reason", "Es. Misurazione verificata al primo piano")}
        </Field>
      </>
    );
  }
  if (p.kind === "report")
    fields =
      step === 0 ? (
        <>
          {sites}
          {stages}
          <Field label="Attività svolta">
            {area("description", "Cosa avete fatto oggi?")}
          </Field>
          <div className="mv-field-grid">
            <Field label="Data">
              {input("date", "date", { required: true, max: today() })}
            </Field>
            <Field label="Durata · ore">
              {input("hours", "number", {
                min: 0,
                max: 24,
                step: 0.25,
                required: true,
              })}
            </Field>
          </div>
          <div className="mv-field-grid">
            <Field label="Numero di persone">
              {input("people", "number", {
                min: 1,
                max: 100,
                step: 1,
                required: true,
              })}
            </Field>
            <Field label="Operatore / squadra">
              {input("operator", "text", { required: true })}
            </Field>
          </div>
          <p className="mv-calculated">
            {num(n("hours"))} ore × {num(n("people"))} persone ={" "}
            <b>{num(n("hours") * n("people"))} ore uomo</b>
          </p>
          <Field label="Foto · fino a 4">
            <input
              aria-label="Allega foto"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture="environment"
              multiple
              disabled={photoBusy}
              onChange={async (e) => {
                setPhotoBusy(true);
                setError("");
                try {
                  const files = Array.from(e.target.files ?? []),
                    old = (v.photos as Photo[]) ?? [];
                  if (files.length + old.length > 4)
                    throw new Error("Puoi allegare fino a 4 foto.");
                  const photos = await Promise.all(files.map(photo));
                  change({ photos: [...old, ...photos] });
                } catch (e) {
                  setError(message(e));
                } finally {
                  setPhotoBusy(false);
                }
              }}
            />
          </Field>
          {photoBusy && <p role="status">Preparazione foto…</p>}
          <div className="mv-photos">
            {(v.photos as Photo[]).map((f, i) => (
              <div key={i}>
                <img src={f.url} alt={f.name} />
                <button
                  type="button"
                  aria-label={`Rimuovi ${f.name}`}
                  onClick={() =>
                    change({
                      photos: (v.photos as Photo[]).filter((_, j) => i !== j),
                    })
                  }
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
          </div>
          <details className="mv-details">
            <summary>Quantità e segnalazioni</summary>
            {selected &&
              !p.data.stages.some((s) => s.parentId === selected.id) && (
                <Field
                  label={`Quantità aggiuntiva · ${selected.unit || "%"}`}
                  hint="Solo il lavoro di questo rapportino. Lascia vuoto se già registrato altrove."
                >
                  {input("quantity", "number", { min: 0, step: 0.001 })}
                </Field>
              )}
            <Field label="Problemi riscontrati">{area("issue")}</Field>
          </details>
        </>
      ) : (
        <>
          {summary}
          {(v.photos as Photo[]).length > 0 && (
            <p>
              <Camera size={16} /> {(v.photos as Photo[]).length} foto allegate
            </p>
          )}
        </>
      );
  if (p.kind === "cost")
    fields = (
      <>
        {sites}
        {stages}
        <Field label="Fornitore">
          {input("supplier", "text", {
            required: true,
            placeholder: "Es. Edilmateriali Milano",
          })}
        </Field>
        <div className="mv-field-grid">
          <Field label="Imponibile · €">
            {input("net", "number", { min: 0.01, step: 0.01, required: true })}
          </Field>
          <Field label="IVA · %">
            {select(
              "vat",
              [0, 4, 5, 10, 22].map((x) => ({ id: String(x), name: x + "%" })),
            )}
          </Field>
        </div>
        <div className="mv-total">
          <span>Totale IVA inclusa</span>
          <strong>{money(gross(n("net"), n("vat")))}</strong>
        </div>
        <div className="mv-field-grid">
          <Field label="Data del costo">
            {input("date", "date", { required: true })}
          </Field>
          <Field label="Categoria">
            {select(
              "category",
              ["Materiali", "Manodopera", "Noleggi", "Trasporti", "Altro"].map(
                (id) => ({ id, name: id }),
              ),
            )}
          </Field>
        </div>
        <details className="mv-details">
          <summary>Pagamento, allegato e note</summary>
          <Field
            label="Data del pagamento"
            hint="Lascia vuoto se non ancora pagato."
          >
            {input("paymentDate", "date")}
          </Field>
          <Field label="Foto ricevuta">
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f)
                  try {
                    change({ attachment: await photo(f) });
                  } catch (e) {
                    setError(message(e));
                  }
              }}
            />
          </Field>
          {!!v.attachment && (
            <p>
              <FileText size={16} /> {(v.attachment as Photo).name}
            </p>
          )}
          <Field label="Note">{area("note")}</Field>
        </details>
      </>
    );
  if (p.kind === "invoice") {
    const i = v as unknown as Invoice;
    fields = (
      <>
        <Notice>
          Fattura {i.number} · {money(i.net)} netto. Le ripartizioni devono
          coprire tutto l’imponibile.
        </Notice>
        {(i.allocations ?? []).map((a, index) => (
          <div className="mv-allocation" key={index}>
            <Field label={`Cantiere ${index + 1}`}>
              <select
                value={a.siteId}
                onChange={(e) =>
                  change({
                    allocations: i.allocations.map((x, j) =>
                      j === index ? { ...x, siteId: e.target.value } : x,
                    ),
                  })
                }
              >
                {p.data.sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Netto · €">
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={a.net}
                onChange={(e) =>
                  change({
                    allocations: i.allocations.map((x, j) =>
                      j === index ? { ...x, net: Number(e.target.value) } : x,
                    ),
                  })
                }
              />
            </Field>
            {i.allocations.length > 1 && (
              <button
                type="button"
                aria-label="Rimuovi ripartizione"
                onClick={() =>
                  change({
                    allocations: i.allocations.filter((_, j) => j !== index),
                  })
                }
              >
                <Trash2 size={18} />
              </button>
            )}
          </div>
        ))}
        <Button
          secondary
          onClick={() =>
            change({
              allocations: [
                ...i.allocations,
                {
                  siteId:
                    p.data.sites.find(
                      (s) => !i.allocations.some((a) => a.siteId === s.id),
                    )?.id ?? "",
                  net: 0,
                },
              ],
            })
          }
        >
          <Plus />
          Aggiungi ripartizione
        </Button>
        <p className="mv-calculated">
          Associato {money(i.allocations.reduce((n, a) => n + a.net, 0))} di{" "}
          {money(i.net)}
        </p>
        {i.direction === "out" && (
          <Field
            label="Costo già registrato"
            hint="Collegandolo, la fattura sostituisce il costo nel totale della commessa."
          >
            {select(
              "costId",
              p.data.costs.map((c) => ({
                id: c.id,
                name: `${c.supplier} · ${money(c.net)} netto`,
              })),
              "Nessun costo da collegare",
            )}
          </Field>
        )}
      </>
    );
  }
  if (p.kind === "opportunity")
    fields = (
      <>
        {clients}
        <Field label="Oggetto">
          {input("title", "text", { required: true })}
        </Field>
        <div className="mv-field-grid">
          <Field label="Valore stimato · €">
            {input("value", "number", { min: 0, step: 0.01, required: true })}
          </Field>
          <Field label="Fase">
            {select(
              "status",
              ["Nuova", "Sopralluogo", "Offerta", "Vinta", "Persa"].map(
                (id) => ({ id, name: id }),
              ),
            )}
          </Field>
        </div>
        <Field label="Prossima azione">
          {input("next", "text", {
            required: true,
            placeholder: "Es. Richiamare per fissare il sopralluogo",
          })}
        </Field>
        <div className="mv-field-grid">
          <Field label="Quando">{input("nextDate", "date")}</Field>
          <Field label="Referente">{input("responsible")}</Field>
        </div>
        <Field label="Note">{area("notes")}</Field>
      </>
    );
  if (p.kind === "client")
    fields = (
      <>
        <Field label="Nome / ragione sociale">
          {input("name", "text", { required: true })}
        </Field>
        <Field label="Telefono">{input("phone", "tel")}</Field>
        <Field label="Email">{input("email", "email")}</Field>
      </>
    );
  if (p.kind === "quote") {
    const q = v as unknown as Quote,
      totals = quoteTotals({ ...q, discount: n("discount"), vat: n("vat") });
    const lines = q.lines ?? [];
    const editLine = (id: string, patch: Partial<Quote["lines"][number]>) =>
      change({
        lines: lines.map((l) => (l.id === id ? { ...l, ...patch } : l)),
      });
    fields =
      step === 0 ? (
        <>
          {clients}
          <Field label="Oggetto del preventivo">
            {input("title", "text", {
              required: true,
              placeholder: "Es. Ristrutturazione appartamento",
            })}
          </Field>
          <Notice>
            Scegli il cliente oppure crealo qui. L’offerta resterà una bozza
            modificabile.
          </Notice>
        </>
      ) : step === 1 ? (
        <>
          <Field label="Aggiungi dal listino dimostrativo">
            <select
              value=""
              onChange={(e) => {
                const catalog: Record<
                  string,
                  { description: string; price: number; unit: string }
                > = {
                  gres: {
                    description: "Posa pavimento in gres",
                    price: 62,
                    unit: "m²",
                  },
                  pittura: {
                    description: "Tinteggiatura interna",
                    price: 18,
                    unit: "m²",
                  },
                  impianto: {
                    description: "Punto elettrico completo",
                    price: 85,
                    unit: "pz",
                  },
                };
                const l = catalog[e.target.value];
                if (l)
                  change({
                    lines: [...lines, { id: uid(), quantity: 1, ...l }],
                  });
              }}
            >
              <option value="">Seleziona una voce…</option>
              <option value="gres">Posa gres · 62 €/m²</option>
              <option value="pittura">Tinteggiatura · 18 €/m²</option>
              <option value="impianto">Punto elettrico · 85 €/pz</option>
            </select>
          </Field>
          {lines.map((l, index) => (
            <div className="mv-quote-line" key={l.id}>
              <div className="mv-inline">
                <b>Voce {index + 1}</b>
                <button
                  type="button"
                  aria-label={`Elimina voce ${index + 1}`}
                  onClick={() =>
                    change({ lines: lines.filter((x) => x.id !== l.id) })
                  }
                >
                  <Trash2 size={18} />
                </button>
              </div>
              <Field label="Descrizione">
                <input
                  value={l.description}
                  required
                  onChange={(e) =>
                    editLine(l.id, { description: e.target.value })
                  }
                />
              </Field>
              <div className="mv-field-grid three">
                <Field label="Quantità">
                  <input
                    type="number"
                    value={l.quantity}
                    min="0.001"
                    step="0.001"
                    required
                    onChange={(e) =>
                      editLine(l.id, { quantity: Number(e.target.value) })
                    }
                  />
                </Field>
                <Field label="Unità">
                  <select
                    value={l.unit}
                    onChange={(e) => editLine(l.id, { unit: e.target.value })}
                  >
                    {["m²", "m", "m³", "pz", "h", "corpo"].map((u) => (
                      <option key={u}>{u}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Prezzo · €">
                  <input
                    type="number"
                    value={l.price}
                    min="0"
                    step="0.01"
                    required
                    onChange={(e) =>
                      editLine(l.id, { price: Number(e.target.value) })
                    }
                  />
                </Field>
              </div>
              <p className="mv-line-total">
                {money(roundLine(l.quantity * l.price))}
              </p>
            </div>
          ))}
          <Button
            secondary
            onClick={() =>
              change({
                lines: [
                  ...lines,
                  {
                    id: uid(),
                    description: "",
                    quantity: 1,
                    unit: "m²",
                    price: 0,
                  },
                ],
              })
            }
          >
            <Plus />
            Voce manuale
          </Button>
        </>
      ) : (
        <>
          <div className="mv-summary">
            <h3>{text("title")}</h3>
            <p>
              {p.data.clients.find((c) => c.id === text("clientId"))?.name} ·{" "}
              {lines.length} voci
            </p>
          </div>
          <div className="mv-field-grid">
            <Field label="Sconto · %">
              {input("discount", "number", { min: 0, max: 100, step: 0.1 })}
            </Field>
            <Field label="IVA · %">
              {select(
                "vat",
                [0, 4, 10, 22].map((x) => ({ id: String(x), name: x + "%" })),
              )}
            </Field>
          </div>
          <div className="mv-summary">
            <span>
              Imponibile<b>{money(totals.net)}</b>
            </span>
            <span>
              IVA<b>{money(totals.tax)}</b>
            </span>
          </div>
          <div className="mv-total">
            <span>Totale preventivo</span>
            <strong>{money(totals.total)}</strong>
          </div>
          <details className="mv-details">
            <summary>Condizioni e note</summary>
            <Field label="Note del preventivo">{area("notes")}</Field>
          </details>
          <Notice>
            Salva la bozza, poi genera il PDF. Il documento demo non viene
            inviato al cliente.
          </Notice>
        </>
      );
  }
  if (p.kind === "issue")
    fields = (
      <>
        {sites}
        {stages}
        <Field label="Cosa è successo?">
          {area("text", "Descrivi il problema e cosa serve per proseguire.")}
        </Field>
      </>
    );
  return (
    <form
      className="mv-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (steps.length && step < steps.length - 1) {
          if (p.kind === "report" && !text("description").trim()) {
            setError("Descrivi l’attività svolta.");
            return;
          }
          if (
            p.kind === "quote" &&
            step === 0 &&
            (!text("title").trim() || !text("clientId"))
          ) {
            setError("Scegli il cliente e inserisci l’oggetto.");
            return;
          }
          if (
            p.kind === "quote" &&
            step === 1 &&
            !(v.lines as Quote["lines"]).length
          ) {
            setError("Aggiungi almeno una voce.");
            return;
          }
          setStep(step + 1);
        } else void submit();
      }}
    >
      {steps.length > 0 && (
        <ol className="mv-steps">
          {steps.map((s, i) => (
            <li
              key={s}
              aria-current={i === step ? "step" : undefined}
              className={i <= step ? "active" : ""}
            >
              <span>{i < step ? <Check size={12} /> : i + 1}</span>
              {s}
            </li>
          ))}
        </ol>
      )}
      <div className="mv-form-fields">{fields}</div>
      {error && <Notice error>{error}</Notice>}
      {error.includes("già registrato con dati diversi") &&
        !p.id &&
        ["report", "cost", "stage", "opportunity", "quote", "client"].includes(
          p.kind,
        ) && (
          <Button
            secondary
            onClick={() => {
              op.current = uid();
              change({ id: uid(), version: 0 });
            }}
          >
            Conserva come nuova registrazione
          </Button>
        )}
      {/cambiat|ricarica|versione/i.test(error) && (
        <Button
          secondary
          onClick={async () => {
            setBusy(true);
            try {
              const fresh = await p.repo.read();
              p.onSaved(fresh);
              const collection =
                p.kind === "stage" || p.kind === "progress"
                  ? fresh.stages
                  : p.kind === "cost"
                    ? fresh.costs
                    : p.kind === "invoice"
                      ? fresh.invoices
                      : p.kind === "quote"
                        ? fresh.quotes
                        : p.kind === "opportunity"
                          ? fresh.opportunities
                          : [];
              const record = collection.find((x) => x.id === text("id"));
              if (record)
                change({
                  version: record.version,
                  ...(p.kind === "stage"
                    ? {
                        done: (record as Stage).done,
                        percent: (record as Stage).percent,
                      }
                    : {}),
                });
              else if (n("version") === 0) change({});
              else
                setError(
                  "Questo elemento non è più disponibile. La bozza resta sul dispositivo.",
                );
            } catch (e) {
              setError(message(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          Rileggi i dati e verifica la bozza
        </Button>
      )}
      <div className="mv-form-footer">
        <small role="status">
          {draftStatus || "Bozza locale · dati dimostrativi"}
        </small>
        <div className="mv-inline">
          {step > 0 && (
            <Button secondary onClick={() => setStep(step - 1)}>
              <ArrowLeft />
              Indietro
            </Button>
          )}
          <Button type="submit" disabled={busy || photoBusy}>
            {busy ? <Loader2 className="mv-spin" /> : null}
            {busy
              ? "Salvataggio…"
              : error
                ? "Riprova"
                : steps.length && step < steps.length - 1
                  ? "Continua"
                  : p.kind === "quote"
                    ? "Salva bozza"
                    : p.kind === "report"
                      ? "Registra rapportino"
                      : "Salva"}
          </Button>
        </div>
      </div>
    </form>
  );
}
const roundLine = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
