import { UniformSelect } from "@/components/ui/uniform-select";
import {inizioMese} from "./dateCalendario";
import { useCruscottoProgrammazione } from "@/hooks/useCruscottoProgrammazione";
import { oreCruscotto } from "@/lib/programmazione/cruscotto";
import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight, CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  avvisi,
  spostaGiorno,
  type Giornata,
  type PersonaGiorno,
  type SquadraGiorno,
} from "@/lib/programmazione/giornata";
import {
  righeGiornatePeriodo,
  type RigaPeriodo,
  type OperazionePeriodo,
} from "@/lib/programmazione/periodo";

export type Trasferimento = {
  azione: "trasferisci";
  persona: string;
  arrivo: RigaPeriodo;
};
type Lettura = {
  giorno: string;
  giornata: Giornata | null;
  versione: number;
  caricamento: boolean;
  errore: unknown;
};
const data = (g: string) => new Date(g + "T12:00:00Z");
const breve = (g: string) =>
  data(g).toLocaleDateString("it-IT", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
const giorni = ["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"];
function Disponibilita({
  companyId,
  id,
  dal,
  al,
}: {
  companyId: string | null;
  id: string;
  dal: string;
  al: string;
}) {
  const q = useCruscottoProgrammazione(companyId, dal, al, { persona_id: id });
  if (q.isFetching || q.isPending)
    return <p role="status">Verifica disponibilità…</p>;
  const p = q.data?.persone.find((x) => x.id === id);
  if (q.isError || !p || !q.data?.hr_visibile)
    return <p>Disponibilità HR non consultabile.</p>;
  return (
    <div className="space-y-2 rounded-lg bg-slate-50 p-3 text-sm">
      <strong>
        {p.nome} · {oreCruscotto(p.ore_previste)} pianificate
      </strong>
      <p>
        {p.interventi_senza_orario || p.disponibilita_ore == null
          ? "Disponibilità da verificare"
          : p.disponibilita_ore < 0
            ? oreCruscotto(-p.disponibilita_ore) + " oltre la capacità"
            : oreCruscotto(p.disponibilita_ore) + " residue"}{" "}
        · {oreCruscotto(p.capacita_ore)} di capacità nel periodo
      </p>
      <div className="flex flex-wrap gap-2">
        {p.giorni?.map((d) => (
          <span
            key={d.giorno}
            className={cn(
              "rounded-md border bg-white p-2 text-xs",
              d.capacita === 0 && "text-amber-900",
              d.capacita != null &&
                (d.previste ?? 0) > d.capacita &&
                "border-red-300 text-red-800",
            )}
          >
            {breve(d.giorno)} ·{" "}
            {d.capacita === 0
              ? "Non disponibile"
              : d.capacita == null
                ? "Da verificare"
                : oreCruscotto(d.previste) + " su " + oreCruscotto(d.capacita)}
          </span>
        ))}
      </div>
      <p className="text-xs">
        La capacità HR considera riposi e assenze registrate. Le date senza dati
        richiedono verifica.
      </p>
    </div>
  );
}
export function CalendarioOperativo(p: {
  modo: "settimana" | "mese";
  giorni: Lettura[];
  oggi: string;
  companyId: string | null;
  persone: PersonaGiorno[];
  squadre: Map<string, SquadraGiorno>;
  modifica: boolean;
  occupato: boolean;
  cambia: (d: string) => void;
  apri: (d: string) => void;
  prepara: (r: RigaPeriodo[], op: OperazionePeriodo | Trasferimento) => void;
}) {
  const [vista, gruppo] = useState<"cantieri" | "squadre" | "persone">(
    "cantieri",
  );
  const [profilo, vedi] = useState("");
  const [testo, cerca] = useState("");
  const [scoperti, filtra] = useState(false);
  const [scelta, scegli] = useState<RigaPeriodo>();
  const [persona, seleziona] = useState("");
  const [copia, duplica] = useState(false);
  const mese = p.modo === "mese";
  const dal = p.giorni[0].giorno,
    al = p.giorni[p.giorni.length - 1].giorno;
  const cambia = (n: number) =>
    p.cambia(mese ? inizioMese(dal, n) : spostaGiorno(dal, n * 7));
  const nomi = new Map(
    p.persone.map((x) => [x.id, (x.nome + " " + x.cognome).trim()]),
  );
  const senza = (r: RigaPeriodo) =>
    !r.intervento.persone.length && !r.intervento.esterni?.length;
  const affidabili = p.giorni.filter((g) => !g.errore && !g.caricamento);
  const tutte = righeGiornatePeriodo(affidabili);
  const righe = tutte.filter(
    (r) =>
      (!scoperti || senza(r)) &&
      [
        r.intervento.titolo,
        r.intervento.codice,
        ...r.intervento.persone.flatMap((id) => [
          nomi.get(id),
          p.squadre.get(id)?.nome,
        ]),
      ]
        .join(" ")
        .toLowerCase()
        .includes(testo.trim().toLowerCase()),
  );
  const selezionata =
    scelta &&
    righe.find(
      (r) => r.chiave === scelta.chiave && scelta.versione === r.versione,
    );
  const attivo =
    p.modifica && !p.occupato && affidabili.length === p.giorni.length;
  const drag = useRef<{ riga: RigaPeriodo; copia: boolean } | null>(null);
  function rilascia(d: string) {
    const selezione = drag.current;
    drag.current = null;
    if (!attivo || !selezione || selezione.riga.giorno === d) return;
    const r = righe.find(
      (x) =>
        x.chiave === selezione.riga.chiave &&
        x.versione === selezione.riga.versione,
    );
    if (!r) return;
    p.prepara(
      [r],
      selezione.copia
        ? {
            azione: "ripeti",
            dal: d,
            al: d,
            giorniSettimana: [data(d).getUTCDay()],
          }
        : { azione: "sposta", destinazione: d },
    );
  }
  const destinazione = (d: string, r?: RigaPeriodo) => {
    if (!attivo || !selezionata) return;
    if (persona) {
      if (!r || r.chiave === selezionata.chiave) return;
      p.prepara([selezionata], { azione: "trasferisci", persona, arrivo: r });
    } else if (d !== selezionata.giorno)
      p.prepara(
        [selezionata],
        copia
          ? {
              azione: "ripeti",
              dal: d,
              al: d,
              giorniSettimana: [data(d).getUTCDay()],
            }
          : { azione: "sposta", destinazione: d },
      );
  };

  const gruppi = new Map<
    string,
    { nome: string; celle: Map<string, RigaPeriodo[]> }
  >();
  function inserisci(id: string, nome: string, r?: RigaPeriodo) {
    const voce = gruppi.get(id) ?? {
      nome,
      celle: new Map<string, RigaPeriodo[]>(),
    };
    if (r) {
      const arr = voce.celle.get(r.giorno) ?? [];
      arr.push(r);
      voce.celle.set(r.giorno, arr);
    }
    gruppi.set(id, voce);
  }
  if (vista === "persone" && !testo && !scoperti)
    for (const x of p.persone)
      if (x.ruolo !== "altro") inserisci(x.id, nomi.get(x.id)!);
  for (const r of righe) {
    const i = r.intervento;
    if (mese) continue;
    if (vista === "cantieri") inserisci(i.orderId ?? i.id, i.titolo, r);
    else if (vista === "persone")
      for (const id of i.persone)
        inserisci(id, nomi.get(id) ?? "Persona non disponibile", r);
    else {
      const squadre = new Set(i.persone.map((id) => p.squadre.get(id)));
      for (const s of squadre)
        inserisci(s?.id ?? "liberi", s?.nome ?? "Senza squadra", r);
    }
    if (vista !== "cantieri" && !i.persone.length)
      inserisci(
        senza(r) ? "vuoto" : "esterni",
        senza(r) ? "Da assegnare" : "Esterni",
        r,
      );
  }
  const conflitti = new Set<string>();
  for (const g of affidabili)
    if (g.giornata)
      for (const a of avvisi(g.giornata, new Set()))
        if ("interventi" in a)
          for (const id of a.interventi) conflitti.add(g.giorno + ":" + id);
  const intestazione = mese
    ? data(dal).toLocaleDateString("it-IT", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      })
    : breve(dal) + " – " + breve(al) + " " + al.slice(0, 4);
  const celle = "grid grid-cols-7 gap-1 sm:gap-2";
  return (
    <section
      className="min-w-0 space-y-3 rounded-2xl border bg-white p-2 sm:p-4"
      aria-label={mese ? "Calendario mensile" : "Calendario settimanale"}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <Button
            size="icon"
            variant="ghost"
            aria-label="Periodo precedente"
            disabled={p.occupato}
            onClick={() => cambia(-1)}
          >
            <ChevronLeft />
          </Button>
          <h2 className="text-center font-semibold capitalize">
            {intestazione}
          </h2>
          <Button
            size="icon"
            variant="ghost"
            aria-label="Periodo successivo"
            disabled={p.occupato}
            onClick={() => cambia(1)}
          >
            <ChevronRight />
          </Button>
        </div>
        <Button
          variant="outline"
          disabled={p.occupato}
          onClick={() => p.cambia(p.oggi)}
        >
          <CalendarDays className="mr-2" />
          Oggi
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {!mese && (
          <UniformSelect
            aria-label="Righe della settimana"
            className="min-h-11 rounded-lg border px-3"
            value={vista}
            onChange={(e) => gruppo(e.target.value as typeof vista)}
          >
            <option value="cantieri">Cantieri</option>
            <option value="squadre">Squadre</option>
            <option value="persone">Persone</option>
          </UniformSelect>
        )}
        <input
          className="min-h-11 min-w-0 flex-1 rounded-lg border px-3 max-sm:order-last max-sm:basis-full"
          type="search"
          aria-label="Cerca nel calendario"
          placeholder="Cantiere, persona o squadra"
          value={testo}
          onChange={(e) => cerca(e.target.value)}
        />
        <button
          className="min-h-11 rounded-lg border px-3 aria-pressed:bg-amber-100"
          aria-pressed={scoperti}
          onClick={() => filtra(!scoperti)}
        >
          Solo da assegnare
        </button>
      </div>
      <details
        className="rounded-lg border px-3 text-sm"
        onToggle={(e) => {
          if (!e.currentTarget.open) vedi("");
        }}
      >
        <summary className="cursor-pointer py-3 font-medium">
          Ore e disponibilità per persona
        </summary>
        <UniformSelect
          aria-label="Verifica disponibilità"
          value={profilo}
          onChange={(e) => vedi(e.target.value)}
          className="mb-2 min-h-11 max-w-full rounded-lg border p-2"
        >
          <option value="">Scegli una persona</option>
          {p.persone
            .filter((x) => x.ruolo !== "altro")
            .map((x) => (
              <option key={x.id} value={x.id}>
                {nomi.get(x.id)}
              </option>
            ))}
        </UniformSelect>
        {profilo &&
          nomi.has(profilo) &&
          affidabili.length === p.giorni.length && (
            <Disponibilita
              key={profilo}
              companyId={p.companyId}
              id={profilo}
              dal={dal}
              al={al}
            />
          )}
      </details>
      <p className="text-xs text-slate-600">
        {righe.length} attività salvate · {righe.filter(senza).length} da
        assegnare · {new Set(righe.flatMap((r) => r.intervento.persone)).size}{" "}
        persone · {conflitti.size} attività sovrapposte nel periodo
      </p>
      {p.giorni.some((g) => g.errore) && (
        <p role="alert">
          Alcune giornate non sono disponibili. Ricarica prima di modificare.
        </p>
      )}
      {p.giorni.some((g) => g.caricamento) && (
        <p role="status">Aggiornamento delle giornate…</p>
      )}
      {mese ? (
        <div className={celle}>
          {giorni.map((x) => (
            <div
              key={x}
              className="text-center text-xs font-medium text-slate-500"
            >
              {x}
            </div>
          ))}
          {p.giorni.map((g, k) => {
            const lista = righe.filter((r) => r.giorno === g.giorno),
              mancanti = lista.filter(senza).length;
            return (
              <button
                key={g.giorno}
                style={
                  k === 0
                    ? {
                        gridColumnStart:
                          ((data(g.giorno).getUTCDay() + 6) % 7) + 1,
                      }
                    : undefined
                }
                className={cn(
                  "min-h-16 rounded-lg border p-1 text-center text-sm hover:border-blue-500 sm:min-h-24 sm:p-2 sm:text-left",
                  mancanti
                    ? "border-amber-300 bg-amber-50"
                    : lista.length
                      ? "bg-blue-50"
                      : "bg-slate-50",
                  g.giorno === p.oggi && "ring-2 ring-blue-600",
                )}
                aria-label={
                  breve(g.giorno) +
                  ", " +
                  lista.length +
                  " attività, " +
                  mancanti +
                  " da assegnare"
                }
                disabled={!!g.errore || g.caricamento || p.occupato}
                onClick={() => p.apri(g.giorno)}
              >
                <strong>{Number(g.giorno.slice(-2))}</strong>
                <span className="block text-xs">
                  {g.errore ? "!" : g.caricamento ? "…" : lista.length || "–"}
                  <span className="hidden sm:inline">
                    {lista.length ? " attività" : ""}
                  </span>
                </span>
                {!!mancanti && (
                  <span className="block text-xs font-medium text-amber-900">
                    ! {mancanti}
                    <span className="hidden lg:inline"> da assegnare</span>
                  </span>
                )}
              </button>
            );
          })}
        </div>
      ) : (
        <>
          {selezionata && attivo ? (
            <div className="sticky top-1 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm">
              <strong>
                {selezionata.intervento.titolo} · {breve(selezionata.giorno)}
              </strong>
              <UniformSelect
                aria-label="Cosa spostare"
                className="min-h-11 max-w-full rounded-lg border p-2"
                value={persona}
                onChange={(e) => seleziona(e.target.value)}
              >
                <option value="">Intera attività</option>
                {selezionata.intervento.persone.map((id) => (
                  <option key={id} value={id}>
                    {nomi.get(id) ?? "Persona non disponibile"}
                  </option>
                ))}
              </UniformSelect>
              {!persona && (
                <label>
                  <input
                    type="checkbox"
                    checked={copia}
                    onChange={(e) => duplica(e.target.checked)}
                  />{" "}
                  Copia
                </label>
              )}
              <span>
                {persona
                  ? "Scegli l’attività di destinazione."
                  : "Scegli il giorno di destinazione."}
              </span>
              <Button variant="outline" onClick={() => scegli(undefined)}>
                Annulla scelta
              </Button>
            </div>
          ) : (
            <p className="text-xs text-slate-600">
              {p.modifica
                ? "Tocca una scheda per spostare una persona o copiare il lavoro. Puoi anche trascinare la scheda su un altro giorno. "
                : ""}
              Apri una data per vedere la giornata.
            </p>
          )}
          <div className="space-y-2">
            <div className="grid gap-1 lg:grid-cols-[10rem_minmax(0,1fr)]">
              <div className="hidden lg:block" />
              <div className={celle}>
                {p.giorni.map((g, k) => (
                  <button
                    key={g.giorno}
                    disabled={!!g.errore || g.caricamento || p.occupato}
                    onClick={() =>
                      selezionata && !persona
                        ? destinazione(g.giorno)
                        : p.apri(g.giorno)
                    }
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (
                        e.dataTransfer.getData(
                          "application/x-programmazione",
                        ) === "scheda"
                      )
                        rilascia(g.giorno);
                    }}
                    className={cn(
                      "min-h-12 rounded-lg text-xs font-semibold",
                      g.giorno === p.oggi
                        ? "bg-blue-700 text-white"
                        : "bg-slate-100",
                      selezionata && !persona && "ring-1 ring-blue-400",
                    )}
                  >
                    {giorni[k]}{" "}
                    <span className="block">{g.giorno.slice(-2)}</span>
                  </button>
                ))}
              </div>
            </div>
            {[...gruppi].map(([id, row]) => {
              let min = 0,
                senzaOra = false;
              for (const lista of row.celle.values())
                for (const { intervento: i } of lista) {
                  const minuti = (t: string) =>
                    Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
                  if (i.inizio && i.fine)
                    min += Math.max(0, minuti(i.fine) - minuti(i.inizio));
                  else senzaOra = true;
                }
              return (
                <div
                  key={id}
                  className="grid gap-1 border-t pt-2 lg:grid-cols-[10rem_minmax(0,1fr)]"
                >
                  <div className="text-sm font-semibold [overflow-wrap:anywhere]">
                    {row.nome}
                    {vista === "persone" && (
                      <span className="ml-1 block text-xs font-normal text-slate-500">
                        {(min / 60).toLocaleString("it-IT", {
                          maximumFractionDigits: 2,
                        })}{" "}
                        h {senzaOra ? "· orari incompleti" : ""}
                      </span>
                    )}
                  </div>
                  <div className={celle}>
                    {p.giorni.map((g) => (
                      <div
                        key={g.giorno}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (
                            e.dataTransfer.getData(
                              "application/x-programmazione",
                            ) === "scheda"
                          )
                            rilascia(g.giorno);
                        }}
                        className="min-h-12 min-w-0 space-y-1 rounded-lg bg-slate-50"
                      >
                        {g.errore
                          ? "!"
                          : g.caricamento
                            ? "…"
                            : row.celle.get(g.giorno)?.map((r) => (
                                <button
                                  key={r.chiave}
                                  draggable={attivo}
                                  onDragEnd={() => {
                                    drag.current = null;
                                  }}
                                  onDragStart={(e) => {
                                    e.dataTransfer.setData(
                                      "application/x-programmazione",
                                      "scheda",
                                    );
                                    drag.current = { riga: r, copia: e.altKey };
                                  }}
                                  aria-label={
                                    r.intervento.titolo +
                                    " " +
                                    r.giorno +
                                    " " +
                                    (r.intervento.inizio ?? "")
                                  }
                                  aria-pressed={
                                    selezionata?.chiave === r.chiave
                                  }
                                  disabled={p.occupato}
                                  onClick={() => {
                                    if (!attivo) {
                                      p.apri(r.giorno);
                                      return;
                                    }
                                    if (selezionata && persona)
                                      destinazione(r.giorno, r);
                                    else {
                                      scegli(r);
                                      seleziona("");
                                      duplica(false);
                                    }
                                  }}
                                  className={cn(
                                    "block min-h-12 w-full rounded-lg border px-0.5 py-2 text-center text-xs aria-pressed:ring-2 aria-pressed:ring-blue-600 lg:px-2 lg:text-left",
                                    conflitti.has(r.chiave)
                                      ? "border-rose-200 bg-rose-50 text-rose-900"
                                      : senza(r)
                                        ? "border-amber-300 bg-amber-50 text-amber-900"
                                        : "border-blue-100 bg-blue-50 text-blue-900",
                                  )}
                                >
                                  <span className="block font-medium">
                                    {r.intervento.inizio?.slice(0, 5) ?? "•"}
                                  </span>
                                  <span className="hidden truncate lg:block">
                                    {r.intervento.titolo}
                                  </span>
                                  <span className="block truncate">
                                    {senza(r)
                                      ? "!"
                                      : r.intervento.persone.length || "Est."}
                                    <span className="hidden lg:inline">
                                      {" "}
                                      {senza(r)
                                        ? "Da assegnare"
                                        : r.intervento.persone
                                            .map(
                                              (x) => nomi.get(x)?.split(" ")[0],
                                            )
                                            .join(", ")}
                                    </span>
                                  </span>
                                </button>
                              ))}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
            {!gruppi.size && (
              <p className="py-4 text-sm">
                Nessuna attività nei giorni e nei filtri visibili.
              </p>
            )}
          </div>
        </>
      )}
    </section>
  );
}
