import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Maximize2, Minimize2, Columns2 } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import "./studioDocumento.css";

export function StudioDocumento({
  children,
  titolo,
  azioni,
}: {
  children: ReactNode;
  titolo: string;
  azioni?: ReactNode;
}) {
  const t = useT();
  const [wide, setWide] = useState(false);
  const [width, setWidth] = useState(44);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!wide || !root.current) return;
    const container = root.current;
    const siblings: HTMLElement[] = [];
    // Lascia disponibili i dialoghi e i menu che Radix monta sul body.
    for (
      let el: HTMLElement | null = container;
      el?.parentElement && el.parentElement !== document.body;
      el = el.parentElement
    ) {
      for (const node of Array.from(el.parentElement.children))
        if (node !== el && node instanceof HTMLElement && !node.inert) {
          siblings.push(node);
          node.inert = true;
        }
    }
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    container.scrollTop = 0;
    return () => {
      siblings.forEach((node) => {
        node.inert = false;
      });
      document.body.style.overflow = overflow;
      trigger.current?.focus({ preventScroll: true });
    };
  }, [wide]);
  return (
    <div
      ref={root}
      className="studio-doc"
      data-wide={wide}
      style={{ "--preview": width + "%" } as CSSProperties}
      onKeyDown={(e) => {
        if (
          wide &&
          e.key === "Escape" &&
          !e.defaultPrevented &&
          e.currentTarget.contains(e.target as Node)
        ) {
          e.preventDefault();
          setWide(false);
        }
      }}
    >
      <div className="studio-tools">
        <strong className="mr-auto truncate text-sm">{titolo}</strong>
        {azioni}
        <label className="hidden items-center gap-2 text-xs lg:flex">
          <Columns2 size={15} />
          {t("Spazio PDF")}
          <input
            className="w-24 accent-teal-700"
            type="range"
            min={34}
            max={55}
            value={width}
            onChange={(e) => setWidth(+e.target.value)}
          />
          <span className="w-8 tabular-nums">{width}%</span>
        </label>
        <button
          className="inline-flex min-h-10 items-center gap-2 rounded-lg border bg-white px-3 text-xs font-medium hover:bg-slate-50"
          type="button"
          ref={trigger}
          aria-pressed={wide}
          onClick={() => setWide(!wide)}
        >
          {wide ? <Minimize2 size={15} /> : <Maximize2 size={15} />}{" "}
          {wide ? t("Esci dallo studio") : t("Schermo intero")}
        </button>
      </div>
      {children}
    </div>
  );
}
