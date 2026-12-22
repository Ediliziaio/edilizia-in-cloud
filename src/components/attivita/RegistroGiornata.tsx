import { TaskById } from "./TaskById";
import RegistroOverview from "./RegistroOverview";
import Giornata from "./Giornata";
import {useRoster} from "@/hooks/useRegistroRoster";
import { RegistryDocument } from "./TaskDocuments";
import { giornoRoma } from "@/lib/attivita/squadra";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { fileRegistro, interoRegistro } from "@/lib/attivita/reportRegistro";
import ReportRegistro from "./ReportRegistro";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { addDays, differenceInCalendarDays, format, parseISO } from "date-fns";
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
      volte: z.number().int().positive().optional(),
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
  "h-9 w-full min-w-0 rounded-md border bg-background px-3 text-sm";
const size = 40;

export default function RegistroGiornata({
  companyId,
  canOpenTeam,
  canOpenOrders,
}: {
  companyId: string;
  canOpenTeam: boolean;
  canOpenOrders: boolean;
}) {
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
  const person = z.string().uuid().safeParse(params.get("persona")).data ?? "";
  function setPerson(id: string) {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (id) next.set("persona", id);
        else next.delete("persona");
        return next;
      },
      { replace: true },
    );
  }
  const [personName, setPersonName] = useState("");
  const [area, setArea] = useState("");
  const [text, setText] = useState("");
  const perPersona = params.get("riepilogo") === "persone";
  function setPerPersona(byPerson: boolean) {
    setPage(0);
    const next = new URLSearchParams(params);
    if (byPerson) next.set("riepilogo", "persone");
    else next.delete("riepilogo");
    setParams(next, { replace: true });
  }
  const [page, setPage] = useState(0);
  const search = useDebounce(text.trim(), 250);
  const today = oggiRoma();
  const preset = params.get("periodo") ?? "1";
  const custom = preset === "custom";
  const requestedStart = params.get("inizioRegistro") ?? "";
  const earliest = format(addDays(parseISO(day), -365), "yyyy-MM-dd");
  const validStart = /^\d{4}-\d{2}-\d{2}$/.test(requestedStart) &&
    !isNaN(parseISO(requestedStart).getTime()) && requestedStart >= earliest && requestedStart <= day;
  const days = ["7", "30", "90"].includes(preset) ? Number(preset) : 1;
  const from = custom && validStart ? requestedStart : format(addDays(parseISO(day), 1 - days), "yyyy-MM-dd");
  const period = differenceInCalendarDays(parseISO(day), parseISO(from)) + 1;
  const range = period === 1 ? day : format(parseISO(from),"dd/MM/yyyy") + " – " + format(parseISO(day),"dd/MM/yyyy");
  function setPeriod(value: string, start = from) {
    const next = new URLSearchParams(params);
    next.set("periodo", value);
    if (value === "custom") next.set("inizioRegistro", start);
    else next.delete("inizioRegistro");
    setParams(next, { replace: true });
    setPage(0);
  }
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
    internal_project_id: t("Progetto"),
    order_id: t("Commessa"),
    source_id: "Documento",
    planned_start: "Inizio previsto",
  };
  const allowed =
    (role === "company_admin" || role === "company_staff") && !!user?.id;
  const roster = useRoster(companyId, allowed);
  const singleDay = !!person && period === 1 && !perPersona;
  const { data, isError, isPending, isFetching, refetch } = useQuery({
    queryKey: [
      "registro-giornata",
      companyId,
      user?.id,
      role,
      day,
      from,
      person,
      area,
      search,
      singleDay ? "giornata" : page,
    ],
    enabled: allowed,
    retry: false,
    staleTime: 0,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const load = async (offset: number) => {
        const { data: result, error } = await supabase
          .rpc(
            "attivita_registro_periodo" as never,
            {
              p_company: companyId,
              p_day: from,
              p_end: day,
              p_person: person || null,
              p_area: area,
              p_search: search,
              p_offset: offset,
            } as never,
          )
          .abortSignal(signal);
        if (error) throw error;
        return giornoSchema.parse(result);
      };
      const first = await load(singleDay ? 0 : page * size);
      if (!singleDay || first.totale <= first.eventi.length) return first;
      const eventi = await interoRegistro(person, (offset) =>
        offset === 0 ? Promise.resolve(first) : load(offset),
      );
      return { ...first, eventi };
    },
  });
  const [openedTask, setOpenedTask] = useState("");
  const [compare, setCompare] = useState(false);
  const previousStart = format(addDays(parseISO(from), -period), "yyyy-MM-dd");
  const previousEnd = format(addDays(parseISO(from), -1), "yyyy-MM-dd");
  const previous = useQuery({
    queryKey: ["registro-confronto", companyId, user?.id, role, previousStart, previousEnd, person, area, search],
    enabled: allowed && compare && !!data && !isError && !singleDay,
    retry: false,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const { data: result, error } = await supabase.rpc("attivita_registro_periodo" as never, {
        p_company: companyId, p_day: previousStart, p_end: previousEnd,
        p_person: person || null, p_area: area, p_search: search, p_offset: 0,
      } as never).abortSignal(signal);
      if (error) throw error;
      const { totale, creazioni, modifiche, eliminazioni, riepilogo } = giornoSchema.parse(result);
      return { totale, creazioni, modifiche, eliminazioni, riepilogo };
    },
  });
  const baseline = compare && !singleDay && previous.isSuccess ? previous.data : undefined;
  const [exporting, setExporting] = useState("");
  if (!allowed) return null;
  const people = Array.from(
    new Map(
      [...(roster ?? []), ...(data?.persone ?? [])].map((r) => [r.id, r]),
    ).values(),
  ).sort((a, b) => (a.nome || "").localeCompare(b.nome || ""));
  type EventRow = z.infer<typeof giornoSchema>["eventi"][number];
  const operation = (e: EventRow) =>
    t(voceDaAzione(e).titolo) + (e.volte && e.volte > 1 ? " × " + e.volte : "");
  const changes = (event: EventRow) =>
    event.campi
      .map((k) => fields[k])
      .filter(Boolean)
      .join(" · ");
  const columns = [
    t("Ora"),
    t("Persona"),
    t("Modulo"),
    t("Operazione"),
    t("Oggetto"),
    t("Campi"),
  ];
  async function download(id: string, name: string, format: "xlsx" | "pdf") {
    if (exporting) return;
    setExporting(id + format);
    try {
      const events = await interoRegistro<EventRow>(id, async (offset) => {
        const { data: result, error } = await supabase.rpc(
          "attivita_registro_periodo" as never,
          {
            p_company: companyId,
            p_day: from,
            p_end: day,
            p_person: id,
            p_area: area,
            p_search: search,
            p_offset: offset,
          } as never,
        );
        if (error) throw error;
        return giornoSchema.parse(result);
      });
      const file = await fileRegistro(
        format,
        t("Registro") + " · " + name,
        [
          range,
          t("Operazioni registrate") + " · " + events.length,
          areas[area],
          search,
        ]
          .filter(Boolean)
          .join("   /   "),
        [t("Data"), ...columns],
        events.map((e) => [
          giornoRoma(new Date(e.created_at)),
          ora.format(new Date(e.created_at)),
          e.persona || name,
          areas[e.area] || e.area,
          operation(e),
          e.etichetta || "",
          changes(e),
        ]),
      );
      const link = document.createElement("a");
      link.href = URL.createObjectURL(file);
      link.download =
        "Registro-" +
        name.replace(/[^\p{L}\d-]+/gu, "-") +
        "-" +
        (period === 1 ? day : from + "_" + day) +
        "." +
        format;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch {
      toast.error(t("Download non riuscito"));
    } finally {
      setExporting("");
    }
  }
  function report(id: string, name: string) {
    return (
      <span className="inline-flex gap-1">
        {(["xlsx", "pdf"] as const).map((format) => {
          const label = format === "xlsx" ? "Excel" : "PDF";
          return (
            <Button
              key={format}
              size="sm"
              variant="outline"
              className="h-7 px-2 gap-1 text-xs"
              aria-label={t("Scarica") + " " + label + " · " + name}
              disabled={!!exporting || isFetching || search !== text.trim()}
              onClick={() => void download(id, name, format)}
            >
              <Download className="size-3.5" />
              {exporting === id + format ? "…" : label}
            </Button>
          );
        })}
      </span>
    );
  }
  const date = parseISO(day);
  function chooseDay(value: string) {
    if (value && value <= today && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const next = new URLSearchParams(params);
      next.set("giorno", value);
      if (custom) {
        const min = format(addDays(parseISO(value), -365), "yyyy-MM-dd");
        next.set("inizioRegistro", from > value ? value : from < min ? min : from);
      }
      setParams(next, { replace: true });
      setPage(0);
    }
  }
  function focusPerson(id: string, name: string) {
    const next = new URLSearchParams(params);
    next.set("persona", id);
    next.delete("riepilogo");
    setParams(next, { replace: true });
    setPersonName(name);
    setPage(0);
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
      <Card className="space-y-2.5 p-3 sm:px-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {t("Registro operativo")}
            </p>
            <h2 className="mt-1 text-base font-semibold first-letter:uppercase">
              {period === 1 ? dayLabel : range}
            </h2>
          </div>
          <div role="group" aria-label={t("Periodo")} className="flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg bg-muted p-1">
            {([["1","Giorno"],["7","7 giorni"],["30","30 giorni"],["90","90 giorni"],["custom","Personalizzato"]] as const)
              .map(([value,label]) => <button key={value} type="button" aria-pressed={(custom ? "custom" : String(days)) === value}
                className="min-h-8 shrink-0 rounded-md px-2.5 text-sm font-medium text-muted-foreground hover:text-foreground aria-pressed:bg-background aria-pressed:text-primary aria-pressed:shadow-sm"
                onClick={()=>setPeriod(value)}>{t(label)}</button>)}
          </div>
          <div className="flex w-full flex-wrap items-center gap-1 sm:w-auto">
            {custom && <>
              <label className="flex items-center gap-2 text-sm">{t("Dal")}
                <Input type="date" min={earliest} max={day} value={from} className="w-40"
                  onChange={e => {
                    const value = e.currentTarget.value;
                    if (value && e.currentTarget.validity.valid) setPeriod("custom", value);
                  }} />
              </label>
              <span className="text-sm">{t("Al")}</span>
            </>}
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
              aria-label={custom ? t("Al") : t("Data")}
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
            {person && !people.some((p) => p.id === person) && (
              <option value={person}>{personName || t("Persona")}</option>
            )}
            {people.map((p) => (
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
            onClick={() => { void refetch(); if (compare && !singleDay) void previous.refetch(); }}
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
      {singleDay && data && !isError && search === text.trim() && (
        <Giornata
          key={[person, day, search, area].join(":")}
          company={companyId}
          day={day}
          person={person}
          name={
            people.find((x) => x.id === person)?.nome || personName || "utente"
          }
          partial={false}
          events={data.eventi.map((e) => ({
            id: e.id,
            created_at: e.created_at,
            label: [operation(e), e.etichetta, changes(e)]
              .filter(Boolean)
              .join(" · "),
          }))}
        />
      )}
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
          <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/30 px-4 py-2.5">
            <h3 aria-live="polite" className="text-base font-semibold">
              {t("Operazioni registrate")} · {data.totale}
            </h3>
            <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
              {person &&
                !!data.totale &&
                report(
                  person,
                  data.persone.find((p) => p.id === person)?.nome ||
                    personName ||
                    t("Persona"),
                )}
              {!singleDay && <Button size="sm" variant={compare ? "secondary" : "outline"} aria-expanded={compare}
                onClick={() => setCompare(value => !value)}>{t("Confronta")} · {t("Periodo precedente")}</Button>}
            </div>
          </div>
          <div className="border-b px-4 py-3">
            {compare && !singleDay && <div aria-live="polite" className="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {t("Periodo precedente")} · <span>{format(parseISO(previousStart),"dd/MM/yyyy")} – {format(parseISO(previousEnd),"dd/MM/yyyy")}</span>
              {previous.isError ? <button type="button" className="text-destructive underline" onClick={()=>void previous.refetch()}>{t("Riprova")}</button> :
                previous.isFetching ? t("Caricamento…") : null}
            </div>}
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
              {([["totale","Totale","bg-primary"],["creazioni","Creazioni","bg-teal-600"],["modifiche","Modifiche","bg-amber-500"],["eliminazioni","Eliminazioni","bg-rose-500"]] as const).map(([field,label,tone])=>{
                const count = data[field];
                const before = compare && !singleDay && previous.isSuccess ? previous.data[field] : null;
                const delta = count - (before ?? 0);
                return <section key={field} aria-label={t(label)} className="min-w-0 rounded-lg border px-3 py-2">
                  <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                    <span className={"size-2 rounded-full "+tone}/>{t(label)}
                  </div>
                  <div className="mt-1 flex flex-wrap items-baseline justify-between gap-1 tabular-nums">
                    <strong className="text-xl">{count}</strong>
                    {before !== null ? <span className="text-xs text-muted-foreground">
                      <span className="sr-only">{t("Periodo precedente")}</span>{before} · <span className="sr-only">{t("Variazione")}</span>{delta>0?"+":""}{delta}
                      {before>0 && " ("+(delta>0?"+":"")+Math.round(100*delta/before)+"%)"}
                    </span> : field !== "totale" && data.totale>0 && <span className="text-xs text-muted-foreground">{Math.round(100*count/data.totale)}%</span>}
                  </div>
                </section>;
              })}
            </div>
          </div>
          {!!(data.totale || baseline?.totale) && !perPersona && (
            <RegistroOverview previous={baseline && { summary: baseline.riepilogo, from: previousStart, day: previousEnd }}
              summary={data.riepilogo} areas={areas} from={from} day={day}
              area={area} person={person}
              onArea={id => { setArea(id); setPage(0); }}
              onPerson={(id, name) => { setPerson(id); setPersonName(name); setPage(0); }} />
          )}
          {!data.totale && (
            <p className="p-8 text-center text-sm text-muted-foreground">
              {t("Nessuna operazione registrata per questa selezione.")}
            </p>
          )}
          {!!data.totale && (
            <div className="max-h-[65vh] overflow-auto">
              <table className="w-full whitespace-nowrap text-left text-[13px] [&_td]:px-3 [&_td]:py-2 [&_th]:px-3 [&_th]:py-2">
                <thead className="sticky top-0 z-10 border-y bg-muted text-[11px] uppercase tracking-wide text-muted-foreground">
                  <tr>
                    {(perPersona
                      ? [
                          t("Persona"),
                          t("Operazioni"),
                          t("Creazioni"),
                          t("Modifiche"),
                          t("Eliminazioni"),
                          t("Dettagli"),
                          t("Scarica"),
                        ]
                      : columns
                    ).map((c) => (
                      <th key={c}>{c}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {perPersona
                    ? data.riepilogo.map((r) => {
                        const name = r.persona || t("Nome non disponibile");
                        const counts = (action?: string) =>
                          r.operazioni.reduce(
                            (n, o) =>
                              n +
                              (!action || action === o.azione ? o.numero : 0),
                            0,
                          );
                        const details = r.operazioni
                          .map(
                            (o) =>
                              t(
                                voceDaAzione({
                                  ...o,
                                  id: r.user_id,
                                  created_at: day,
                                }).titolo,
                              ) +
                              (o.numero > 1
                                ? " × " + o.numero
                                : o.esempio
                                  ? " · " + o.esempio
                                  : ""),
                          )
                          .join("  /  ");
                        return (
                          <tr key={r.user_id} className="hover:bg-muted/40">
                            <td className="sticky left-0 bg-background">
                              <button
                                className="font-semibold text-primary hover:underline"
                                onClick={() => focusPerson(r.user_id, name)}
                              >
                                {name}
                              </button>
                            </td>
                            <td className="font-semibold">{counts()}</td>
                            <td className="text-emerald-700">
                              {counts("insert")}
                            </td>
                            <td className="text-blue-700">
                              {counts("update")}
                            </td>
                            <td>{counts("delete")}</td>
                            <td
                              className="max-w-[32vw] truncate text-muted-foreground"
                              title={details}
                            >
                              <button
                                onClick={() => focusPerson(r.user_id, name)}
                                className="block max-w-full truncate hover:underline"
                              >
                                {details}
                              </button>
                            </td>
                            <td>{report(r.user_id, name)}</td>
                          </tr>
                        );
                      })
                    : (singleDay
                        ? data.eventi.slice(page * size, (page + 1) * size)
                        : data.eventi
                      ).map((e) => {
                        const { icon: Icon, style } = azioni[e.azione];
                        const projectView = canOpenTeam ? "/azienda/attivita?tab=regia&vista=progetti" : "/azienda/attivita?vista=progetti";
                        const href =
                          e.record_id &&
                          (e.tabella === "task_projects"
                            ? projectView + "&progetto=internal:" +
                              e.record_id
                            : [
                                  "task_comments",
                                  "task_checklist_items",
                                  "task_attachments",
                                ].includes(e.tabella)
                              ? projectView + "&commenti=" +
                                e.record_id
                              : e.tabella === "orders" && canOpenOrders
                                  ? "/azienda/ordini/" + e.record_id
                                  : null);
                        const who = e.persona || t("Nome non disponibile");
                        return (
                          <tr key={e.id} className="hover:bg-muted/40">
                            <td className="tabular-nums text-muted-foreground">
                              <time dateTime={e.created_at}>
                                {period > 1 &&
                                  format(
                                    parseISO(
                                      giornoRoma(new Date(e.created_at)),
                                    ),
                                    "dd/MM",
                                  ) + " · "}
                                {ora.format(new Date(e.created_at))}
                              </time>
                            </td>
                            <td className="sticky left-0 bg-background">
                              <button
                                className="font-semibold hover:text-primary hover:underline"
                                onClick={() => focusPerson(e.user_id, who)}
                              >
                                {who}
                              </button>
                            </td>
                            <td className="text-muted-foreground">
                              <button type="button" className="hover:text-primary hover:underline" aria-pressed={area === e.area}
                                onClick={()=>{setArea(area === e.area ? "" : e.area); setPage(0);}}>
                                {areas[e.area] ?? e.area}
                              </button>
                            </td>
                            <td>
                              <span
                                className={
                                  "inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium " +
                                  style
                                }
                              >
                                <Icon className="size-3" />
                                {operation(e)}
                              </span>
                            </td>
                            <td
                              className="max-w-[32rem] truncate"
                              title={e.etichetta || ""}
                            >
                              {e.tabella === "tasks" && e.record_id && canOpenTeam && e.azione !== "delete" ? (
                                <button type="button" className="max-w-full truncate text-start text-primary hover:underline"
                                  onClick={()=>setOpenedTask(e.record_id!)}>
                                  {e.etichetta || t("Apri")}
                                </button>
                              ) : href && e.azione !== "delete" ? (
                                <Link
                                  to={href}
                                  className="text-primary hover:underline"
                                >
                                  {e.etichetta || t("Apri")}
                                  <ArrowUpRight className="ml-1 inline size-3" />
                                </Link>
                              ) : e.record_id && e.azione !== "delete" ? (
                                <RegistryDocument
                                  company={companyId}
                                  kind={e.tabella}
                                  id={e.record_id}
                                  label={e.etichetta || "—"}
                                />
                              ) : (
                                e.etichetta || "—"
                              )}
                            </td>
                            <td
                              className="max-w-60 truncate text-xs text-muted-foreground"
                              title={changes(e)}
                            >
                              {changes(e) || "—"}
                            </td>
                          </tr>
                        );
                      })}
                </tbody>
              </table>
            </div>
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
      {openedTask && canOpenTeam && !isError && <TaskById id={openedTask} key={openedTask} company={companyId} close={()=>setOpenedTask("")}/>}
      {role === "company_admin" && <ReportRegistro companyId={companyId} />}
    </section>
  );
}
