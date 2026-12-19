import { PagineStudio } from "./PagineStudio";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { Redo2, Undo2 } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export const StudioUtente = createContext("");
export function useChiaveStudio(company: string | null | undefined) {
  const user = useContext(StudioUtente);
  return company && user ? "eic:studio:1:" + company + ":" + user : "";
}

// In questa scheda soltanto. Il salvataggio aziendale rimane esplicito.
export function BozzaStudio<T extends object>({
  id,
  value,
  dirty,
  restore,
  disabled,
}: {
  id: string;
  value: T;
  dirty: boolean;
  restore: (v: T) => void;
  disabled?: boolean;
}) {
  const t = useT();
  const prefix = useContext(StudioUtente);
  const key = prefix ? "eic:studio:1:" + id + ":" + prefix : "";
  const [recovery, setRecovery] = useState<T | null>(() => {
    if (!key) return null;
    try {
      const saved = JSON.parse(sessionStorage.getItem(key) ?? "null");
      if (
        saved?.version !== 1 ||
        !saved.data ||
        typeof saved.data !== "object" ||
        Array.isArray(saved.data)
      )
        return null;
      if (
        saved.data.company_id !==
        ("company_id" in value ? value.company_id : undefined)
      )
        return null;
      if ("id" in value && saved.data.id !== value.id) return null;
      return saved.data;
    } catch {
      return null;
    }
  });
  const [warning, setWarning] = useState(false);
  const [saved, setSaved] = useState(false);
  const [history, setHistory] = useState({ items: [value], index: 0, current: value, grouping: false });
  // Registra la modifica insieme al valore mostrato. Annulla e Ripeti sono
  // disponibili anche prima del salvataggio asincrono della bozza.
  if (value !== history.current) {
    if (!dirty) {
      setHistory({ items: [value], index: 0, current: value, grouping: false });
    } else {
      const end = history.index + (history.grouping && history.index > 0 ? 0 : 1);
      const items = [...history.items.slice(0, end), value].slice(-25);
      setHistory({ items, index: items.length - 1, current: value, grouping: true });
    }
  }
  useEffect(() => {
    if (!history.grouping) return;
    const timer = setTimeout(() => setHistory(h => h === history ? { ...h, grouping: false } : h), 450);
    return () => clearTimeout(timer);
  }, [history]);
  const previousDirty = useRef(false);
  const pending = useRef<null | (() => void)>(null);
  useEffect(
    () => () => {
      pending.current?.();
    },
    [],
  );
  useEffect(() => {
    let active = true;
    pending.current = null;
    if (!dirty) {
      if (previousDirty.current && key)
        try {
          sessionStorage.removeItem(key);
          queueMicrotask(() => { if (active) { setRecovery(null); setSaved(false); setWarning(false); } });
        } catch {
          queueMicrotask(() => { if (active) setWarning(true); });
        }
    }
    previousDirty.current = dirty;
    if (!dirty || !key || recovery) return () => { active = false; };
    queueMicrotask(() => { if (active) setSaved(false); });
    pending.current = () => {
      try {
        sessionStorage.setItem(
          key,
          JSON.stringify({ version: 1, data: value }),
        );
      } catch {
        /* Resta attiva la protezione di uscita. */
      }
    };
    const write = () => {
      pending.current = null;
      try {
        sessionStorage.setItem(
          key,
          JSON.stringify({ version: 1, data: value }),
        );
        setSaved(true);
        setWarning(false);
      } catch {
        setWarning(true);
      }
    };
    const timer = setTimeout(write, 350);
    window.addEventListener("pagehide", write);
    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener("pagehide", write);
    };
  }, [key, value, dirty, recovery]);
  const move = (step: number) => {
    const index = history.index + step;
    const next = history.items[index];
    if (!next) return;
    setHistory({ ...history, index, current: next, grouping: false });
    restore(next);
  };
  const clear = () => {
    try {
      sessionStorage.removeItem(key);
      setRecovery(null);
    } catch {
      setWarning(true);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-1 text-xs">
      <PagineStudio key={id} id={id} user={prefix} value={value} disabled={disabled} restore={restore}/>
      <button
        type="button"
        className="rounded-lg border p-2 disabled:opacity-30"
        disabled={disabled || history.index === 0}
        aria-label={t("Annulla ultimo intervento")}
        onClick={() => move(-1)}
      >
        <Undo2 size={16} />
      </button>
      <button
        type="button"
        className="rounded-lg border p-2 disabled:opacity-30"
        disabled={disabled || history.index === history.items.length - 1}
        aria-label={t("Ripeti modifica")}
        onClick={() => move(1)}
      >
        <Redo2 size={16} />
      </button>
      {recovery ? (
        <>
          <button
            type="button"
            className="rounded-md bg-teal-50 p-2 text-teal-900"
            disabled={disabled}
            onClick={() => {
              if (
                window.confirm(
                  t(
                    "Riprendere la bozza di questa scheda? Controlla le differenze prima di salvare per l’azienda.",
                  ),
                )
              ) {
                restore(recovery);
                setRecovery(null);
              }
            }}
          >
            {t("Riprendi bozza")}
          </button>
          <button
            type="button"
            className="p-2 underline"
            disabled={disabled}
            onClick={() => {
              if (window.confirm(t("Eliminare la bozza di questa scheda?")))
                clear();
            }}
          >
            {t("Elimina bozza")}
          </button>
        </>
      ) : (
        dirty &&
        saved && (
          <span className="px-2 text-teal-800">
            {t("Bozza in questa scheda")}
          </span>
        )
      )}
      {warning && (
        <span role="alert">
          {t("Bozza non aggiornata. Salva il modello prima di uscire.")}
        </span>
      )}
    </div>
  );
}
