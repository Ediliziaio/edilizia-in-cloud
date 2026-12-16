import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { StudioWriting } from "@/components/ui/studioWriting";
import { Maximize2, Minimize2, Columns2, PanelLeft } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import "./studioDocumento.css";

export function StudioDocumento({
  children,
  titolo,
  azioni,
  sidePreview,
  navigazioneFv,
}: {
  navigazioneFv?: ReactNode;
  children: ReactNode;
  titolo: string;
  azioni?: ReactNode;
  sidePreview?: { open: boolean; toggle: () => void; onWideChange: (wide: boolean) => void };
}) {
  const t = useT();
  const [wide, setWide] = useState(false);
  const [pages, setPages] = useState(!navigazioneFv);
  const [width, setWidth] = useState(navigazioneFv ? 33 : sidePreview ? 26 : 44);
  const changeWide = (next: boolean) => {
    setWide(next);
    sidePreview?.onWideChange(next);
  };
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!wide || !root.current) return;
    const container = root.current;
    const returnFocus = trigger.current;
    const toolbar = container.querySelector<HTMLElement>(".studio-tools");
    const banner = document.querySelector<HTMLElement>("[data-impersonation-banner]");
    const fv = container.dataset.fv === "true";
    const measure = () => {
      container.style.setProperty("--banner-height", (fv && banner ? Math.max(banner.offsetHeight, banner.getBoundingClientRect().bottom) : banner?.offsetHeight ?? 0) + "px");
      container.style.setProperty("--tools-height", (toolbar?.offsetHeight ?? 0) + "px");
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    if (toolbar) observer?.observe(toolbar);
    if (banner) observer?.observe(banner);
    if (fv && banner?.parentElement) observer?.observe(banner.parentElement);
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
      observer?.disconnect();
      siblings.forEach((node) => {
        node.inert = false;
      });
      document.body.style.overflow = overflow;
      returnFocus?.focus({ preventScroll: true });
    };
  }, [wide]);
  return (
    <div
      ref={root}
      className="studio-doc"
      data-fv={navigazioneFv ? "true" : undefined}
      onClick={event => {
        if (navigazioneFv && pages && (event.target as Element).closest("[data-studio-section]")) {
          setPages(false);
          root.current?.querySelector<HTMLButtonElement>("[data-page-trigger]")?.focus({preventScroll:true});
        }
      }}
      data-wide={wide}
      data-pages={sidePreview && pages}
      data-side-preview={sidePreview?.open}
      style={{ "--preview": width + "%" } as CSSProperties}
      onKeyDown={(e) => {
        if (navigazioneFv && pages && e.key === "Escape") {
          setPages(false);
          root.current?.querySelector<HTMLButtonElement>("[data-page-trigger]")?.focus();
          return;
        }
        if (
          wide &&
          e.key === "Escape" &&
          !e.defaultPrevented &&
          e.currentTarget.contains(e.target as Node)
        ) {
          e.preventDefault();
          changeWide(false);
        }
      }}
    >
      <div className="studio-tools">
        {sidePreview && (
          <button type="button" data-page-trigger aria-expanded={pages} aria-pressed={pages} onClick={() => setPages(value => !value)}
            className="hidden min-h-10 items-center gap-2 rounded-lg border px-3 text-xs font-medium hover:bg-slate-50 aria-pressed:bg-slate-100 lg:inline-flex">
            <PanelLeft size={16} aria-hidden="true" /> {t("Pagine")}
          </button>
        )}
        {navigazioneFv ?? <strong className="mr-auto truncate text-sm">{titolo}</strong>}
        {azioni}
        {sidePreview && !navigazioneFv && (
          <button
            type="button"
            className="hidden min-h-10 items-center gap-2 rounded-lg border px-3 text-xs font-medium hover:bg-slate-50 aria-pressed:border-teal-600 aria-pressed:bg-teal-50 aria-pressed:text-teal-900 lg:inline-flex"
            aria-pressed={sidePreview.open}
            onClick={sidePreview.toggle}
          >
            <Columns2 size={16} aria-hidden="true" />
            {sidePreview.open ? t("Nascondi il PDF affiancato") : t("Mostra il PDF affiancato")}
          </button>
        )}
        {(!sidePreview || sidePreview.open) && <label className="hidden items-center gap-2 text-xs lg:flex">
          {!sidePreview && <Columns2 size={15} />}
          {t("Spazio PDF")}
          <input
            className="w-24 accent-teal-700"
            type="range"
            min={navigazioneFv ? 25 : sidePreview ? 24 : 34}
            max={navigazioneFv ? 48 : sidePreview ? 40 : 55}
            value={width}
            onChange={(e) => setWidth(+e.target.value)}
          />
          <span className="w-8 tabular-nums">{width}%</span>
        </label>}
        <button
          className="inline-flex min-h-10 items-center gap-2 rounded-lg border bg-white px-3 text-xs font-medium hover:bg-slate-50"
          type="button"
          ref={trigger}
          aria-pressed={wide}
          onClick={() => changeWide(!wide)}
        >
          {wide ? <Minimize2 size={15} /> : <Maximize2 size={15} />}{" "}
          {wide ? t("Esci dallo studio") : t("Schermo intero")}
        </button>
      </div>
      {navigazioneFv && pages && <button type="button" className="fixed inset-0 z-10 hidden bg-slate-950/10 lg:block" aria-label={t("Chiudi elenco pagine")} onClick={() => setPages(false)} />}
      <StudioWriting.Provider value={!!sidePreview}>{children}</StudioWriting.Provider>
    </div>
  );
}
