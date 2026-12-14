import { useRef, useState, type PointerEvent } from "react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
type Patch = Record<string, unknown>;
type Tipo = "logo" | "titolo";
const posizioni = ["sinistra", "centro", "destra"];
const limite = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
export function PosizioneCopertina({
  v,
  modifica,
  disabled,
}: {
  v: Patch;
  modifica: (patch: Patch) => void;
  disabled?: boolean;
}) {
  const t = useT();
  const [spostamento, set] = useState<Patch>({});
  const origine = useRef<{
    tipo: Tipo;
    x: number;
    y: number;
    left: number;
    top: number;
    w: number;
    h: number;
  } | null>(null);
  const m = { ...v, ...spostamento };
  const tx = Number(m.titoloX ?? 0),
    ty = Number(m.titoloY ?? 50);
  const logo = Math.max(0, posizioni.indexOf(String(m.logoAllineamento))) * 50;
  const foto = !!m.immagineCopertina || m.copertina === "fotografica";
  const patch = (tipo: Tipo, x: number, y: number) =>
    tipo === "logo"
      ? { logoAllineamento: posizioni[Math.round(limite(x) / 50)] }
      : { titoloX: limite(x), titoloY: limite(y) };
  const muovi = (e: PointerEvent<HTMLButtonElement>, fine = false) => {
    const o = origine.current;
    if (!o || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const delta = patch(
      o.tipo,
      o.left + ((e.clientX - o.x) * 100) / o.w,
      o.top + ((e.clientY - o.y) * 100) / o.h,
    );
    if (fine) {
      origine.current = null;
      set({});
      modifica(delta);
    } else set(delta);
  };
  const maniglia = (tipo: Tipo) => {
    const titolo = tipo === "titolo",
      x = titolo ? tx : logo;
    const passoY = foto ? 6 : 16;
    return (
      <button
        type="button"
        disabled={disabled}
        aria-label={t(titolo ? "Sposta il titolo" : "Sposta il logo")}
        className="absolute cursor-grab touch-none select-none rounded border border-dashed border-teal-700 bg-white px-2 py-1 text-left text-xs font-semibold text-teal-950 shadow-sm active:cursor-grabbing focus-visible:ring-2"
        style={{
          left: 7 + x * (titolo ? 0.21 : 0.6) + "%",
          top:
            (titolo ? (foto ? 55 : 33) + ((ty - 50) * passoY) / 100 : 6) + "%",
          width: titolo ? "64%" : "26%",
        }}
        onPointerDown={(e) => {
          if (e.button !== 0 || origine.current) return;
          const box = e.currentTarget.parentElement!.getBoundingClientRect();
          origine.current = {
            tipo,
            x: e.clientX,
            y: e.clientY,
            left: x,
            top: ty,
            w: box.width * (titolo ? 0.21 : 0.6),
            h: (box.height * passoY) / 100,
          };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => muovi(e)}
        onPointerUp={(e) => muovi(e, true)}
        onLostPointerCapture={() => {
          origine.current = null;
          set({});
        }}
        onKeyDown={(e) => {
          const dx =
            e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
          const dy = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
          if (dx || (dy && titolo)) {
            e.preventDefault();
            modifica(patch(tipo, x + dx * (titolo ? 5 : 50), ty + dy * 5));
          }
        }}
      >
        {t(titolo ? "Titolo del progetto" : "Logo")}
      </button>
    );
  };
  if (
    !["cliente", "riepilogo"].includes(String(m.formatoPredefinito)) ||
    !(m.sezioni as Patch)?.copertina ||
    !(m.copertinaSeparata ?? !["fascia", "sobria"].includes(String(m.copertina)))
  )
    return null;
  return (
    <div className="mx-auto mb-4 flex max-w-[640px] flex-wrap items-center justify-center gap-6 rounded-xl border bg-white p-3">
      <div className="relative aspect-[.707] w-[192px] overflow-hidden border bg-stone-50 shadow-sm">
        {foto && (
          <div className="absolute inset-x-0 top-0 h-[44%] bg-slate-200" />
        )}
        {m.mostraLogo !== false && maniglia("logo")}
        {maniglia("titolo")}
        <div className="absolute inset-x-3 bottom-[8%] border-t pt-2 text-[9px] text-slate-500">
          {t("Cliente e riferimenti")}
        </div>
      </div>
      <div className="min-w-[155px] flex-1 space-y-3 text-xs">
        <h3 className="font-semibold">{t("Posizione in copertina")}</h3>
        <p>
          {t(
            "Trascina i blocchi nello schema o usa i tasti freccia. Il logo si allinea anche nelle intestazioni.",
          )}
        </p>
        <p className="text-slate-500">
          {t(
            "Lo spazio di movimento tiene conto della foto e dei dati del cliente.",
          )}
        </p>
        <button
          type="button"
          className="rounded-lg border p-2"
          disabled={disabled}
          onClick={() =>
            modifica({ titoloX: 0, titoloY: 50, logoAllineamento: "sinistra" })
          }
        >
          {t("Ripristina posizioni")}
        </button>
      </div>
    </div>
  );
}
