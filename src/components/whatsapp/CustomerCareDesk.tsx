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
import { AlertTriangle, Clock, RefreshCw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { attesaDa } from "@/lib/whatsapp/attesa";
import { cn } from "@/lib/utils";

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
      <p className="rounded-xl border bg-card p-4 text-sm">
        Nessun numero Meta di assistenza configurato.
      </p>
    );
  return (
    <div className="space-y-3">
      {/* Con un numero solo non c'è niente da scegliere: si dice quale. */}
      {lines.length > 1 ? (
        <label className="flex flex-wrap items-center gap-2 text-sm font-medium">
          Numero di assistenza
          <select className={cn(field, "mt-0 w-auto max-md:w-full")} value={line.id} onChange={(e) => setChosen(e.target.value)}>
            {lines.map((n) => (
              <option key={n.id} value={n.id}>
                {[n.display_name, n.numero].filter(Boolean).join(" · ") || n.id.slice(0, 8)}
              </option>
            ))}
          </select>
        </label>
      ) : <p className="text-sm text-muted-foreground">{[line.display_name, line.numero].filter(Boolean).join(" · ")}</p>}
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
  const confirm = useConfirm();
  const d = q.data;
  const scegli = (id: string) => { setFilter(id === filter ? "all" : id); setPage(0); };
  return (
    <section aria-labelledby={`assistenza-${line}`} className="min-w-0 space-y-3 text-sm">
      {/* I numeri sono anche filtri: toccarli mostra solo quelle richieste. */}
      {d && (
        <FasciaNumeri label="Richieste di assistenza">
          <Dato nome="Richieste" valore={d.total} attivo={filter === "all"} onClick={() => scegli("all")} />
          <Dato nome="Priorità alta" valore={d.urgent} tono="urgente" spiega="Da rispondere entro 30 minuti" attivo={filter === "urgent"} onClick={() => scegli("urgent")} />
          <Dato nome="In ritardo" valore={d.late} tono="fare" spiega="Oltre 30 minuti le priorità alte, oltre 24 ore le altre" attivo={filter === "late"} onClick={() => scegli("late")} />
        </FasciaNumeri>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <h2 id={`assistenza-${line}`} className="mr-auto text-base font-semibold">Richieste da verificare</h2>
        <form
          className="relative w-64 max-md:order-last max-md:w-full"
          onSubmit={(e) => { e.preventDefault(); setSearch(draft.trim()); setPage(0); }}
        >
          <Search aria-hidden="true" className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            className={cn(field, "mt-0 pl-8")}
            type="search"
            enterKeyHint="search"
            maxLength={100}
            aria-label="Cerca per cliente, operatore o motivo"
            placeholder="Cerca e premi Invio"
            value={draft}
            onChange={(e) => { setDraft(e.target.value); if (!e.target.value) { setSearch(""); setPage(0); } }}
          />
        </form>
        <select className={cn(field, "mt-0 w-auto max-md:w-28")} aria-label="Mostra" value={filter} onChange={(e) => { setFilter(e.target.value); setPage(0); }}>
          {filters.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
        </select>
        <Button variant="ghost" size="icon" className="size-9 max-md:size-11" aria-label="Aggiorna" disabled={q.isFetching} onClick={() => q.refetch()}>
          <RefreshCw className={cn("size-4", q.isFetching && "animate-spin")} />
        </Button>
      </div>
      {d && !d.admin && <p className="text-xs text-muted-foreground">Vedi le richieste assegnate a te.</p>}
      {d && (d.issues > 0 || !!d.alerts?.length) && (
        <div role="alert" className="space-y-1 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-orange-800 dark:border-orange-500/40 dark:bg-orange-500/10 dark:text-orange-200">
          {d.issues > 0 && <p className="flex items-start gap-2 font-medium"><AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />{d.issues === 1 ? "1 messaggio non è finito in una richiesta: controlla la scheda del contatto." : `${d.issues} messaggi non sono finiti in una richiesta: controlla le schede dei contatti.`}</p>}
          {d.alerts?.map((a, i) => (
            <p key={i} className="pl-6">
              {stamp(a.received)} · {a.stop ? "Ha chiesto di non ricevere più messaggi" : "Richiesta da recuperare"} · {a.issue === "contact" ? "Verificare il contatto" : "Errore di salvataggio"}
              {a.contact && <Link className="ml-2 font-medium underline underline-offset-2" to={"/azienda/marketing/contatti/" + a.contact}>Apri contatto</Link>}
            </p>
          ))}
        </div>
      )}
      {update.isError && (
        <p role="alert" className="text-destructive">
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
        <p className="rounded-xl border border-dashed px-4 py-8 text-center text-muted-foreground">Nessuna richiesta per questa selezione.</p>
      ) : (
        <div className="divide-y overflow-hidden rounded-xl border bg-card">
        {d.rows.map((r) => (
          <article
            key={r.ticket}
            className="space-y-2 break-words px-3 py-2.5"
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="min-w-0 flex-1 basis-72 space-y-0.5">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <Link className="inline-flex items-center font-semibold hover:underline" to={"/azienda/marketing/contatti/" + r.contact}>{r.person || "Contatto CRM"}</Link>
                <strong className="font-medium first-letter:uppercase">{r.subject}</strong>
                {r.urgent && <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800 dark:bg-red-500/20 dark:text-red-200">Priorità alta</span>}
              </p>
              <p className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                <span className={cn("inline-flex items-center gap-1 font-medium", Date.parse(r.due) < q.dataUpdatedAt ? "text-destructive" : "text-orange-700 dark:text-orange-300")}>
                  <Clock aria-hidden="true" className="size-3" />Aspetta da {attesaDa(r.received)}{r.due && <> · {Date.parse(r.due) < q.dataUpdatedAt ? "scaduta" : "entro"} {stamp(r.due)}</>}
                </span>
                <span>
                {r.ownership === "mine"
                  ? "In carico a te"
                  : r.ownership === "other"
                    ? "In carico a " + (r.operator || "un collega")
                    : "Nessuno se ne occupa"}
                </span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 max-md:gap-1.5">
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
                    onClick={async () => {
                      if (
                        await confirm({
                          title: "Segnare la richiesta come risolta?",
                          description: "Esce dall'elenco. Al cliente non viene inviato nessun messaggio.",
                          confirmLabel: "Segna come risolta",
                        })
                      )
                        update.mutate({ r, op: "close" });
                    }}
                  >
                    Segna come risolta
                  </button>
                </>
              )}
              <button
                className={action}
                aria-expanded={open === r.ticket}
                onClick={() => setOpen(open === r.ticket ? "" : r.ticket)}
              >
                {open === r.ticket ? "Chiudi" : "Gestisci"}
              </button>
            </div>
            </div>
            <p className="text-muted-foreground">
              <span className="font-medium text-foreground">Risposta ({delivery(r).toLowerCase()}):</span>{" "}
              {r.response_text || replies[r.topic as Topic] || "testo non disponibile"}
            </p>
            {open === r.ticket && (
              <div className="space-y-3">
                {d.admin && (
                  <label className="block">
                    Assegna o cambia responsabile
                    <select
                      className={field}
                      value={r.owner ?? ""}
                      disabled={update.isPending}
                      onChange={async (e) => {
                        const owner = e.target.value;
                        const nome = d.operators?.find((o) => o.id === owner)?.name;
                        if (
                          owner &&
                          (await confirm({ title: `Assegnare la richiesta a ${nome ?? "questa persona"}?`, confirmLabel: "Assegna" }))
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
                    </select>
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
        ))}
        </div>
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
      {d && <div className="rounded-xl border bg-card"><Library line={line} admin={d.admin} /></div>}
    </section>
  );
}
