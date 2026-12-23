import { TASK_FIELD_LABELS, readableTaskActivity } from "@/lib/taskActivityLog";
import { getTaskStatusLabel, type TaskStatusDefinition } from "@/lib/taskStatuses";
import type { Action, Kind } from "./collaboration";

type Traduci = (testo: string, valori?: Record<string, string | number>) => string;

const LEGGIBILI = ["status", "priority", "due_date", "planned_start", "assigned_to", "title"] as const;
export type CampoLeggibile = (typeof LEGGIBILI)[number] | "internal_project_id";
export type Cambio = { campo: CampoLeggibile; prima: string | null; dopo: string | null };

/** Del «prima» arrivano solo i campi che si leggono a schermo: la fotografia intera pesa dieci volte tanto. */
export const COLONNE_REGISTRO = "id,created_at,actor_name,user_id,action,event_type,description,changes,details,prima_id:before_snapshot->>id,"
  + LEGGIBILI.map(campo => `prima_${campo}:before_snapshot->>${campo}`).join(",");
export type RigaRegistro = {
  id: string; created_at: string; actor_name?: string | null; user_id?: string | null;
  action?: string | null; event_type?: string | null; description?: string | null;
  changes?: Record<string, unknown> | null; details?: Record<string, unknown> | null; prima_id?: string | null;
} & { [K in (typeof LEGGIBILI)[number] as `prima_${K}`]?: string | null };

/** Il passaggio di stato, persona o progetto scritto dal database: c'è anche quando il registro manca. */
export type Passaggio = {
  id: number; actor: string; assigned_to: string | null; previous_status: string; next_status: string;
  previous_project: string | null; next_project: string | null; created_at: string;
};

export type Voce = {
  id: string; quando: string; chi: string; frase: string;
  /** Il testo dell'incarico, del commento o della voce di checklist. */
  testo?: string; cambi: Cambio[]; volte: number;
};

const EVENTI: Record<string, string> = {
  task_created: "ha creato l'attività",
  task_updated: "ha modificato l'attività",
  task_completed: "ha completato l'attività",
  task_reopened: "ha riaperto l'attività",
  task_review_requested: "ha mandato l'attività in revisione",
  task_status_changed: "ha cambiato stato",
  task_deleted: "ha eliminato l'attività",
  task_comment_added: "ha aggiunto un commento",
  task_comment_deleted: "ha eliminato un commento",
  task_checklist_item_added: "ha aggiunto una voce alla checklist",
  task_checklist_item_deleted: "ha tolto una voce dalla checklist",
  task_checklist_item_completed: "ha completato una voce della checklist",
  task_checklist_item_reopened: "ha riaperto una voce della checklist",
};
const AZIONI: Record<Exclude<Kind, "read">, string> = {
  photo: "ha chiesto una foto per chiudere",
  clear_photo: "ha tolto la richiesta della foto",
  delegate: "ha affidato a {persona}",
  review: "ha chiesto l’approvazione a {persona}",
  request: "ha chiesto una risposta a {persona}",
  invite: "ha aggiunto {persona} tra i collaboratori",
  watch: "ha aggiunto {persona} tra gli osservatori",
  remove: "ha tolto {persona} dall’attività",
  approve: "ha approvato",
  reject: "ha chiesto modifiche",
  answer: "ha risposto",
  cancel: "ha annullato una richiesta",
  pin: "ha fissato un messaggio",
  unpin: "ha tolto un messaggio dai fissati",
  ack: "ha preso visione",
  follow: "segue l’attività",
  unfollow: "non segue più l’attività",
};
export const frasiCronologia = [...Object.values(EVENTI), ...Object.values(AZIONI), ...Object.values(TASK_FIELD_LABELS)];

// Colonne scritte insieme a quella che conta: a chi legge non dicono niente.
const ACCESSORIE = new Set(["updated_at", "completed_at", "is_completed", "checklist_item_id"]);
const campiDi = (riga: RigaRegistro) => Object.keys(riga.changes ?? {}).filter(campo => !ACCESSORIE.has(campo));

/** La frase si ricava dal tipo e dai campi, non dal testo salvato: così si legge nella lingua di chi guarda. */
export function fraseRegistro(riga: RigaRegistro, t: Traduci) {
  const campi = campiDi(riga);
  const nomi = campi.slice(0, 4).map(campo => t(TASK_FIELD_LABELS[campo] ?? campo)).join(", ") + (campi.length > 4 ? ` +${campi.length - 4}` : "");
  const tipo = riga.event_type || riga.action || "";
  if (/^ha annullato/.test(riga.description ?? "")) return nomi ? t("ha annullato la modifica: {campi}", { campi: nomi }) : t("ha annullato la modifica");
  if (tipo === "task_updated" && nomi) return t("ha modificato {campi}", { campi: nomi });
  if (EVENTI[tipo]) return t(EVENTI[tipo]);
  return t(readableTaskActivity(riga.description || "ha aggiornato l'attività"));
}

/** «Prima → dopo» dei campi che si leggono. Senza la fotografia di prima non si inventa niente. */
export function cambiRegistro(riga: RigaRegistro): Cambio[] {
  if (!riga.prima_id || !riga.changes) return [];
  // Delle date conta il giorno: «2026-12-24» e «2026-12-24T00:00:00» sono lo stesso.
  const valore = (campo: string, v: unknown) => (typeof v === "string" && v ? /^(due_date|planned_start)$/.test(campo) ? v.slice(0, 10) : v : null);
  return LEGGIBILI.filter(campo => campo in riga.changes!)
    .map(campo => ({ campo, prima: valore(campo, riga[`prima_${campo}`]), dopo: valore(campo, riga.changes![campo]) }))
    .filter(c => c.prima !== c.dopo);
}

/** Una riga sola, dentro la conversazione: «ha cambiato stato: Da fare → In corso». */
export function fraseBreve(riga: RigaRegistro, statuses: TaskStatusDefinition[], t: Traduci) {
  const stato = riga.event_type === "task_status_changed" && cambiRegistro(riga).find(c => c.campo === "status");
  return fraseRegistro(riga, t) + (stato && stato.prima && stato.dopo && !/^ha annullato/.test(riga.description ?? "")
    ? ": " + [stato.prima, stato.dopo].map(s => t(getTaskStatusLabel(s, statuses))).join(" → ") : "");
}

const testoDi = (riga: RigaRegistro) => {
  const testo = riga.details?.title ?? riga.details?.preview;
  return typeof testo === "string" && testo.trim() ? testo.trim() : undefined;
};
const VICINI = 10_000;

/** Incarichi, richieste, modifiche e passaggi di stato in una linea del tempo sola, dal più recente. */
export function vociCronologia({ azioni, registro = [], passaggi = [], nascita, nome, t }: {
  azioni: Action[]; registro?: RigaRegistro[]; passaggi?: Passaggio[];
  nascita?: { quando: string; chi: string | null }; nome: (id: string) => string; t: Traduci;
}): Voce[] {
  const voci: Voce[] = [
    ...azioni.filter(a => a.kind !== "read").map((a): Voce => ({
      id: "a" + a.id, quando: a.created_at, chi: nome(a.actor), cambi: [], volte: 1,
      frase: t(AZIONI[a.kind as Exclude<Kind, "read">] ?? a.kind, { persona: nome(a.recipient) }), testo: a.subject?.trim() || undefined,
    })),
    // Un commento diventato incarico sarebbe scritto due volte, con lo stesso testo e nello stesso istante.
    ...registro.filter(r => r.event_type !== "task_comment_added" || !azioni.some(a => a.kind === "delegate" && !!a.reference_id
      && Math.abs(Date.parse(a.created_at) - Date.parse(r.created_at)) < VICINI && !!a.subject && !!testoDi(r)?.startsWith(a.subject.trim()))).map(r => ({
      id: "r" + r.id, quando: r.created_at, chi: r.actor_name || (r.user_id ? nome(r.user_id) : t("Utente")),
      frase: fraseRegistro(r, t), testo: testoDi(r), cambi: cambiRegistro(r), volte: 1,
    })),
    // Il registro racconta già quasi tutti i passaggi: restano solo quelli avvenuti da un'altra parte.
    ...passaggi.filter(p => !registro.some(r => Math.abs(Date.parse(r.created_at) - Date.parse(p.created_at)) < VICINI && !!r.changes
      && (p.previous_status !== p.next_status ? r.changes.status === p.next_status
        : p.previous_project !== p.next_project ? "internal_project_id" in r.changes : "assigned_to" in r.changes))).map(p => {
      const stato = p.previous_status !== p.next_status, progetto = p.previous_project !== p.next_project;
      return {
        id: "p" + p.id, quando: p.created_at, chi: nome(p.actor), volte: 1,
        frase: stato ? t("ha cambiato stato") : progetto ? t("ha cambiato progetto") : p.assigned_to ? t("ha affidato a {persona}", { persona: nome(p.assigned_to) }) : t("ha tolto l’assegnatario"),
        cambi: [
          ...(stato ? [{ campo: "status" as const, prima: p.previous_status, dopo: p.next_status }] : []),
          ...(progetto ? [{ campo: "internal_project_id" as const, prima: p.previous_project, dopo: p.next_project }] : []),
        ],
      };
    }),
  ];
  if (nascita && !registro.some(r => r.event_type === "task_created"))
    voci.push({ id: "nascita", quando: nascita.quando, chi: nascita.chi ? nome(nascita.chi) : t("Utente"), frase: t("ha creato l'attività"), cambi: [], volte: 1 });
  // La stessa modifica ripetuta di seguito dalla stessa persona è una riga sola, con quante volte.
  const uguale = (a: Voce, b: Voce) => a.chi === b.chi && a.frase === b.frase && a.testo === b.testo && !a.cambi.length && !b.cambi.length
    && new Date(a.quando).toDateString() === new Date(b.quando).toDateString();
  return voci.sort((a, b) => Date.parse(b.quando) - Date.parse(a.quando)).reduce<Voce[]>((righe, voce) => {
    const prima = righe.at(-1);
    if (prima && uguale(prima, voce)) righe[righe.length - 1] = { ...prima, volte: prima.volte + 1 };
    else righe.push(voce);
    return righe;
  }, []);
}
