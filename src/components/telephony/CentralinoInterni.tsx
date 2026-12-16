import { UniformSelect } from "@/components/ui/uniform-select";
import { VerificaPassaggi } from "./VerificaPassaggi";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Headphones, Phone, RefreshCw, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useUnifiedAgents } from "@/hooks/useUnifiedAgents";
import { useOperatorePresenza } from "@/hooks/useOperatorePresenza";
import {
  numeroInterno,
  ordineInterni,
  turnoAperto,
  type Reparto,
} from "@/lib/centralinoInterni";
import { useSoftphoneOptional } from "./SoftphoneProvider";
import { DisponibilitaOperatore } from "./DisponibilitaOperatore";

export function CentralinoInterni({
  canVerify = false,
}: { canVerify?: boolean } = {}) {
  const { companyId, team, mioId, errore, inAttesa, aggiorna } =
    useOperatorePresenza();
  const agents = useUnifiedAgents();
  const phone = useSoftphoneOptional();
  const [code, setCode] = useState("");
  const [chosen, setChosen] = useState("");
  const [text, search] = useState("");
  const [onlyFree, filter] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [now, tick] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => tick(new Date()), 15000);
    return () => clearInterval(timer);
  }, []);
  const list = (agents.data ?? []).filter(
    (a) =>
      a.stato !== "archiviato" &&
      a.tools_config?.voice_provider === "fish_audio" &&
      ["vocale", "campagna"].includes(a.tipo),
  );
  const agent = list.find((a) => a.id === chosen) ?? list[0];
  const settings = agent?.tools_config as
    | {
        fish?: Reparto;
        system_tools?: { transfer_number?: boolean };
        trasferimento?: { numero?: string };
      }
    | undefined;
  const cfg = settings?.fish ?? {};
  const pool = cfg.routing === "first_available";
  const codes = pool ? (cfg.routing_extensions ?? {}) : {};
  const direct = numeroInterno(settings?.trasferimento?.numero ?? null);
  const order = pool
    ? ordineInterni(team, cfg)
    : team.filter((c) => direct && c.telefono === direct);
  const requested =
    pool && code ? order.find((c) => codes[c.user_id] === code) : null;
  const next =
    pool && code
      ? requested?.libero
        ? requested
        : null
      : order.find((c) => c.libero);
  const state =
    errore || agents.isError
      ? "Dati non disponibili"
      : inAttesa || agents.isPending
        ? "Verifica in corso…"
        : !agent
          ? "Configura un assistente vocale"
          : !settings?.system_tools?.transfer_number
            ? "Passaggio disattivato"
            : agent.stato !== "attivo"
              ? "Assistente non attivo"
              : pool && !turnoAperto(cfg, now)
                ? "Reparto chiuso · proponi un richiamo"
                : pool && code && !requested
                  ? "Interno non trovato · verifica le cifre"
                  : pool && code && !next
                    ? "Interno non disponibile · proponi un richiamo"
                    : !next
                      ? "Nessun collega libero · proponi un richiamo"
                      : "Prima scelta stimata · " + next.nome;
  const rows = team.filter(
    (c) =>
      (!onlyFree || c.libero) &&
      [c.nome, c.telefono, codes[c.user_id] ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(text.trim().toLowerCase()),
  );
  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(18rem,1fr)]">
      <div className="min-w-0 space-y-4">
        <section className="space-y-3 rounded-xl border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-semibold">
              <Headphones className="size-4" />
              Passaggio dall’assistente
            </h2>
            {agent && (
              <Link
                className="text-sm font-medium underline"
                to={"/azienda/agenti-ai/" + agent.id + "?tab=strumenti"}
              >
                Configura interni e orari
              </Link>
            )}
          </div>
          {list.length > 0 ? (
            <UniformSelect
              aria-label="Assistente da verificare"
              className="w-full rounded-md border bg-background p-2 text-sm"
              value={agent.id}
              onChange={(e) => {
                setCode("");
                setChosen(e.target.value);
                setConfirm("");
              }}
            >
              {list.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.nome}
                </option>
              ))}
            </UniformSelect>
          ) : (
            <Link to="?tab=linee" className="text-sm underline">
              Apri Linee e AI
            </Link>
          )}
          <div className="space-y-1 rounded-lg bg-muted/50 p-3 text-sm">
            {agent && (
              <p className="text-xs text-muted-foreground">
                {pool
                  ? (cfg.routing_department || "Reparto") +
                    " · " +
                    (cfg.routing_strategy === "priority"
                      ? "Priorità in elenco"
                      : "Rotazione equa")
                  : "Numero fisso"}
                {pool && cfg.routing_hours?.enabled
                  ? " · " +
                    cfg.routing_hours.start +
                    "–" +
                    cfg.routing_hours.end +
                    " " +
                    (cfg.timezone || "Europe/Rome")
                  : ""}
              </p>
            )}
            {pool && Object.keys(codes).length > 0 && (
              <label className="flex flex-wrap items-center gap-2 py-2">
                Prova interno
                <Input
                  className="w-36"
                  inputMode="numeric"
                  placeholder="Automatico"
                  maxLength={5}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </label>
            )}
            <p role="status" className="font-semibold">
              {state}
            </p>
            {pool && settings?.system_tools?.transfer_number && !code && (
              <>
                {cfg.routing_ticket_owner && (
                  <p className="text-xs">
                    Il responsabile di un ticket verificato ha precedenza se
                    libero nel reparto.
                  </p>
                )}
                {cfg.routing_retry && (
                  <p className="text-xs">
                    Secondo tentativo con consenso ·{" "}
                    {order.filter((c) => c.libero)[1]?.nome ??
                      "nessuna alternativa libera"}
                  </p>
                )}
              </>
            )}
            {settings?.system_tools?.transfer_number && (
              <ol className="flex flex-wrap gap-2 pt-1">
                {order.map((c, i) => (
                  <li
                    className="rounded border bg-background px-2 py-1 text-xs"
                    key={c.user_id}
                  >
                    {i + 1}. {c.nome}{" "}
                    {codes[c.user_id] && "· " + codes[c.user_id]} · {c.stato}
                  </li>
                ))}
              </ol>
            )}
            {pool &&
              cfg.routing_member_ids?.some(
                (id) => !team.some((c) => c.user_id === id),
              ) &&
              !errore &&
              !inAttesa && (
                <p>
                  Alcuni membri non sono in rubrica. Controlla la
                  configurazione.
                </p>
              )}
            {!pool && direct && !order.length && !inAttesa && !errore && (
              <p>Nessun operatore ha registrato il numero fisso.</p>
            )}
            <p className="pt-1 text-xs text-muted-foreground">
              Anteprima senza chiamata. Il passaggio richiede una linea attiva e
              il numero pubblicato. Dopo un cambio di recapito sincronizza e
              ripubblica l’assistente.
            </p>
          </div>
          {canVerify && companyId && agent && (
            <VerificaPassaggi
              key={companyId + ":" + agent.id}
              company={companyId}
              agent={agent.id}
            />
          )}
        </section>
        <section className="space-y-3 rounded-xl border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-semibold">
              <Users className="size-4" />
              Rubrica aziendale
            </h2>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                void aggiorna();
                void agents.refetch();
              }}
            >
              <RefreshCw className="mr-1 size-4" />
              Aggiorna
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Input
              className="min-w-40 flex-1"
              aria-label="Cerca interno"
              placeholder="Nome, interno o telefono"
              value={text}
              onChange={(e) => {
                search(e.target.value);
                setConfirm("");
              }}
            />
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={onlyFree}
                onChange={(e) => filter(e.target.checked)}
              />
              Solo liberi
            </label>
          </div>
          {errore ? (
            <p role="alert">
              Non riesco a verificare la disponibilità. Riprova.
            </p>
          ) : inAttesa ? (
            <p>Caricamento…</p>
          ) : !rows.length ? (
            <p className="text-sm text-muted-foreground">
              {team.length
                ? "Nessun risultato."
                : "Registra il tuo recapito. Ogni collega aggiunge il proprio numero e sceglie quando ricevere chiamate."}
            </p>
          ) : (
            <ul className="divide-y">
              {rows.map((c) => {
                const token = c.user_id + ":" + c.telefono;
                return (
                  <li
                    key={c.user_id}
                    className="flex flex-wrap items-center gap-2 py-3 text-sm"
                  >
                    <div className="min-w-36 flex-1 break-words">
                      <b>{c.nome}</b>
                      {mioId === c.user_id ? " (tu)" : ""}
                      <p className="text-xs text-muted-foreground">
                        {codes[c.user_id]
                          ? "Interno " + codes[c.user_id] + " · "
                          : ""}
                        {c.telefono || "Controlla il recapito"}
                      </p>
                    </div>
                    <span
                      className={
                        c.libero
                          ? "font-medium text-emerald-700"
                          : "text-muted-foreground"
                      }
                    >
                      {c.stato}
                    </span>
                    {c.libero && mioId !== c.user_id && phone && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={phone.status !== "idle" || phone.listening}
                        onClick={() =>
                          setConfirm(confirm === token ? "" : token)
                        }
                      >
                        <Phone className="mr-1 size-4" />
                        {confirm === token ? "Annulla" : "Chiama"}
                      </Button>
                    )}
                    {confirm === token && c.libero && phone && (
                      <div className="flex w-full flex-wrap items-center justify-between gap-2 rounded bg-muted p-2">
                        <p>
                          Chiamata esterna al recapito {c.telefono}. Si applica
                          la tariffa della linea.
                        </p>
                        <Button
                          size="sm"
                          disabled={phone.status !== "idle" || phone.listening}
                          onClick={() => {
                            setConfirm("");
                            phone.startCall(c.telefono, { name: c.nome });
                          }}
                        >
                          Conferma chiamata
                        </Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <p className="text-xs text-muted-foreground">
            Gli interni sono codici vocali del reparto selezionato. “Chiama”
            avvia una nuova telefonata al numero registrato.
          </p>
        </section>
      </div>
      <DisponibilitaOperatore soloProfilo key={companyId + ":" + mioId} />
    </div>
  );
}
