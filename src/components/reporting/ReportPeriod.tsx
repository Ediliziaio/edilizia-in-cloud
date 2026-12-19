import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { endOfDay, endOfMonth, endOfYear, format, isValid, parseISO, startOfDay, startOfMonth, startOfQuarter, startOfYear, subDays, subMonths, subYears } from "date-fns";
import { useOperationalViewMemory } from "@/hooks/useOperationalViewMemory";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const periods = { "30g": "Ultimi 30 giorni", "90g": "Ultimi 90 giorni", "180g": "Ultimi 180 giorni", mese: "Mese corrente", mese_prec: "Mese scorso", trimestre: "Ultimi 3 mesi di calendario", corrente: "Trimestre corrente", semestre: "Ultimi 6 mesi di calendario", anno: "Anno corrente", anno_prec: "Anno scorso", custom: "Personalizzato" };
const day = (d: Date) => format(d, "yyyy-MM-dd");
export function reportRange(key: string, da: string, a: string, today: Date) {
  let from = startOfDay(subDays(today, 29)), to = endOfDay(today);
  switch (key) {
    case "90g": case "180g": from = startOfDay(subDays(today, parseInt(key) - 1)); break;
    case "mese": from = startOfMonth(today); break;
    case "mese_prec": from = startOfMonth(subMonths(today, 1)); to = endOfMonth(from); break;
    case "trimestre": case "semestre": from = startOfMonth(subMonths(today, key === "trimestre" ? 2 : 5)); break;
    case "corrente": from = startOfQuarter(today); break;
    case "anno": from = startOfYear(today); break;
    case "anno_prec": from = startOfYear(subYears(today, 1)); to = endOfYear(from); break;
    case "custom": {
      const valid = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && isValid(parseISO(s));
      if (!valid(da) || !valid(a) || da > a) return null;
      from = parseISO(da); to = endOfDay(parseISO(a)); break;
    }
  }
  return { inizio: from, fine: to, label: format(from, "dd/MM/yyyy") + " – " + format(to, "dd/MM/yyyy") };
}
const Context = createContext<ReturnType<typeof reportRange>>(null);
export const useReportPeriod = () => useContext(Context);

export function ReportPeriod({ children }: { children: ReactNode }) {
  const t = useT();
  const [params, setParams] = useSearchParams();
  useOperationalViewMemory("reportistica", ["intervallo", "da", "a", "confronto"]);
  const preset = params.get("intervallo") ?? params.get("periodo") ?? "30g";
  const key = Object.hasOwn(periods, preset) ? preset : "30g";
  const da = params.get("da") ?? "", a = params.get("a") ?? "", oggi = day(new Date());
  const range = useMemo(() => reportRange(key, da, a, parseISO(oggi)), [key, da, a, oggi]);
  function change(field: string, value: string) {
    const next = new URLSearchParams(params);
    next.set(field, value);
    if (field === "intervallo") {
      next.delete("periodo");
      if (value === "custom" && range) {
        next.set("da", day(range.inizio)); next.set("a", day(range.fine));
      } else { next.delete("da"); next.delete("a"); }
    }
    setParams(next, { replace: true });
  }
  return <Context.Provider value={range}>
    <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border bg-card px-3 py-2 text-sm">
      <label className="flex items-center gap-2 font-medium">{t("Periodo")}
        <select className="h-9 max-w-52 rounded-md border bg-background px-2" value={key} onChange={e => change("intervallo", e.target.value)}>
          {Object.entries(periods).map(([v, label]) => <option key={v} value={v}>{t(label)}</option>)}
        </select>
      </label>
      {key === "custom" ? <>{(["da","a"] as const).map(field => <input key={field} type="date" className="h-9 rounded-md border bg-background px-2" aria-label={t(field === "da" ? "Dal" : "Al")} value={field === "da" ? da : a} onChange={e => change(field,e.target.value)} />)}</> :
        <span className="text-muted-foreground">{range?.label}</span>}
      <span className="ml-auto text-xs text-muted-foreground">{t("Periodo condiviso tra CRM, Call center e Venditori")}</span>
    </div>
    {range ? children : <p role="alert">{t("Controlla le date. La fine deve essere uguale o successiva all’inizio.")}</p>}
  </Context.Provider>;
}
