import { shiftWorkDay, validWorkDay } from "@/lib/campo/workDay";
export function quickIntent(input: string, today: string, literal = false) {
  const raw = input.trim();
  let title = raw,
    due = "",
    priority = "normale";
  if (!literal)
    for (let i = 0; i < 2; i++) {
      const p = title.match(
        /\s+(?:priorità\s+(alta|bassa|normale|urgente)|(urgente))$/i,
      );
      if (p && priority === "normale") {
        priority = (p[1] || p[2]).toLowerCase();
        title = title.slice(0, p.index).trim();
        continue;
      }
      const d = title.match(
        /\s+(?:entro\s+)?(oggi|domani|dopodomani|tra (\d{1,3}) giorni|(\d{1,2})\/(\d{1,2})\/(\d{4}))$/i,
      );
      if (!d || due) break;
      const value = d[3]
        ? d[5] + "-" + d[4].padStart(2, "0") + "-" + d[3].padStart(2, "0")
        : shiftWorkDay(
            today,
            d[2]
              ? +d[2]
              : ["oggi", "domani", "dopodomani"].indexOf(d[1].toLowerCase()),
          );
      if (!validWorkDay(value)) break;
      due = value;
      title = title.slice(0, d.index).trim();
    }
  return { title, priority, due, parsed: title !== raw };
}
