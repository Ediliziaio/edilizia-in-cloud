import { UniformSelect } from "@/components/ui/uniform-select";
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { replies, type Topic } from "../../../shared/whatsapp/customerCare";
import { useConfirm } from "@/components/ui/confirm-dialog";
import {
  care,
  field,
  action,
  stamp,
  delivery,
  type Args,
  type Answer,
  type History,
  type Context,
  type CaseRow,
} from "./careDeskApi";
const changes: Record<string, string> = {
  assign: "Assegnazione",
  release: "Rimessa in coda",
  take: "Presa in carico",
  link: "Collegamento verificato",
  correct: "Categoria corretta",
  preference: "Preferenza salvata",
};
const categories = Object.keys(replies).map((v) => (
  <option key={v} value={v}>
    {v[0].toUpperCase() + v.slice(1)}
  </option>
));
export function CaseTools({
  line,
  row,
  admin,
  refresh,
}: {
  line: string;
  row: CaseRow;
  admin: boolean;
  refresh: () => unknown;
}) {
  const confirm = useConfirm();
  const ref = { ticket: row.ticket, last: row.last_id };
  const [order, setOrder] = useState(""),
    [call, setCall] = useState(""),
    [calendar, setCal] = useState(""),
    [day, setDay] = useState(""),
    [topic, setTopic] = useState(row.subject);
  const history = useQuery({
    queryKey: ["care-history", line, ref],
    queryFn: () => care<History>(line, "history", ref),
    retry: false,
  });
  const context = useQuery({
    queryKey: ["care-context", line, ref],
    queryFn: () => care<Context>(line, "context", ref),
    enabled: admin,
    retry: false,
  });
  const slots = useQuery({
    queryKey: ["care-slots", line, ref, day, calendar],
    queryFn: () => care<string[]>(line, "slots", { ...ref, day, calendar }),
    enabled: admin && !!day && !!calendar,
    retry: false,
  });
  const save = useMutation({
    mutationFn: ({ op, args }: { op: string; args: Args }) =>
      care(line, op, { ...ref, ...args }),
    onSettled: () => {
      refresh();
      history.refetch();
      if (day && calendar) slots.refetch();
    },
  });
  const c = context.data;
  return (
    <div className="space-y-4 border-t pt-3">
      <div className="flex flex-wrap gap-2 items-end">
        <label>
          Argomento
          <UniformSelect
            className={field}
            value={topic}
            onChange={(e) => setTopic(e.target.value as Topic)}
          >
            {categories}
          </UniformSelect>
        </label>
        <button
          className={action}
          disabled={save.isPending || topic === row.subject}
          onClick={() => save.mutate({ op: "correct", args: { topic } })}
        >
          Correggi argomento
        </button>
      </div>
      {history.isError && (
        <p role="alert">Cronologia non disponibile. Riapri la richiesta.</p>
      )}
      {history.data && (
        <details open>
          <summary className="cursor-pointer font-medium py-2">
            Cronologia · {history.data.turns.length} messaggi
          </summary>
          <div className="max-h-64 overflow-auto divide-y">
            {history.data.events?.map((e, i) => (
              <div key={i} className="py-2">
                {stamp(e.at)} · {e.actor} · {changes[e.action]} {e.detail.topic}{" "}
                {e.detail.day} {e.detail.slot}
                {admin && e.detail.order && (
                  <Link
                    className="underline ml-2"
                    to={"/azienda/ordini/" + e.detail.order}
                  >
                    Commessa
                  </Link>
                )}
                {admin && e.detail.call && (
                  <Link
                    className="underline ml-2"
                    to={"/azienda/assistenza/" + e.detail.call}
                  >
                    Ticket telefonico
                  </Link>
                )}
              </div>
            ))}
            {history.data.turns.map((t, i) => (
              <div key={i} className="py-2">
                <strong>{t.topic}</strong> · {stamp(t.received)} · {delivery(t)}
                {t.media !== "text" && (
                  <p>
                    Allegato ({t.media}) · verifica manuale nel CRM. Nessuna
                    interpretazione automatica.
                  </p>
                )}
                {t.text && (
                  <p className="text-muted-foreground">
                    Testo preparato · versione {t.version} · {t.text}
                  </p>
                )}
              </div>
            ))}
          </div>
        </details>
      )}
      {context.isError && (
        <p role="alert">
          Dati CRM non disponibili. Verifica le autorizzazioni.
        </p>
      )}
      {c && (
        <>
          <details>
            <summary className="cursor-pointer font-medium py-2">
              Cliente, commessa e centralino
            </summary>
            {!c.linked ? (
              <p>
                Collega prima un profilo cliente verificato nella scheda CRM.
              </p>
            ) : (
              <div className="space-y-2">
                <label className="block">
                  Commessa
                  <UniformSelect
                    className={field}
                    value={order}
                    onChange={(e) => setOrder(e.target.value)}
                  >
                    <option value="">Nessuna</option>
                    {c.orders?.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </UniformSelect>
                </label>
                <label className="block">
                  Ticket del centralino
                  <UniformSelect
                    className={field}
                    value={call}
                    onChange={(e) => setCall(e.target.value)}
                  >
                    <option value="">Nessuno</option>
                    {c.calls?.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </UniformSelect>
                </label>
                <button
                  className={action}
                  disabled={save.isPending || (!call && !order)}
                  onClick={async () => {
                    if (
                      await confirm({
                        title: "Hai verificato cliente e pratica?",
                        description: "Il collegamento viene annotato: nessuna richiesta viene unita o chiusa.",
                        confirmLabel: "Registra collegamento",
                      })
                    )
                      save.mutate({
                        op: "link",
                        args: {
                          order: order || null,
                          call: call || null,
                          verified: true,
                        },
                      });
                  }}
                >
                  Registra collegamento
                </button>
              </div>
            )}
          </details>
          <details>
            <summary className="cursor-pointer font-medium py-2">
              Agenda e preferenze · prossimi 60 giorni
            </summary>
            {c.appointments?.map((a, i) => (
              <p key={i}>
                {a.day} · {a.time?.slice(0, 5)} · {a.state}
              </p>
            ))}
            <p className="text-muted-foreground py-2">
              Orari italiani. Salva solo una preferenza interna. Non blocca lo
              spazio e non invia conferme.
            </p>
            <div className="grid gap-3 md:grid-cols-2">
              <label className="min-w-0">
                Calendario
                <UniformSelect
                  className={field}
                  value={calendar}
                  onChange={(e) => setCal(e.target.value)}
                >
                  <option value="">Seleziona</option>
                  {c.calendars?.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </UniformSelect>
              </label>
              <label className="min-w-0">
                Giorno
                <input
                  className={field}
                  type="date"
                  value={day}
                  onChange={(e) => setDay(e.target.value)}
                />
              </label>
            </div>
            <div className="flex gap-2 flex-wrap py-2">
              {slots.isFetching
                ? "Verifica disponibilità…"
                : slots.isError
                  ? "Controlla data e calendario."
                  : slots.data?.length === 0
                    ? "Nessun orario disponibile."
                    : slots.data?.map((slot) => (
                        <button
                          className={action}
                          key={slot}
                          disabled={save.isPending}
                          onClick={async () => {
                            if (
                              await confirm({
                                title: `Salvare la preferenza per il ${day.split("-").reverse().join("/")} alle ${slot}?`,
                                description: "Resta un appunto: non prenota e non avvisa il cliente.",
                                confirmLabel: "Salva preferenza",
                              })
                            )
                              save.mutate({
                                op: "preference",
                                args: { calendar, day, slot },
                              });
                          }}
                        >
                          {slot}
                        </button>
                      ))}
            </div>
            <Link
              className="underline inline-block py-3"
              to="/azienda/marketing/calendario"
            >
              Apri il calendario per gestire l’appuntamento
            </Link>
          </details>
        </>
      )}
      {save.isError && (
        <p role="alert">
          Salvataggio non riuscito. Verifica che la richiesta, la pratica e
          l’orario siano ancora validi.
        </p>
      )}
      {save.isSuccess && (
        <p role="status">
          Registrato nella cronologia. Nessun messaggio inviato.
        </p>
      )}
    </div>
  );
}
export function Library({ line, admin }: { line: string; admin: boolean }) {
  const confirm = useConfirm();
  const [show, setShow] = useState(false),
    [filter, setFilter] = useState("");
  const q = useQuery({
    queryKey: ["care-library", line, admin],
    queryFn: () => care<Answer[]>(line, "answers"),
    enabled: show,
    retry: false,
  });
  const save = useMutation({
    mutationFn: ({ op, args }: { op: string; args: Args }) =>
      care(line, op, args),
    onSuccess: () => q.refetch(),
  });
  return (
    <details
      onToggle={(e) => setShow(e.currentTarget.open)}
      className="p-3"
    >
      <summary className="cursor-pointer py-1 font-semibold">
        Risposte dell’ufficio · solo uso manuale
      </summary>
      <p>
        Controlla sede, lingua e validità prima di usare una risposta nel CRM.
        Ogni nuova versione richiede un secondo amministratore.
      </p>
      {admin && (
        <form
          className="grid gap-3 sm:grid-cols-2 my-3"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            save.mutate(
              { op: "draft", args: Object.fromEntries(new FormData(form)) },
              { onSuccess: () => form.reset() },
            );
          }}
        >
          <label>
            Sede
            <input className={field} name="site" required maxLength={80} />
          </label>
          <label>
            Lingua (due lettere)
            <input
              className={field}
              name="lang"
              defaultValue="it"
              required
              pattern="[a-z]{2}"
            />
          </label>
          <label>
            Categoria
            <UniformSelect className={field} name="topic">
              {categories}
            </UniformSelect>
          </label>
          <label>
            Valida fino al
            <input className={field} name="expires" type="date" required />
          </label>
          <label className="sm:col-span-2">
            Nuova versione senza dati cliente
            <textarea
              className={field}
              required
              minLength={5}
              maxLength={600}
              name="body"
            />
          </label>
          <button className={action} disabled={save.isPending}>
            Proponi per revisione
          </button>
        </form>
      )}
      <label className="block py-2">
        Filtra per sede, categoria o lingua
        <input
          className={field}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </label>
      {(q.isError || save.isError) && (
        <p role="alert">
          Operazione non riuscita. Controlla autorizzazioni e scadenza entro un
          anno.
        </p>
      )}
      {q.data?.length === 0 && <p>Nessuna risposta disponibile.</p>}
      {q.data
        ?.filter((a) =>
          [a.site, a.lang, a.topic]
            .join(" ")
            .toLowerCase()
            .includes(filter.toLowerCase()),
        )
        .map((a) => (
          <article key={a.id} className="border-t py-3 space-y-2 break-words">
            <strong>
              {a.site} · {a.lang} · {a.topic}
            </strong>
            <p>
              Versione {a.id.slice(0, 8)} · fino al {a.expires} ·{" "}
              {a.approved ? "Approvata" : "In revisione"}
            </p>
            <p>{a.body}</p>
            {admin && (
              <div className="flex gap-2">
                {!a.approved && !a.own && (
                  <button
                    className={action}
                    disabled={save.isPending}
                    onClick={() =>
                      save.mutate({ op: "approve", args: { id: a.id } })
                    }
                  >
                    Approva
                  </button>
                )}
                <button
                  className={action}
                  disabled={save.isPending}
                  onClick={async () => {
                    if (await confirm({ title: "Ritirare questa risposta?", description: "Nessuno potrà più usarla.", confirmLabel: "Ritira", variant: "destructive" }))
                      save.mutate({ op: "retire", args: { id: a.id } });
                  }}
                >
                  Ritira
                </button>
              </div>
            )}
          </article>
        ))}
    </details>
  );
}
