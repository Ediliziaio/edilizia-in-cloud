/**
 * Cantiere → «Ufficio»: le fasi d'ufficio della commessa in ordine — contratto, misure, ordini,
 * pratiche, detrazioni, SAL e fatture, consegna — ognuna con chi la fa, la scadenza e lo stato.
 * Sono attività vere (tasks con activity_scope «ufficio»): ognuno le ritrova nelle sue Attività.
 * Una fase può aspettare un'altra attività o una fase del cantiere; quando quella si chiude
 * si sblocca da sola (trigger nel database) e avvisa chi la deve fare.
 */
import { campoWorkDay } from "@/lib/campo/workDay";

export interface FaseUfficio {
  id: string;
  title: string;
  status: "da_fare" | "in_corso" | "in_attesa" | "completata" | string;
  due_date: string | null;
  completed_at: string | null;
  assigned_to: string | null;
  ufficio_id: string | null;
  sort_order: number | null;
  bloccata_da_task_id: string | null;
  attende_fase_id: string | null;
}

export const chiaveFasiUfficio = (orderId: string) =>
  ["commessa-fasi-ufficio", orderId] as const;

/** In ritardo: non completata e scadenza passata. */
export function inRitardo(
  f: Pick<FaseUfficio, "status" | "due_date">,
  oggi = campoWorkDay(),
): boolean {
  return (
    f.status !== "completata" &&
    f.status !== "in_attesa" &&
    !!f.due_date &&
    f.due_date < oggi
  );
}

export { OfficeWorkspace as FasiUfficio } from "./OfficeWorkspace";
