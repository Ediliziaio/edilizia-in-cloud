import { UniformSelect } from "@/components/ui/uniform-select";
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useWhatsAppNumbers } from "@/hooks/whatsapp/useWhatsAppNumbers";
import { replies, type Topic } from "../../../shared/whatsapp/customerCare";
import {
  care,
  field,
  action,
  stamp,
  delivery,
  type CaseRow,
  type Option,
} from "./careDeskApi";
import { CaseTools, Library } from "./CustomerCareTools";

type Desk = {
  admin: boolean;
  total: number;
  urgent: number;
  late: number;
  issues: number;
  alerts?:
    | {
        contact: string | null;
        received: string;
        issue: string;
        stop: boolean;
      }[]
    | null;
  operators: Option[] | null;
  rows: CaseRow[];
};
export function CareInbox() {
  const { data, isLoading, isError, refetch } = useWhatsAppNumbers();
  const [chosen, setChosen] = useState("");
  const lines = data?.filter((n) => n.purpose === "assistenza") ?? [];
  const line = lines.find((n) => n.id === chosen) ?? lines[0];
  if (isLoading) return <p role="status">Caricamento numeri…</p>;
  if (isError)
    return (
      <button className={action} onClick={() => refetch()}>
        Numeri non disponibili. Riprova
      </button>
    );
  if (!line)
    return (
      <p className="rounded-xl border p-4 text-sm">
        Nessun numero Meta di assistenza configurato.
      </p>
    );
  return (
    <div className="space-y-4">
      <label className="block text-sm font-medium">
        Numero di assistenza
        <UniformSelect
          className={field}
          value={line.id}
          onChange={(e) => setChosen(e.target.value)}
        >
          {lines.map((n) => (
            <option key={n.id} value={n.id}>
              {[n.display_name, n.numero].filter(Boolean).join(" · ") ||
                n.id.slice(0, 8)}
            </option>
          ))}
        </UniformSelect>
      </label>
      <CustomerCareQueue key={line.id} line={line.id} />
    </div>
  );
}
const filters = [
  ["all", "Tutte"],
  ["urgent", "Priorità alta"],
  ["late", "In ritardo"],
  ["mine", "In carico a me"],
  ["free", "Da assegnare"],
  ["other", "Dei colleghi"],
  ["check", "Invio da verificare"],
];
export function CustomerCareQueue({ line }: { line: string }) {
  const [page, setPage] = useState(0),
    [filter, setFilter] = useState("all"),
    [search, setSearch] = useState(""),
    [draft, setDraft] = useState(""),
    [open, setOpen] = useState("");
  const q = useQuery({
    queryKey: ["wa-care", line, filter, page, search],
    queryFn: () => care<Desk>(line, "list", { page, filter, search }),
    retry: false,
    refetchInterval: 30000,
  });
  const update = useMutation({
    mutationFn: ({
      r,
      op,
      owner,
    }: {
      r: CaseRow;
      op: string;
      owner?: string;
    }) =>
      care(line, op, {
        ticket: r.ticket,
        last: r.last_id,
        ...(owner ? { owner, previous: r.owner } : {}),
      }),
    onSuccess: () => setOpen(""),
    onSettled: () => q.refetch(),
  });
  const d = q.data;
  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5 space-y-4 text-sm min-w-0">
      <div className="flex flex-wrap gap-2 items-center justify-between">
        <h2 className="font-semibold text-lg">Richieste da verificare</h2>
        <button
          type="button"
          className={action}
          disabled={q.isFetching}
          onClick={() => q.refetch()}
        >
          Aggiorna
        </button>
      </div>
      {d && (
        <>
          <div className="grid grid-cols-3 gap-2">
            {[
              [d.total, "Risultati"],
              [d.urgent, "Priorità alta"],
              [d.late, "In ritardo"],
            ].map(([value, label]) => (
              <div key={label} className="rounded-lg bg-muted/60 p-3">
                <strong className="block text-xl">{value}</strong>
                <span className="text-xs">{label}</span>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {d.admin
              ? "Priorità e ritardi su tutta la linea."
              : "Vedi le richieste assegnate a te."}{" "}
            Obiettivo interno dalla ricezione · 30 minuti per le priorità alte,
            24 ore per le altre.
          </p>
          {d.issues > 0 && (
            <p role="alert" className="rounded-lg border border-amber-400 p-3">
              {d.issues} messaggi in recupero. Controlla la scheda CRM e il
              collegamento al contatto.
            </p>
          )}
        </>
      )}
      {d?.alerts?.map((a, i) => (
        <div key={i} className="rounded-lg border p-3">
          {stamp(a.received)} ·{" "}
          {a.stop
            ? "STOP registrato, controllare il CRM"
            : "Richiesta da recuperare"}{" "}
          ·{" "}
          {a.issue === "contact"
            ? "Verificare il contatto"
            : "Errore di salvataggio"}
          {a.contact && (
            <Link
              className="ml-2 underline"
              to={"/azienda/marketing/contatti/" + a.contact}
            >
              Apri contatto
            </Link>
          )}
        </div>
      ))}
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex-1 min-w-40">
          Cerca per cliente, operatore o motivo
          <input
            className={field}
            type="search"
            maxLength={100}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                setSearch(draft.trim());
                setPage(0);
              }
            }}
          />
        </label>
        <button
          className={action}
          onClick={() => {
            setSearch(draft.trim());
            setPage(0);
          }}
        >
          Cerca
        </button>
        <label>
          Mostra
          <UniformSelect
            className={field}
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setPage(0);
            }}
          >
            {filters.map(([id, title]) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </UniformSelect>
        </label>
      </div>
      {update.isError && (
        <p role="alert">
          Operazione non riuscita. Controlla gli ultimi messaggi e il
          responsabile prima di riprovare.
        </p>
      )}
      {q.isLoading ? (
        <p role="status">Caricamento…</p>
      ) : q.isError ? (
        <p role="alert">
          Coda non disponibile. Controlla i permessi o riprova.
        </p>
      ) : !d?.rows.length ? (
        <p>Nessuna richiesta per questa selezione.</p>
      ) : (
        d.rows.map((r) => (
          <article
            key={r.ticket}
            className="border-t py-4 space-y-3 break-words"
          >
            <div className="flex gap-2 flex-wrap items-center">
              <strong>{r.person || "Contatto CRM"}</strong>
              {r.urgent && (
                <span className="font-medium text-destructive">
                  Priorità alta
                </span>
              )}
              <strong className="capitalize">{r.subject}</strong>
              <span className="rounded-full bg-muted px-2 py-1 text-xs">
                {r.ownership === "mine"
                  ? "In carico a te"
                  : r.ownership === "other"
                    ? "In carico a " + (r.operator || "un collega")
                    : "Da prendere in carico"}
              </span>
            </div>
            <p className="text-xs">
              Ultimo messaggio · {stamp(r.received)} · {delivery(r)}{" "}
              <span
                className={
                  Date.parse(r.due) < q.dataUpdatedAt ? "text-destructive" : ""
                }
              >
                · Scadenza {stamp(r.due)}
              </span>
            </p>
            <p className="rounded-lg bg-muted/40 p-3">
              <strong className="capitalize">{r.topic}</strong> ·{" "}
              {r.response_text || replies[r.topic as Topic]}
            </p>
            <div className="flex flex-wrap gap-2 items-center">
              <Link
                className="inline-flex items-center min-h-11 text-primary underline"
                to={"/azienda/marketing/contatti/" + r.contact}
              >
                Apri contatto
              </Link>
              <button
                className={action}
                aria-expanded={open === r.ticket}
                onClick={() => setOpen(open === r.ticket ? "" : r.ticket)}
              >
                Gestisci
              </button>
              {r.ownership !== "other" && (
                <>
                  <button
                    className={action}
                    disabled={update.isPending}
                    onClick={() =>
                      update.mutate({
                        r,
                        op: r.ownership === "mine" ? "release" : "take",
                      })
                    }
                  >
                    {r.ownership === "mine"
                      ? "Rimetti in coda"
                      : "Prendi in carico"}
                  </button>
                  <button
                    className={action}
                    disabled={update.isPending}
                    onClick={() => {
                      if (
                        window.confirm(
                          "Segnare la richiesta come risolta? Nessun messaggio verrà inviato.",
                        )
                      )
                        update.mutate({ r, op: "close" });
                    }}
                  >
                    Segna come risolta
                  </button>
                </>
              )}
            </div>
            {open === r.ticket && (
              <div className="space-y-3">
                {d.admin && (
                  <label className="block">
                    Assegna o cambia responsabile
                    <UniformSelect
                      className={field}
                      value={r.owner ?? ""}
                      disabled={update.isPending}
                      onChange={(e) => {
                        const owner = e.target.value;
                        if (
                          owner &&
                          window.confirm(
                            "Assegnare la richiesta alla persona selezionata?",
                          )
                        )
                          update.mutate({ r, op: "assign", owner });
                      }}
                    >
                      <option value="" disabled>
                        Scegli una persona
                      </option>
                      {d.operators?.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name}
                        </option>
                      ))}
                    </UniformSelect>
                  </label>
                )}
                <CaseTools
                  key={r.last_id}
                  line={line}
                  row={r}
                  admin={d.admin}
                  refresh={() => q.refetch()}
                />
              </div>
            )}
          </article>
        ))
      )}
      {(page > 0 || (d?.total ?? 0) > 25) && (
        <div className="flex gap-2 items-center flex-wrap">
          <button
            className={action}
            disabled={!page}
            onClick={() => setPage(page - 1)}
          >
            Precedente
          </button>
          Pagina {page + 1}
          <button
            className={action}
            disabled={(page + 1) * 25 >= (d?.total ?? 0)}
            onClick={() => setPage(page + 1)}
          >
            Successiva
          </button>
        </div>
      )}
      {d && <Library line={line} admin={d.admin} />}
    </section>
  );
}
