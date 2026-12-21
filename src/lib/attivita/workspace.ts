import type { Action, MailRow } from "./collaboration";

const todayRome = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Rome",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
export const taskToday = (date = new Date()) => todayRome.format(date);
const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
export function matchesTask(
  search: string,
  ...fields: (string | null | undefined)[]
) {
  if (!search.trim()) return true;
  const text = plain(fields.join(" "));
  return plain(search.trim())
    .split(/\s+/)
    .every((term) => text.includes(term));
}
export function visibleJobs(
  actions: Action[],
  tasks: MailRow[],
  today = taskToday(),
) {
  const map = new Map(tasks.map((t) => [t.id, t]));
  return actions
    .flatMap((a) => {
      const task = map.get(a.id);
      if (!task) return [];
      const done = task.stage === "done";
      const due = task.due_date?.slice(0, 10);
      return [
        {
          task,
          done,
          due,
          late: !done && !!due && due < today,
          blocking: !done && !!a.blocking,
        },
      ];
    })
    .sort(
      (a, b) =>
        Number(a.done) - Number(b.done) ||
        Number(b.late) - Number(a.late) ||
        Number(b.blocking) - Number(a.blocking) ||
        (a.due || "9999").localeCompare(b.due || "9999"),
    );
}
export type Job = ReturnType<typeof visibleJobs>[number];
