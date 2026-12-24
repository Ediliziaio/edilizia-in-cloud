import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Plus, Trash2, Wrench } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { withAbortableClientTimeout } from "@/lib/query-timeout";

type Stato = "da_fare" | "in_corso" | "completata";
type Fase = {
  id: string;
  parent_id: string | null;
  nome: string;
  stato: Stato;
  assigned_to: string | null;
  squadra_id: string | null;
  dal: string | null;
  al: string | null;
  posizione: number;
  versione: number;
};
type Staff = {
  id: string;
  first_name: string | null;
  last_name: string | null;
};
type Squadra = { id: string; name: string };
type Props = {
  companyId: string;
  canEdit: boolean;
  staff: Staff[];
  squadre: Squadra[];
  onTask?: (
    nome: string,
    utente: string | null,
    scadenza: string | null,
  ) => void;
  onReports?: () => void;
  puoVedereProgrammazione?: boolean;
} & (
  | { ticketId: string; impiantoId?: never }
  | { impiantoId: string; ticketId?: never }
);
// I tipi saranno generati dopo l'applicazione della migrazione.
const db = supabase as any;
const STATI: { id: Stato; nome: string }[] = [
  { id: "da_fare", nome: "Da fare" },
  { id: "in_corso", nome: "In corso" },
  { id: "completata", nome: "Completata" },
];

export function LavorazioniAssistenza({
  ticketId,
  impiantoId,
  companyId,
  canEdit,
  staff,
  squadre,
  onTask,
  onReports,
  puoVedereProgrammazione = false,
}: Props) {
  const qc = useQueryClient();
  const tabella = impiantoId
    ? "manutenzione_lavorazioni"
    : "assistenza_lavorazioni";
  const campo = impiantoId ? "impianto_id" : "ticket_id";
  const riferimentoId = impiantoId ?? ticketId;
  const chiave = [
    impiantoId ? "manutenzione-lavorazioni" : "assistenza-lavorazioni",
    companyId,
    riferimentoId,
  ];
  const [aperti, setAperti] = useState<string[]>([]);
  const [modello, scegli] = useState("");
  const [filtriAperti, mostraFiltri] = useState(false);
  const annullaModello = () => {
    scegli("");
    scrivi("");
    assegna("");
    dal("");
    al("");
  };
  const [righe, scrivi] = useState("");
  const [chi, assegna] = useState("");
  const [inizio, dal] = useState("");
  const [fine, al] = useState("");
  const modelli = {
    Riparazione: [
      "Diagnosi",
      "Preparazione materiali",
      "Riparazione",
      "Collaudo",
    ],
    "Manutenzione periodica": [
      "Controllo iniziale",
      "Pulizia e regolazione",
      "Verifica funzionale",
      "Rapporto di manutenzione",
    ],
    Sopralluogo: [
      "Verifica sul posto",
      "Rilievo misure",
      "Documentazione fotografica",
    ],
  };
  const [nuova, setNuova] = useState("");
  const [focus, setFocus] = useState<"scadute" | "libere" | "date" | null>(
    null,
  );
  const [ricerca, setRicerca] = useState("");
  const [filtroStato, setFiltroStato] = useState<"tutte" | Stato>("tutte");
  const [sotto, setSotto] = useState<Record<string, string>>({});
  const [daEliminare, setDaEliminare] = useState<Fase | null>(null);
  const fasi = useQuery({
    queryKey: chiave,
    retry: false,
    queryFn: async ({ signal }) => {
      const { data, error } = await withAbortableClientTimeout<{
        data: Fase[] | null;
        error: { code?: string; message?: string } | null;
      }>(
        (readSignal) =>
          db
            .from(tabella)
            .select(
              "id,parent_id,nome,stato,assigned_to,squadra_id,dal,al,posizione,versione",
            )
            .eq("company_id", companyId)
            .eq(campo, riferimentoId)
            .order("posizione")
            .order("created_at")
            .abortSignal(readSignal),
        "Caricamento lavorazioni",
        8000,
        signal,
      );
      if (error) throw error;
      return (data ?? []) as Fase[];
    },
  });
  const aggiorna = () => {
    void qc.invalidateQueries({ queryKey: chiave });
    void qc.invalidateQueries({
      queryKey: ["programmazione", "fasi-assistenza", companyId],
    });
  };
  const crea = useMutation({
    mutationFn: async ({
      nome,
      parentId,
      batch = false,
    }: {
      batch?: boolean;
      nome: string;
      parentId: string | null;
    }) => {
      if (!canEdit || !nome.trim())
        throw new Error("Inserisci il nome della lavorazione.");
      const posizione =
        (fasi.data ?? [])
          .filter((f) => f.parent_id === parentId)
          .reduce((n, f) => Math.max(n, f.posizione), -1) + 1;

      const nomi = batch
        ? nome
            .split("\n")
            .map((v) => v.trim())
            .filter(Boolean)
        : [nome.trim()];
      if (batch && inizio && fine && inizio > fine)
        throw new Error("Controlla le date.");
      const visti = new Set(
        (fasi.data ?? [])
          .filter((f) => f.parent_id === parentId)
          .map((f) => f.nome.trim().toLocaleLowerCase("it")),
      );
      const [tipo, id] = chi.split(":");
      const records = nomi.map((voce, i) => {
        const k = voce.toLocaleLowerCase("it");
        if (batch && (visti.has(k) || voce.length > 200))
          throw new Error("Controlla le fasi duplicate o troppo lunghe.");
        visti.add(k);
        return {
          company_id: companyId,
          [campo]: riferimentoId,
          parent_id: parentId,
          nome: voce,
          posizione: posizione + i,
          ...(batch
            ? {
                assigned_to: tipo === "u" ? id : null,
                squadra_id: tipo === "s" ? id : null,
                dal: inizio || null,
                al: fine || null,
              }
            : {}),
        };
      });
      const { data, error } = await db
        .from(tabella)
        .insert(records)
        .select("id");
      if (error || data?.length !== records.length)
        throw (
          error ?? new Error("Verifica le fasi salvate prima di riprovare.")
        );
      return { parentId, batch };
    },
    onSuccess: ({ parentId, batch }) => {
      if (batch) annullaModello();
      setRicerca("");
      setFiltroStato("tutte");
      setFocus(null);
      if (parentId) setSotto((s) => ({ ...s, [parentId]: "" }));
      else if (!batch) setNuova("");
      aggiorna();
    },
    onError: (e: Error) =>
      toast.error("Lavorazione non salvata", { description: e.message }),
  });
  const modifica = useMutation({
    mutationFn: async ({
      fase,
      patch,
    }: {
      fase: Fase;
      patch: Partial<Fase>;
    }) => {
      if (!canEdit) throw new Error("Sola lettura.");
      const { data, error } = await db
        .from(tabella)
        .update({
          ...patch,
          versione: fase.versione + 1,
          updated_at: new Date().toISOString(),
        })
        .eq("company_id", companyId)
        .eq(campo, riferimentoId)
        .eq("id", fase.id)
        .eq("versione", fase.versione)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data)
        throw new Error(
          "La lavorazione è cambiata o non è più modificabile. Ricarica e riprova.",
        );
    },
    onSuccess: aggiorna,
    onError: (e: Error) => {
      toast.error("Modifica non salvata", { description: e.message });
      aggiorna();
    },
  });
  const elimina = useMutation({
    mutationFn: async (fase: Fase) => {
      if (!canEdit) throw new Error("Sola lettura.");
      const { data, error } = await db
        .from(tabella)
        .delete()
        .eq("company_id", companyId)
        .eq(campo, riferimentoId)
        .eq("id", fase.id)
        .eq("versione", fase.versione)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data)
        throw new Error("La lavorazione è cambiata o non è più eliminabile.");
    },
    onSuccess: () => {
      setDaEliminare(null);
      aggiorna();
    },
    onError: (e: Error) => {
      toast.error("Eliminazione non riuscita", { description: e.message });
      aggiorna();
    },
  });
  if (fasi.isLoading)
    return (
      <div
        role="status"
        className="rounded-lg border p-4 text-sm text-muted-foreground"
      >
        Caricamento lavorazioni…
      </div>
    );
  if (fasi.isError) {
    const code = (fasi.error as { code?: string } | null)?.code;
    const nonInstallato =
      code === "42P01" || code === "PGRST205" || code === "PGRST204";
    return (
      <div
        role="alert"
        className="space-y-3 rounded-xl border border-allerta-200 bg-allerta-50 p-4 text-sm text-allerta-950 dark:border-allerta-500/30 dark:bg-allerta-500/10"
      >
        <p>
          {nonInstallato
            ? `Le lavorazioni per ${impiantoId ? "la manutenzione" : "l’assistenza"} non sono disponibili: il servizio dati deve essere aggiornato.`
            : "Non riesco a leggere le lavorazioni. Verifica la connessione e riprova."}
        </p>
        <Button variant="outline" size="sm" onClick={() => void fasi.refetch()}>
          Riprova
        </Button>
      </div>
    );
  }
  const tutte = fasi.data ?? [];
  const principali = tutte.filter((f) => !f.parent_id);
  // La fase con sottofasi è un contenitore: contarla insieme alle sue voci
  // raddoppierebbe il lavoro e renderebbe l'avanzamento fuorviante.
  const gruppi = new Map<string, Fase[]>();
  for (const voce of tutte)
    if (voce.parent_id) {
      const elenco = gruppi.get(voce.parent_id) ?? [];
      elenco.push(voce);
      gruppi.set(voce.parent_id, elenco);
    }
  const vociEffettive = tutte.filter((f) => !gruppi.has(f.id));
  const completate = vociEffettive.filter(
    (f) => f.stato === "completata",
  ).length;
  const avanzamento = vociEffettive.length
    ? Math.round((completate / vociEffettive.length) * 100)
    : 0;
  const testoRicerca = ricerca.trim().toLocaleLowerCase("it");
  const oggi = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Rome",
  }).format(new Date());
  const criteri = {
    scadute: (f: Fase) => f.stato !== "completata" && !!f.al && f.al < oggi,
    libere: (f: Fase) =>
      f.stato !== "completata" && !f.assigned_to && !f.squadra_id,
    date: (f: Fase) => f.stato !== "completata" && !f.dal && !f.al,
  };
  const filtri = [
    ["scadute", "Scadute"],
    ["libere", "Da assegnare"],
    ["date", "Senza date"],
  ] as const;
  const cerca = (f: Fase) => {
    if (!testoRicerca) return true;
    const persona = staff.find((p) => p.id === f.assigned_to);
    return [
      f.nome,
      persona?.first_name,
      persona?.last_name,
      squadre.find((s) => s.id === f.squadra_id)?.name,
    ]
      .filter(Boolean)
      .join(" ")
      .toLocaleLowerCase("it")
      .includes(testoRicerca);
  };
  const corrisponde = (f: Fase, padre?: Fase) =>
    (filtroStato === "tutte" || f.stato === filtroStato) &&
    (!focus || criteri[focus](f)) &&
    (cerca(f) || (padre && cerca(padre)));
  const figlieVisibili = (fase: Fase) =>
    (gruppi.get(fase.id) ?? []).filter((f) => corrisponde(f, fase));
  const visibili = principali.filter((f) =>
    gruppi.has(f.id) ? figlieVisibili(f).length > 0 : corrisponde(f),
  );
  const espandi = () => setAperti(principali.map((f) => f.id));
  const inCorso = modifica.isPending || crea.isPending || elimina.isPending;
  const assegnatario = (f: Fase) =>
    f.assigned_to
      ? `u:${f.assigned_to}`
      : f.squadra_id
        ? `s:${f.squadra_id}`
        : "";
  const sovrapposte =
    chi && (inizio || fine)
      ? vociEffettive.filter(
          (f) =>
            assegnatario(f) === chi &&
            f.stato !== "completata" &&
            (f.dal || f.al) &&
            (f.dal || f.al)! <= (fine || inizio) &&
            (f.al || f.dal)! >= (inizio || fine),
        )
      : [];
  const nomiModello = righe
    .split("\n")
    .map((v) => v.trim().toLocaleLowerCase("it"))
    .filter(Boolean);
  const duplicate = nomiModello.filter(
    (nome, i) =>
      nomiModello.indexOf(nome) !== i ||
      principali.some((f) => f.nome.trim().toLocaleLowerCase("it") === nome),
  );
  const aggiornaData = (f: Fase, campo: "dal" | "al", valore: string) => {
    const data = valore || null;
    const dal = campo === "dal" ? data : f.dal;
    const al = campo === "al" ? data : f.al;
    if (dal && al && dal > al) {
      toast.error("La fine non può precedere l'inizio.");
      return false;
    }
    if (data !== (f[campo] || null))
      modifica.mutate({ fase: f, patch: { [campo]: data } });
    return true;
  };
  const riga = (f: Fase, sottofase = false) => {
    const figlie = gruppi.get(f.id);
    return (
      <div
        key={f.id}
        className={`grid items-center gap-2 border-t px-3 py-2 sm:grid-cols-[minmax(0,1fr)_minmax(120px,160px)_minmax(125px,165px)_auto] ${sottofase ? "bg-white sm:pl-9 dark:bg-white/5" : "bg-slate-50 dark:bg-white/5"}`}
      >
        <div className="flex min-w-0 items-center gap-2">
          {!sottofase && (
            <button
              type="button"
              aria-label={`${aperti.includes(f.id) ? "Chiudi" : "Apri"} ${f.nome}`}
              aria-expanded={aperti.includes(f.id)}
              onClick={() =>
                setAperti((x) =>
                  x.includes(f.id) ? x.filter((v) => v !== f.id) : [...x, f.id],
                )
              }
            >
              {aperti.includes(f.id) ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronRight className="h-4 w-4" />
              )}
            </button>
          )}
          {sottofase && (
            <input
              type="checkbox"
              className="h-4 w-4 shrink-0"
              aria-label={"Completata · " + f.nome}
              checked={f.stato === "completata"}
              disabled={!canEdit || inCorso}
              onChange={(e) =>
                modifica.mutate({
                  fase: f,
                  patch: { stato: e.target.checked ? "completata" : "da_fare" },
                })
              }
            />
          )}
          <span
            style={{ overflowWrap: "anywhere" }}
            className={sottofase ? "text-sm" : "text-sm font-semibold"}
          >
            {f.nome}
          </span>
          {figlie && (
            <span className="ml-auto shrink-0 text-xs text-slate-500 dark:text-slate-400">
              {figlie.filter((v) => v.stato === "completata").length}/
              {figlie.length} sottofasi completate
            </span>
          )}
        </div>
        <select
          aria-label={`Chi svolge ${f.nome}`}
          value={assegnatario(f)}
          disabled={!canEdit || inCorso}
          onChange={(e) => {
            const [tipo, id] = e.target.value.split(":");
            modifica.mutate({
              fase: f,
              patch: {
                assigned_to: tipo === "u" ? id : null,
                squadra_id: tipo === "s" ? id : null,
              },
            });
          }}
          className="h-9 min-w-0 rounded-md border border-slate-200 bg-white px-2 text-sm dark:border-white/15 dark:bg-white/5"
        >
          <option value="">Da assegnare</option>
          {staff.length > 0 && (
            <optgroup label="Persone">
              {staff.map((p) => (
                <option key={p.id} value={`u:${p.id}`}>
                  {[p.first_name, p.last_name].filter(Boolean).join(" ") ||
                    "Utente"}
                </option>
              ))}
            </optgroup>
          )}
          {squadre.length > 0 && (
            <optgroup label="Squadre">
              {squadre.map((s) => (
                <option key={s.id} value={`s:${s.id}`}>
                  {s.name}
                </option>
              ))}
            </optgroup>
          )}
          {assegnatario(f) &&
            !staff.some((p) => p.id === f.assigned_to) &&
            !squadre.some((s) => s.id === f.squadra_id) && (
              <option value={assegnatario(f)}>
                Assegnazione non disponibile
              </option>
            )}
        </select>
        <select
          aria-label={`Stato ${f.nome}`}
          value={f.stato}
          disabled={!canEdit || inCorso}
          onChange={(e) =>
            modifica.mutate({
              fase: f,
              patch: { stato: e.target.value as Stato },
            })
          }
          className="h-9 rounded-md border border-slate-200 bg-white px-2 text-sm dark:border-white/15 dark:bg-white/5"
        >
          {STATI.map((st) => (
            <option key={st.id} value={st.id}>
              {st.nome}
            </option>
          ))}
        </select>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`Elimina ${f.nome}`}
          disabled={!canEdit || inCorso}
          onClick={() => setDaEliminare(f)}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-4">
          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            Dal{" "}
            <Input
              type="date"
              aria-label={`Inizio ${f.nome}`}
              key={`${f.id}-dal-${f.versione}`}
              defaultValue={f.dal || ""}
              disabled={!canEdit || inCorso}
              onBlur={(e) => {
                if (!aggiornaData(f, "dal", e.target.value))
                  e.target.value = f.dal || "";
              }}
              className="h-8 w-auto text-xs"
            />
          </label>
          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            Al{" "}
            <Input
              type="date"
              aria-label={`Fine ${f.nome}`}
              key={`${f.id}-al-${f.versione}`}
              defaultValue={f.al || ""}
              disabled={!canEdit || inCorso}
              onBlur={(e) => {
                if (!aggiornaData(f, "al", e.target.value))
                  e.target.value = f.al || "";
              }}
              className="h-8 w-auto text-xs"
            />
          </label>
          {!figlie && criteri.scadute(f) && (
            <span className="rounded-full bg-red-50 px-2 py-1 text-xs font-medium text-red-700 dark:bg-red-500/10 dark:text-red-300">
              Scaduta
            </span>
          )}
          {onTask && canEdit && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={inCorso}
              onClick={() => onTask(f.nome, f.assigned_to, f.al || f.dal)}
            >
              + Attività
            </Button>
          )}
          {f.dal && puoVedereProgrammazione && (
            <a
              className="text-xs font-medium text-blue-700 underline"
              href={`/azienda/ordini?tab=programmazione&giorno=${encodeURIComponent(f.dal)}`}
            >
              Apri Programmazione per {f.nome}
            </a>
          )}
        </div>
      </div>
    );
  };
  const estesi =
    principali.length > 6 ||
    filtriAperti ||
    !!ricerca ||
    filtroStato !== "tutte";
  const voci = righe.split("\n");
  const tuttiAperti =
    visibili.length > 0 && visibili.every((f) => aperti.includes(f.id));
  return (
    <div className="space-y-3">
      {canEdit && (
        <div className="rounded-lg border bg-background p-3 space-y-3">
          {!modello ? (
            <>
              <form
                className="flex flex-col sm:flex-row gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!inCorso && nuova.trim())
                    crea.mutate({ nome: nuova, parentId: null });
                }}
              >
                <Input
                  aria-label="Nome fase"
                  value={nuova}
                  onChange={(e) => setNuova(e.target.value)}
                  placeholder="Nuova fase, es. Sostituzione guarnizione"
                  readOnly={inCorso}
                  maxLength={200}
                />
                <Button type="submit" disabled={!nuova.trim() || inCorso}>
                  <Plus className="mr-1 h-4 w-4" /> Aggiungi fase
                </Button>
              </form>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted-foreground">
                  Oppure parti da un modello
                </span>
                {Object.entries(modelli).map(([nome, fasi]) => (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    key={nome}
                    disabled={inCorso}
                    onClick={() => {
                      scegli(nome);
                      scrivi(
                        fasi
                          .filter(
                            (v) =>
                              !principali.some(
                                (p) =>
                                  p.nome.trim().toLowerCase() ===
                                  v.toLowerCase(),
                              ),
                          )
                          .join("\n"),
                      );
                    }}
                  >
                    {nome}
                  </Button>
                ))}
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <strong className="text-sm">{modello}</strong>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={inCorso}
                  onClick={annullaModello}
                >
                  Annulla
                </Button>
              </div>
              {voci.map((v, index) => (
                <div className="flex items-center gap-2" key={index}>
                  <span className="text-xs text-muted-foreground">
                    {index + 1}
                  </span>
                  <Input
                    aria-label={"Fase " + (index + 1)}
                    value={v}
                    placeholder="Nome della fase"
                    maxLength={200}
                    disabled={inCorso}
                    onChange={(e) =>
                      scrivi(
                        voci
                          .map((r, i) => (i === index ? e.target.value : r))
                          .join("\n"),
                      )
                    }
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={"Rimuovi fase " + (index + 1)}
                    disabled={inCorso}
                    onClick={() =>
                      scrivi(voci.filter((_, i) => i !== index).join("\n"))
                    }
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              <Button
                type="button"
                variant="link"
                size="sm"
                disabled={inCorso || !voci.at(-1)?.trim()}
                onClick={() => scrivi(righe + "\n")}
              >
                + Aggiungi riga
              </Button>
              <details className="space-y-2">
                <summary className="cursor-pointer text-sm font-medium">
                  Tecnico e date per tutte le fasi · facoltativi
                </summary>
                <label className="text-sm">
                  Tecnico o squadra
                  <select
                    disabled={inCorso}
                    value={chi}
                    onChange={(e) => assegna(e.target.value)}
                    className="mt-1 block h-10 w-full rounded-md border bg-white px-2 dark:bg-white/5"
                  >
                    <option value="">Da assegnare</option>
                    {staff.map((p) => (
                      <option key={p.id} value={"u:" + p.id}>
                        {p.first_name} {p.last_name}
                      </option>
                    ))}
                    {squadre.map((p) => (
                      <option key={p.id} value={"s:" + p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="grid gap-3 text-sm sm:grid-cols-2">
                  <label>
                    Inizio previsto
                    <Input
                      disabled={inCorso}
                      type="date"
                      value={inizio}
                      onChange={(e) => dal(e.target.value)}
                    />
                  </label>
                  <label>
                    Fine prevista
                    <Input
                      disabled={inCorso}
                      type="date"
                      value={fine}
                      onChange={(e) => al(e.target.value)}
                    />
                  </label>
                </div>
                <p className="text-xs text-muted-foreground">
                  Le assegnazioni non aggiornano automaticamente la
                  Programmazione.
                </p>
              </details>{" "}
              {duplicate.length > 0 && (
                <p role="alert" className="text-sm text-red-700 dark:text-red-300">
                  Fasi già presenti o ripetute · {duplicate.join(", ")}
                </p>
              )}
              {sovrapposte.length > 0 && (
                <p
                  role="status"
                  className="rounded-md bg-allerta-50 p-2 text-sm text-allerta-900 dark:bg-allerta-500/10"
                >
                  Altre lavorazioni assegnate nelle stesse date in questa scheda
                  · {sovrapposte.map((f) => f.nome).join(", ")}
                </p>
              )}
              {fine && inizio > fine && (
                <p role="alert" className="text-sm text-red-700 dark:text-red-300">
                  La fine non può precedere l’inizio.
                </p>
              )}
              <Button
                type="button"
                disabled={
                  inCorso ||
                  duplicate.length > 0 ||
                  !nomiModello.length ||
                  (!!fine && inizio > fine)
                }
                onClick={() =>
                  crea.mutate({ nome: righe, parentId: null, batch: true })
                }
              >
                Aggiungi lavorazioni ({nomiModello.length})
              </Button>
            </>
          )}
        </div>
      )}
      {principali.length > 0 ? (
        <>
          <div className="rounded-lg border bg-slate-50 p-3 dark:bg-white/5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <strong className="flex items-center gap-2">
                <Wrench className="h-4 w-4 text-orange-600" />
                Avanzamento · {avanzamento}%
              </strong>
              <span>
                {principali.length} fasi · {completate}/{vociEffettive.length}{" "}
                lavorazioni completate
              </span>
            </div>
            <div
              className="mt-2 h-1.5 overflow-hidden rounded bg-slate-200"
              role="progressbar"
              aria-label="Avanzamento lavorazioni"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={avanzamento}
            >
              <div
                className="h-full rounded bg-orange-500"
                style={{ width: `${avanzamento}%` }}
              />
            </div>
            {avanzamento === 100 &&
              completate === vociEffettive.length &&
              onReports && (
                <Button variant="link" onClick={onReports}>
                  Lavorazioni completate · Verifica i rapportini
                </Button>
              )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {filtri
              .filter(([id]) => focus === id || vociEffettive.some(criteri[id]))
              .map(([id, nome]) => (
                <Button
                  key={id}
                  type="button"
                  size="sm"
                  variant={focus === id ? "scelta" : "outline"}
                  aria-pressed={focus === id}
                  onClick={() => {
                    setFocus(focus === id ? null : id);
                    setFiltroStato("tutte");
                    espandi();
                  }}
                >
                  {nome} · {vociEffettive.filter(criteri[id]).length}
                </Button>
              ))}
            {(focus || ricerca || filtroStato !== "tutte") && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setFocus(null);
                  setFiltroStato("tutte");
                  setRicerca("");
                  setAperti([]);
                }}
              >
                Azzera filtri
              </Button>
            )}
            {principali.length <= 6 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-expanded={estesi}
                onClick={() => {
                  if (estesi) {
                    setRicerca("");
                    setFiltroStato("tutte");
                  }
                  mostraFiltri(!estesi);
                }}
              >
                {estesi ? "Chiudi filtri" : "Cerca e filtra"}
              </Button>
            )}
            {gruppi.size > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  setAperti(tuttiAperti ? [] : visibili.map((f) => f.id))
                }
              >
                {tuttiAperti ? "Chiudi tutte" : "Apri tutte"}
              </Button>
            )}
            {estesi && (
              <div className="basis-full">
                {" "}
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    className="min-w-[200px] flex-1"
                    aria-label="Cerca una lavorazione"
                    placeholder="Cerca fase, tecnico o squadra"
                    value={ricerca}
                    onChange={(e) => {
                      setRicerca(e.target.value);
                      espandi();
                    }}
                  />
                  <select
                    aria-label="Filtra per stato"
                    className="h-10 rounded-md border bg-white px-3 text-sm dark:bg-white/5"
                    value={filtroStato}
                    onChange={(e) => {
                      setFiltroStato(e.target.value as "tutte" | Stato);
                      setFocus(null);
                      espandi();
                    }}
                  >
                    <option value="tutte">Tutte</option>
                    {STATI.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.nome}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>
          <div className="overflow-hidden rounded-lg border">
            <div className="hidden grid-cols-[minmax(0,1fr)_minmax(120px,160px)_minmax(125px,165px)_40px] gap-2 bg-slate-50 px-3 py-2 text-xs text-slate-500 sm:grid dark:bg-white/5 dark:text-slate-400">
              <span>Fase / lavorazione</span>
              <span>Chi la svolge</span>
              <span>Stato</span>
              <span />
            </div>
            {visibili.length === 0 ? (
              <p className="p-5 text-center text-sm text-muted-foreground">
                {principali.length === 0
                  ? !canEdit
                    ? "Nessuna lavorazione inserita."
                    : "Nessuna fase. Aggiungi la prima lavorazione."
                  : "Nessuna lavorazione corrisponde alla ricerca."}
              </p>
            ) : (
              visibili.map((fase) => (
                <div key={fase.id}>
                  {riga(fase)}
                  {aperti.includes(fase.id) && (
                    <div>
                      {figlieVisibili(fase).map((f) => riga(f, true))}
                      {canEdit && (
                        <form
                          className="flex flex-col sm:flex-row gap-2 border-t bg-white px-3 py-2 sm:pl-9 dark:bg-white/5"
                          onSubmit={(e) => {
                            e.preventDefault();
                            crea.mutate({
                              nome: sotto[fase.id] ?? "",
                              parentId: fase.id,
                            });
                          }}
                        >
                          <Input
                            aria-label={`Nuova sottofase di ${fase.nome}`}
                            placeholder="Aggiungi sottofase"
                            maxLength={200}
                            value={sotto[fase.id] ?? ""}
                            onChange={(e) =>
                              setSotto((x) => ({
                                ...x,
                                [fase.id]: e.target.value,
                              }))
                            }
                          />
                          <Button
                            type="submit"
                            variant="outline"
                            disabled={!(sotto[fase.id] ?? "").trim() || inCorso}
                          >
                            <Plus className="mr-1 h-4 w-4" /> Aggiungi
                          </Button>
                        </form>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </>
      ) : (
        !canEdit && <p>Nessuna lavorazione inserita.</p>
      )}
      <AlertDialog
        open={!!daEliminare}
        onOpenChange={(open) => {
          if (!open) setDaEliminare(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Elimina lavorazione</AlertDialogTitle>
            <AlertDialogDescription>
              Eliminare «{daEliminare?.nome}»? Le eventuali sottofasi saranno
              eliminate insieme alla fase.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                if (daEliminare) elimina.mutate(daEliminare);
              }}
              disabled={elimina.isPending}
            >
              Elimina
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
