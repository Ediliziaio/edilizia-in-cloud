import ReportRegistro from "./ReportRegistro";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { addDays, format, parseISO } from "date-fns";
import {
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Search,
  ArrowUpRight,
  Plus,
  Pencil,
  Trash2,
} from "lucide-react";
import { z } from "zod";
import { useAuth } from "@/contexts/AuthContext";
import { useDebounce } from "@/hooks/useDebounce";
import { supabase } from "@/integrations/supabase/client";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { voceDaAzione } from "@/lib/users/logAttivitaUtente";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";

const giornoSchema = z.object({
  totale: z.number(),
  creazioni: z.number(),
  modifiche: z.number(),
  eliminazioni: z.number(),
  persone: z.array(z.object({ id: z.string(), nome: z.string().nullable() })),
  riepilogo: z.array(
    z.object({
      user_id: z.string(),
      persona: z.string().nullable(),
      operazioni: z.array(
        z.object({
          tabella: z.string(),
          azione: z.enum(["insert", "update", "delete"]),
          numero: z.number(),
          esempio: z.string().nullable(),
        }),
      ),
    }),
  ),
  eventi: z.array(
    z.object({
      id: z.string(),
      created_at: z.string(),
      user_id: z.string(),
      persona: z.string().nullable(),
      tabella: z.string(),
      azione: z.enum(["insert", "update", "delete"]),
      area: z.string(),
      etichetta: z.string().nullable(),
      record_id: z.string().uuid().nullable(),
      campi: z.array(z.string()),
    }),
  ),
});
const azioni = {
  insert: { icon: Plus, style: "bg-emerald-50 text-emerald-700" },
  update: { icon: Pencil, style: "bg-blue-50 text-blue-700" },
  delete: { icon: Trash2, style: "bg-rose-50 text-rose-700" },
};
const zone = "Europe/Rome";
const ora = new Intl.DateTimeFormat("it-IT", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: zone,
});
const oggiRoma = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: zone }).format(new Date());
const selectStyle =
  "h-10 w-full min-w-0 rounded-md border bg-background px-3 text-sm";
const size = 40;

export default function RegistroGiornata({ companyId, canOpenTeam, canOpenOrders }: { companyId: string; canOpenTeam: boolean; canOpenOrders: boolean }) {
  const { user, role } = useAuth();
  const t = useT();
  const [params, setParams] = useSearchParams();
  const requested = params.get("giorno") || "";
  const day =
    /^\d{4}-\d{2}-\d{2}$/.test(requested) &&
    requested <= oggiRoma() &&
    !isNaN(parseISO(requested).getTime())
      ? requested
      : oggiRoma();
  const [person, setPerson] = useState("");
  const [personName, setPersonName] = useState("");
  const [area, setArea] = useState("");
  const [text, setText] = useState("");
  const perPersona = params.get("riepilogo") === "persone";
  function setPerPersona(byPerson: boolean) {
    const next = new URLSearchParams(params);
    if (byPerson) next.set("riepilogo", "persone");
    else next.delete("riepilogo");
    setParams(next, { replace: true });
  }
  const [page, setPage] = useState(0);
  const search = useDebounce(text.trim(), 250);
  const today = oggiRoma();
  const areas: Record<string, string> = {
    attivita: t("Attività"),
    commerciale: t("Commerciale"),
    cantieri: t("Cantieri"),
    acquisti: t("Acquisti"),
    amministrazione: t("Amministrazione"),
  };
  const fields: Record<string, string> = {
    status: t("Stato"),
    title: t("Titolo"),
    due_date: t("Scadenza"),
    assigned_to: t("Assegnatario"),
    priority: t("Priorità"),
    notes: t("Note"),
    stage_id: t("Fase"),
    estimated_hours: t("Stima ore"),
    actual_hours: t("Ore registrate"),
    quantity: t("Quantità"),
    description: t("Descrizione"),
    completed_at: t("Data completamento"),
  };
  const allowed =
    (role === "company_admin" || role === "company_staff") && !!user?.id;
  const { data, isError, isPending, isFetching, refetch } = useQuery({
    queryKey: [
      "registro-giornata",
      companyId,
      user?.id,
      role,
      day,
      person,
      area,
      search,
      page,
    ],
    enabled: allowed,
    retry: false,
    staleTime: 0,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const { data: result, error } = await supabase
        .rpc("attivita_registro_giorno", {
          p_company: companyId,
          p_day: day,
          p_person: person || null,
          p_area: area,
          p_search: search,
          p_offset: page * size,
        })
        .abortSignal(signal);
      if (error) throw error;
      return giornoSchema.parse(result);
    },
  });
  if (!allowed) return null;
  const date = parseISO(day);
  function chooseDay(value: string) {
    if (value && value <= today && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const next = new URLSearchParams(params);
      next.set("giorno", value);
      setParams(next, { replace: true });
      setPage(0);
    }
  }
  function focusPerson(id: string, name: string) {
    setPerson(id);
    setPersonName(name);
    setPage(0);
    setPerPersona(false);
  }
  const reset = () => {
    setPerson("");
    setArea("");
    setText("");
    setPage(0);
  };
  const dayLabel = format(date, "EEEE d MMMM yyyy", { locale: dateFnsCampo() });
  return (
    <section aria-label={t("Registro operativo")} className="space-y-4 pb-12">
      {role === "company_admin" && <ReportRegistro companyId={companyId} />}
      <Card className="space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {t("Registro operativo")}
            </p>
            <h2 className="mt-1 text-xl font-semibold first-letter:uppercase">
              {dayLabel}
            </h2>
          </div>
          <div className="flex w-full items-center gap-1 sm:w-auto">
            <Button
              size="icon"
              variant="outline"
              aria-label={t("Giorno precedente")}
              onClick={() => chooseDay(format(addDays(date, -1), "yyyy-MM-dd"))}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Input
              type="date"
              aria-label={t("Data")}
              max={today}
              value={day}
              onChange={(e) => chooseDay(e.target.value)}
              className="min-w-0 flex-1 sm:w-40"
            />
            <Button
              size="icon"
              variant="outline"
              disabled={day >= today}
              aria-label={t("Giorno successivo")}
              onClick={() => chooseDay(format(addDays(date, 1), "yyyy-MM-dd"))}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
            <Button variant="outline" onClick={() => chooseDay(today)}>
              {t("Oggi")}
            </Button>
          </div>
        </div>
        <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_1.5fr_auto]">
          <select
            className={selectStyle}
            aria-label={t("Persona")}
            value={person}
            onChange={(e) => {
              setPerson(e.target.value);
              setPersonName(e.target.selectedOptions[0].text);
              setPage(0);
            }}
          >
            <option value="">{t("Tutte le persone")}</option>
            {person && !data?.persone.some((p) => p.id === person) && (
              <option value={person}>{personName}</option>
            )}
            {data?.persone.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome || t("Nome non disponibile")}
              </option>
            ))}
          </select>
          <select
            className={selectStyle}
            aria-label={t("Modulo")}
            value={area}
            onChange={(e) => {
              setArea(e.target.value);
              setPage(0);
            }}
          >
            <option value="">{t("Tutti i moduli")}</option>
            {Object.entries(areas).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <div className="relative col-span-2 sm:col-span-1">
            <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              type="search"
              maxLength={100}
              className="pl-9"
              aria-label={t("Cerca")}
              placeholder={t("Cerca persona o documento")}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setPage(0);
              }}
            />
          </div>
          <Button
            className="col-span-2 gap-2 sm:col-span-1"
            variant="outline"
            disabled={isFetching}
            onClick={() => void refetch()}
          >
            <RefreshCw className="h-4 w-4" />
            {t("Aggiorna")}
          </Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex gap-1.5">
            <Button
              size="sm"
              variant={perPersona ? "outline" : "default"}
              aria-pressed={!perPersona}
              onClick={() => setPerPersona(false)}
            >
              {t("Cronologia")}
            </Button>
            <Button
              size="sm"
              variant={perPersona ? "default" : "outline"}
              aria-pressed={perPersona}
              onClick={() => setPerPersona(true)}
            >
              {t("Per persona")}
            </Button>
          </div>
          {(person || area || text) && (
            <Button variant="link" className="h-auto p-0" onClick={reset}>
              {t("Azzera filtri")}
            </Button>
          )}
        </div>
      </Card>
      {isError ? (
        <Card role="alert" className="space-y-3 p-5">
          <p>{t("Impossibile caricare il registro.")}</p>
          <Button variant="outline" onClick={() => void refetch()}>
            {t("Riprova")}
          </Button>
        </Card>
      ) : isPending || search !== text.trim() ? (
        <p role="status">{t("Caricamento…")}</p>
      ) : (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/30 px-4 py-4 sm:px-5">
            <h3 aria-live="polite" className="text-base font-semibold">
              {t("Operazioni registrate")} · {data.totale}
            </h3>
            <div className="flex flex-wrap gap-3 text-sm text-muted-foreground">
              {[
                [t("Creazioni"), data.creazioni],
                [t("Modifiche"), data.modifiche],
                [t("Eliminazioni"), data.eliminazioni],
              ].map(([label, n]) => (
                <span key={label}>
                  {label} <strong className="text-foreground">{n}</strong>
                </span>
              ))}
            </div>
          </div>
          {!data.totale && (
            <p className="p-8 text-center text-sm text-muted-foreground">
              {t("Nessuna operazione registrata per questa selezione.")}
            </p>
          )}
          {perPersona ? (
            <ul className="divide-y">
              {data.riepilogo.map((r) => {
                const who = r.persona || t("Nome non disponibile");
                return (
                  <li
                    key={r.user_id}
                    className="grid gap-3 p-4 sm:grid-cols-[minmax(10rem,1fr)_3fr] sm:p-5"
                  >
                    <button
                      onClick={() => focusPerson(r.user_id, who)}
                      className="flex items-center gap-2 self-start break-words text-left text-sm font-semibold text-primary hover:underline"
                    >
                      {who}
                      <ChevronRight className="h-4 w-4 shrink-0" />
                    </button>
                    <ul className="grid gap-3 md:grid-cols-2">
                      {r.operazioni.map((op) => {
                        const { icon: Icon, style } = azioni[op.azione];
                        const title = voceDaAzione({
                          ...op,
                          id: r.user_id,
                          created_at: day,
                        }).titolo;
                        return (
                          <li
                            key={op.tabella + op.azione}
                            className="flex items-center gap-2 text-sm"
                          >
                            <span className={"rounded-full p-1 " + style}>
                              <Icon className="h-3 w-3" />
                            </span>
                            <span className="min-w-0 break-words">
                              {t(title)}
                              {op.esempio && (
                                <span className="block text-xs text-muted-foreground">
                                  {op.esempio}
                                </span>
                              )}
                            </span>
                            {op.numero > 1 && (
                              <span className="text-muted-foreground">
                                × {op.numero}
                              </span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </li>
                );
              })}
            </ul>
          ) : (
            <ol className="divide-y">
              {data.eventi.map((e) => {
                const { icon: Icon, style } = azioni[e.azione];
                const href =
                  e.record_id &&
                  (e.tabella === "tasks" && canOpenTeam
                    ? "/azienda/attivita?tab=regia&attivita=" + e.record_id
                    : e.tabella === "orders" && canOpenOrders
                      ? "/azienda/ordini/" + e.record_id
                      : null);
                const who = e.persona || t("Nome non disponibile");
                const what = voceDaAzione(e).titolo;
                return (
                  <li
                    key={e.id}
                    className="flex items-start gap-3 px-4 py-4 sm:px-5"
                  >
                    <time
                      className="mt-1 text-sm tabular-nums text-muted-foreground"
                      dateTime={e.created_at}
                    >
                      {ora.format(new Date(e.created_at))}
                    </time>
                    <span className={"rounded-full p-2 " + style}>
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1 space-y-1 break-words text-sm">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <button
                          className="text-left font-semibold hover:underline"
                          onClick={() => focusPerson(e.user_id, who)}
                        >
                          {who}
                        </button>
                        <span className="text-muted-foreground">{t(what)}</span>
                        <span className="rounded-md bg-muted px-2 py-0.5 text-xs sm:ml-auto">
                          {areas[e.area]}
                        </span>
                      </div>
                      {href ? (
                        <Link
                          to={href}
                          className="inline-flex items-center gap-1 text-primary hover:underline"
                        >
                          {e.etichetta || t("Apri")}
                          <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                        </Link>
                      ) : (
                        <p>{e.etichetta}</p>
                      )}
                      {!!e.campi.length && (
                        <p className="text-xs text-muted-foreground">
                          {e.campi
                            .map((k) => fields[k])
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
          {!perPersona && (page > 0 || data.totale > size) && (
            <div className="flex items-center justify-between border-t p-3">
              <Button
                variant="outline"
                disabled={!page}
                onClick={() => setPage(page - 1)}
              >
                {t("Precedenti")}
              </Button>
              <span>
                {page + 1} / {Math.max(1, Math.ceil(data.totale / size))}
              </span>
              <Button
                variant="outline"
                disabled={(page + 1) * size >= data.totale}
                onClick={() => setPage(page + 1)}
              >
                {t("Successive")}
              </Button>
            </div>
          )}
        </Card>
      )}
      <p className="text-xs text-muted-foreground">
        {t(
          "Orari di Roma. Il registro mostra le operazioni salvate nei moduli collegati. Il lavoro svolto fuori dal gestionale può non comparire.",
        )}
      </p>
    </section>
  );
}
