import {
  animate,
  AnimatePresence,
  motion,
  type MotionValue,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from "framer-motion";
import {
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { ChevronUp, Phone, Square, X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * L'«isola» delle telefonate: una pillola che nasce, si allarga sulla chiamata,
 * lascia cadere i comandi come gocce e, se la si riduce, si divide in due bolle
 * (tempo e interlocutore). Qui c'è solo l'aspetto: stato, testi e azioni
 * arrivano da chi la usa.
 */

export type PillPhase =
  | "incoming"
  | "connecting"
  | "ringing"
  | "active"
  | "ending"
  /** Registrazione vocale: accetta = ferma e tieni, rifiuta = scarta. */
  | "recording";

export interface PillAction {
  id: string;
  label: string;
  /** Nome completo per il lettore di schermo, se l'etichetta è abbreviata. */
  ariaLabel?: string;
  icon: ReactNode;
  on?: boolean;
  /** Il pulsante apre un pannello: dice al lettore di schermo se è aperto. */
  expanded?: boolean;
  disabled?: boolean;
  onPress: () => void;
}

export interface PillCall {
  name: string;
  phase: PillPhase;
  /** Riga sotto il nome quando non c'è il tempo («Sta squillando…»). */
  note?: string;
  /** Durata già formattata, solo a chiamata aperta. */
  time?: string;
}

export interface PillIslandProps {
  /** null = nessuna chiamata: l'isola si richiude e sparisce. */
  call: PillCall | null;
  /** Al massimo tre: cadono sotto la pillola quando la chiamata è aperta. */
  actions?: PillAction[];
  /** Pannello sotto i comandi (il tastierino). */
  panel?: ReactNode;
  /** Voce di chi parla, da 0 a 1: l'anello attorno all'avatar respira con lei. */
  level?: () => number;
  /** Icona nella bolla del tempo quando l'isola è ridotta. */
  compactIcon?: ReactNode;
  /** Al posto del vetro colorato: un'icona, per ciò che non è una persona. */
  avatar?: ReactNode;
  onAccept: () => void;
  /** Senza, in registrazione resta il solo tasto «ferma». */
  onHangup?: () => void;
  labels: {
    accept: string;
    decline: string;
    hangup: string;
    minimize: string;
    expand: string;
    /** Nome del gruppo e annuncio al cambio di stato. */
    status: string;
  };
  className?: string;
}

const W = 344;
const H = 132;
const BUTTON = 46;
const AVATAR = 52;
const AVATAR_MINI = 40 / AVATAR;
const DECLINE_X = 243;
const ACCEPT_X = 301;

interface Rect {
  l: number;
  t: number;
  r: number;
  b: number;
}

const REST: Rect = { l: 121, t: 16, r: 223, b: 64 };
const CALL_MID: Rect = { l: 47, t: 9, r: 297, b: 71 };
const CALL_FULL: Rect = { l: 0, t: 0, r: W, b: 80 };
const TIME_COMPACT: Rect = { l: 91, t: 16, r: 193, b: 64 };
const CALL_COMPACT: Rect = { l: 205, t: 16, r: 253, b: 64 };
/** Da qui escono le gocce: sta dentro la pillola in tutte le sue forme. */
const DROP_HIDDEN: Rect = { l: 135, t: 28, r: 175, b: 52 };
const DROPS: Rect[] = [0, 1, 2].map((i) => ({
  l: i * 118,
  t: 92,
  r: i * 118 + 108,
  b: H,
}));

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
/** Arriva un po' oltre e torna: il rimbalzo dei due tasti tondi. */
const pop = (t: number) =>
  t <= 0 ? 0 : t >= 1 ? 1 : 1 + 2.7 * Math.pow(t - 1, 3) + 1.7 * Math.pow(t - 1, 2);
const mix = (a: Rect, b: Rect, t: number): Rect => ({
  l: lerp(a.l, b.l, t),
  t: lerp(a.t, b.t, t),
  r: lerp(a.r, b.r, t),
  b: lerp(a.b, b.b, t),
});
const clip = (r: Rect) =>
  `inset(${r.t}px ${W - r.r}px ${H - r.b}px ${r.l}px round ${(r.b - r.t) / 2}px)`;

/** p: comparsa · a: risposta · d: comandi · m: riduzione. Tutti da 0 a 1. */
function frameOf(p: number, a: number, d: number, m: number) {
  const g = ease(clamp01(p / 0.78));
  const wide =
    g < 0.45
      ? mix(REST, CALL_MID, g / 0.45)
      : mix(CALL_MID, CALL_FULL, (g - 0.45) / 0.55);
  const small = ease(m);
  const call = mix(wide, CALL_COMPACT, small);
  const text = clamp01((g - 0.45) / 0.45) * (1 - clamp01(m * 5));
  const round = (from: number, to: number) => {
    const t = clamp01((p - from) / (to - from));
    return { scale: pop(t), o: clamp01(t / 0.4) * (1 - clamp01(m * 6)) };
  };
  const drop = (i: number) =>
    ease(clamp01((d - i * 0.12) / 0.76)) * g * (1 - small);
  const drops = [drop(0), drop(1), drop(2)];
  return {
    call,
    time: mix(REST, TIME_COMPACT, small),
    drops: drops.map((fall, i) => mix(DROP_HIDDEN, DROPS[i], fall)),
    dropO: drops.map((fall) => clamp01((fall - 0.7) / 0.3)),
    shellO: clamp01(p / 0.12),
    avatarX: lerp(call.l + 40, 229, small) - AVATAR / 2,
    avatarScale: lerp(lerp(AVATAR_MINI, 1, g), AVATAR_MINI, small),
    avatarO: clamp01((g - 0.15) / 0.5),
    haloO: clamp01(d * 2),
    textX: call.l + 82,
    textO: text,
    merge: ease(a),
    decline: round(0.68, 0.9),
    accept: round(0.76, 0.98),
    timeO: clamp01((m - 0.6) / 0.4),
  };
}
type Frame = ReturnType<typeof frameOf>;

/** Porta un valore a 0 o a 1; se cambia idea a metà, riparte da dov'è. */
function useProgress(
  on: boolean,
  seconds: number,
  start: number,
  still: boolean,
  onSettled?: (on: boolean) => void,
) {
  const value = useMotionValue(start);
  const settled = useRef(onSettled);
  useEffect(() => {
    settled.current = onSettled;
  });
  useEffect(() => {
    const target = on ? 1 : 0;
    const gap = Math.abs(target - value.get());
    if (still || gap === 0) {
      value.set(target);
      settled.current?.(on);
      return;
    }
    const run = animate(value, target, {
      duration: Math.max(0.2, seconds * gap),
      ease: "linear",
      onComplete: () => settled.current?.(on),
    });
    return () => run.stop();
  }, [on, seconds, still, value]);
  return value;
}

// Vetri degli avatar: base, luce, ombra, nucleo. Niente viola: non è un colore dell'app.
const GLASS = [
  ["#f0ab00", "#fff3a0", "#f4600f", "#ffffff"],
  ["#10b3d4", "#c9fff4", "#2466ff", "#ffffff"],
  ["#0cab76", "#c8f76a", "#0a6f86", "#ffffff"],
  ["#0f7c8c", "#9df2d2", "#143f9c", "#ffffff"],
  ["#86c916", "#f4ffb0", "#0b9a6a", "#ffffff"],
  ["#2478ff", "#8fe0ff", "#1440b8", "#ffffff"],
  ["#f96a1c", "#ffdc5e", "#d9252b", "#fff6dc"],
];

function seedOf(name: string) {
  let hash = 30390;
  for (const letter of name.trim().toLowerCase())
    hash = Math.imul(hash ^ letter.codePointAt(0)!, 16777619);
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
  return (hash ^ (hash >>> 13)) >>> 0;
}

function ribbon(width: number, angle: number, shift: number, twist: number) {
  const points = Array.from({ length: 20 }, (_, i) => {
    const side = i < 10 ? 1 : -1;
    const along = ((i < 10 ? i : 19 - i) / 9) * 2 - 1;
    const across =
      shift +
      side * width * Math.max(0, Math.cos((along * Math.PI) / 2)) ** 0.9;
    const wound =
      angle +
      twist * Math.exp(-(across ** 2 + (along * 1.25) ** 2) / 0.75 ** 2);
    return [
      32 + 32 * (across * Math.cos(wound) - along * 1.25 * Math.sin(wound)),
      32 + 32 * (across * Math.sin(wound) + along * 1.25 * Math.cos(wound)),
    ];
  });
  const middle = (a: number[], b: number[]) =>
    `${((a[0] + b[0]) / 2).toFixed(1)} ${((a[1] + b[1]) / 2).toFixed(1)}`;
  const bends = points.map(
    (point, i) =>
      `Q${point.map((v) => v.toFixed(1)).join(" ")} ${middle(point, points[(i + 1) % 20])}`,
  );
  return `M${middle(points[19], points[0])}${bends.join("")}Z`;
}

/** Lo stesso nome (o numero) ha sempre lo stesso avatar. */
function marble(name: string) {
  const seed = seedOf(name);
  const [base, light, deep, core] = GLASS[seed % GLASS.length];
  const angle = (((seed >>> 8) % 360) * Math.PI) / 180;
  const twist =
    (seed & 0x100000 ? 1 : -1) * (2.3 + ((seed >>> 21) % 100) / 125);
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'>` +
    `<filter id='f' x='-20%' y='-20%' width='140%' height='140%'><feGaussianBlur stdDeviation='1.9'/></filter>` +
    `<path d='M0 0H64V64H0Z' fill='${base}'/><g filter='url(#f)'>` +
    `<path d='${ribbon(0.62, angle + 1.15, 0.1, twist)}' fill='${deep}' fill-opacity='.75'/>` +
    `<path d='${ribbon(0.4, angle, 0, twist)}' fill='${light}' fill-opacity='.92'/>` +
    `<path d='${ribbon(0.13, angle - 0.1, 0.1, twist)}' fill='${core}' fill-opacity='.95'/>` +
    `</g></svg>`;
  return (
    `radial-gradient(95% 95% at 32% 24%, rgb(255 255 255 / 0.62), rgb(255 255 255 / 0.12) 22%, rgb(255 255 255 / 0) 55%, ${deep}8c), ` +
    `url("data:image/svg+xml,${encodeURIComponent(svg).replace(/'/g, "%27")}")`
  );
}

/** Le cifre scorrono una per una, solo quelle che cambiano. */
function RollingTime({ text, still }: { text: string; still: boolean }) {
  const chars = [...text];
  return (
    <span aria-hidden="true" className="inline-flex tabular-nums">
      {chars.map((ch, i) => (
        <span key={chars.length - 1 - i} className="relative inline-block">
          <AnimatePresence initial={false} mode="popLayout">
            <motion.span
              key={ch}
              className="inline-block"
              initial={{ opacity: 0, y: still ? 0 : "55%" }}
              animate={{ opacity: 1, y: 0, transition: { duration: 0.24 } }}
              exit={{
                opacity: 0,
                y: still ? 0 : "-55%",
                transition: { duration: 0.17 },
              }}
            >
              {ch}
            </motion.span>
          </AnimatePresence>
        </span>
      ))}
    </span>
  );
}

const BODY = "absolute inset-0 bg-zinc-950 dark:bg-zinc-50";
const INK = "text-white dark:text-zinc-950";
const PRESS =
  "pointer-events-auto absolute cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:pointer-events-none";

function DropAction({
  action,
  index,
  frame,
  live,
}: {
  action: PillAction;
  index: number;
  frame: MotionValue<Frame>;
  live: boolean;
}) {
  const opacity = useTransform(frame, (f) => f.dropO[index]);
  const y = useTransform(frame, (f) => f.drops[index].t - DROPS[index].t);
  return (
    <motion.button
      type="button"
      title={action.ariaLabel ?? action.label}
      aria-label={action.ariaLabel ?? action.label}
      aria-pressed={action.expanded === undefined ? !!action.on : undefined}
      aria-expanded={action.expanded}
      disabled={!live || action.disabled}
      onClick={action.onPress}
      className={cn(
        PRESS,
        INK,
        "flex items-center justify-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium transition-colors [&_svg]:size-4 [&_svg]:shrink-0",
        action.on
          ? "bg-white/25 dark:bg-zinc-950/20"
          : "hover:bg-white/15 dark:hover:bg-zinc-950/10",
      )}
      style={{
        left: DROPS[index].l,
        top: DROPS[index].t,
        width: 108,
        height: 40,
        opacity,
        y,
      }}
    >
      {action.icon}
      <span className="truncate">{action.label}</span>
    </motion.button>
  );
}

function Island({
  call,
  open,
  onClosed,
  actions = [],
  panel,
  level,
  compactIcon,
  avatar,
  onAccept,
  onHangup,
  labels,
  className,
}: Omit<PillIslandProps, "call"> & {
  call: PillCall;
  open: boolean;
  onClosed: () => void;
}) {
  const still = !!useReducedMotion();
  const goo = `goo-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const incoming = call.phase === "incoming";
  const active = open && call.phase === "active";
  const recording = call.phase === "recording";
  const twoButtons = incoming || recording;
  const live = active || (open && recording);

  const [wantsCompact, setWantsCompact] = useState(false);
  if (wantsCompact && !active) setWantsCompact(false);
  const compact = wantsCompact && active;

  const p = useProgress(open, open ? 0.85 : 0.5, 0, still, (on) => {
    if (!on) onClosed();
  });
  const a = useProgress(!twoButtons, 0.5, twoButtons ? 0 : 1, still);
  const d = useProgress(live, 0.7, 0, still);
  const m = useProgress(compact, 0.5, 0, still);
  const frame = useTransform([p, a, d, m], ([pv, av, dv, mv]: number[]) =>
    frameOf(pv, av, dv, mv),
  );
  // Il filtro che fonde le gocce costa: acceso solo mentre qualcosa si muove.
  const filter = useTransform([p, d, m], (values: number[]) =>
    values.some((v) => v > 0 && v < 1) ? `url(#${goo})` : "none",
  );

  const halo = useMotionValue(1);
  useEffect(() => {
    if (!live || !level || still) {
      halo.set(1);
      return;
    }
    let run: { stop: () => void } | undefined;
    const id = window.setInterval(() => {
      run?.stop();
      run = animate(halo, 1 + 0.14 * clamp01(level()), {
        duration: 0.19,
        ease: "easeInOut",
      });
    }, 190);
    return () => {
      window.clearInterval(id);
      run?.stop();
    };
  }, [live, level, still, halo]);

  // Con una finestra aperta sotto, premere l'isola non deve chiuderla: le
  // finestre ascoltano i clic «fuori» sul documento.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = root.current;
    const keep = (event: Event) => event.stopPropagation();
    node?.addEventListener("pointerdown", keep);
    return () => node?.removeEventListener("pointerdown", keep);
  }, []);

  const callClip = useTransform(frame, (f) => clip(f.call));
  const timeClip = useTransform(frame, (f) => clip(f.time));
  const drop0 = useTransform(frame, (f) => clip(f.drops[0]));
  const drop1 = useTransform(frame, (f) => clip(f.drops[1]));
  const drop2 = useTransform(frame, (f) => clip(f.drops[2]));
  const dropClips = [drop0, drop1, drop2];
  const shellO = useTransform(frame, (f) => f.shellO);
  const avatarX = useTransform(frame, (f) => f.avatarX);
  const avatarScale = useTransform(frame, (f) => f.avatarScale);
  const avatarO = useTransform(frame, (f) => f.avatarO);
  const haloO = useTransform(frame, (f) => f.haloO);
  const textX = useTransform(frame, (f) => f.textX);
  const textO = useTransform(frame, (f) => f.textO);
  const timeO = useTransform(frame, (f) => f.timeO);
  const declineX = useTransform(
    frame,
    (f) => lerp(DECLINE_X, ACCEPT_X, f.merge) - BUTTON / 2,
  );
  const declineScale = useTransform(frame, (f) => f.decline.scale);
  const declineO = useTransform(frame, (f) => f.decline.o);
  const crossO = useTransform(frame, (f) => 1 - f.merge);
  const acceptScale = useTransform(frame, (f) => f.accept.scale);
  const acceptO = useTransform(frame, (f) => f.accept.o);
  const redO = useTransform(frame, (f) => f.merge);
  const handset = useTransform(frame, (f) => 135 * f.merge);

  const shownActions = actions.slice(0, DROPS.length);
  const buttonsLive = open && !compact && call.phase !== "ending";

  return (
    <div
      ref={root}
      role="group"
      aria-label={labels.status}
      data-slot="pill-island"
      data-phase={open ? call.phase : "closing"}
      data-compact={compact}
      // Disegno a coordinate fisse: resta uguale anche con la pagina in arabo.
      dir="ltr"
      className={cn(
        "pointer-events-none relative shrink-0 select-none max-[359px]:[zoom:0.86]",
        className,
      )}
      style={{ width: W, height: recording ? CALL_FULL.b : H }}
    >
      <svg aria-hidden="true" width="0" height="0" className="absolute">
        <defs>
          <filter
            id={goo}
            x="-30%"
            y="-80%"
            width="160%"
            height="260%"
            colorInterpolationFilters="sRGB"
          >
            <feGaussianBlur in="SourceGraphic" stdDeviation="5" result="blur" />
            <feColorMatrix
              in="blur"
              mode="matrix"
              values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -10"
            />
          </filter>
        </defs>
      </svg>

      <motion.div
        className="absolute inset-x-0 top-0"
        style={{ height: H, opacity: shellO }}
      >
        <div
          className="absolute inset-0"
          style={{ filter: "drop-shadow(0 12px 14px rgb(0 0 0 / 0.24))" }}
        >
          <motion.div className="absolute inset-0" style={{ filter }}>
            <motion.div className={BODY} style={{ clipPath: timeClip }} />
            <motion.div className={BODY} style={{ clipPath: callClip }} />
            {shownActions.map((action, i) => (
              <motion.div
                key={action.id}
                className={BODY}
                style={{ clipPath: dropClips[i] }}
              />
            ))}
          </motion.div>
        </div>

        <div className={cn("absolute inset-0", INK)}>
          <motion.div
            aria-hidden="true"
            className="absolute left-0 top-[14px] grid size-[52px] place-items-center rounded-full bg-white/15 dark:bg-zinc-950/10 [&_svg]:size-6"
            style={{
              x: avatarX,
              scale: avatarScale,
              opacity: avatarO,
              backgroundImage: avatar ? undefined : marble(call.name),
            }}
          >
            {avatar}
            <motion.span
              className={cn(
                "absolute -inset-[5px] rounded-full border-2",
                recording ? "border-red-500" : "border-emerald-500",
              )}
              style={{ opacity: haloO, scale: halo }}
            />
          </motion.div>
          <motion.div
            className="absolute left-0 top-[17px] flex flex-col gap-1"
            style={{ x: textX, opacity: textO, width: twoButtons && onHangup ? 132 : 188 }}
          >
            <span
              dir="auto"
              className="truncate text-base font-semibold leading-6 tracking-tight"
            >
              {call.name}
            </span>
            <span className="flex h-4 items-center gap-1 text-[13px] leading-none opacity-75">
              {call.time ? (
                <>
                  <RollingTime text={call.time} still={still} />
                  {call.note && (
                    <span className="truncate">
                      {recording ? call.note : `· ${call.note}`}
                    </span>
                  )}
                  {active && (
                    <ChevronUp
                      aria-hidden="true"
                      className="size-3.5 shrink-0"
                    />
                  )}
                </>
              ) : (
                <span dir="auto" className="truncate leading-4">
                  {call.note}
                </span>
              )}
            </span>
          </motion.div>
          <motion.div
            aria-hidden="true"
            className="absolute top-4 flex h-12 items-center gap-2 text-[17px] font-semibold leading-none [&_svg]:size-[18px] [&_svg]:shrink-0"
            style={{ left: TIME_COMPACT.l + 15, opacity: timeO }}
          >
            {compactIcon ?? <Phone />}
            {compact && call.time && (
              <RollingTime text={call.time} still={still} />
            )}
          </motion.div>
        </div>

        {active && (
          <button
            type="button"
            title={compact ? labels.expand : labels.minimize}
            aria-label={compact ? labels.expand : labels.minimize}
            aria-expanded={!compact}
            onClick={() => setWantsCompact(!compact)}
            className={cn(PRESS, "rounded-full")}
            style={
              compact
                ? { left: 91, top: 16, width: 162, height: 48 }
                : { left: 0, top: 0, width: 270, height: 80 }
            }
          />
        )}

        {onHangup && <motion.button
          type="button"
          title={labels.decline}
          disabled={!buttonsLive || !twoButtons}
          aria-hidden={!twoButtons || undefined}
          onClick={onHangup}
          className={cn(
            PRESS,
            "left-0 top-[17px] grid place-items-center rounded-full text-white",
            recording
              ? "bg-white/15 dark:bg-zinc-950/10 dark:text-zinc-950"
              : "bg-red-600",
          )}
          style={{
            x: declineX,
            width: BUTTON,
            height: BUTTON,
            scale: declineScale,
            opacity: declineO,
          }}
        >
          <motion.span style={{ opacity: crossO }}>
            <X aria-hidden="true" className="size-5" />
          </motion.span>
          {twoButtons && <span className="sr-only">{labels.decline}</span>}
        </motion.button>}
        <motion.button
          type="button"
          title={twoButtons ? labels.accept : labels.hangup}
          disabled={!buttonsLive}
          onClick={twoButtons ? onAccept : onHangup}
          className={cn(
            PRESS,
            "left-0 top-[17px] grid place-items-center overflow-hidden rounded-full text-white",
            recording ? "bg-red-600" : "bg-emerald-600",
          )}
          style={{
            x: ACCEPT_X - BUTTON / 2,
            width: BUTTON,
            height: BUTTON,
            scale: acceptScale,
            opacity: acceptO,
          }}
        >
          <motion.span
            aria-hidden="true"
            className="absolute inset-0 bg-red-600"
            style={{ opacity: redO }}
          />
          <motion.span className="relative" style={{ rotate: handset }}>
            {recording ? (
              <Square aria-hidden="true" className="size-4 fill-current" />
            ) : (
              <Phone aria-hidden="true" className="size-5" />
            )}
          </motion.span>
          <span className="sr-only">
            {twoButtons ? labels.accept : labels.hangup}
          </span>
        </motion.button>

        {shownActions.map((action, i) => (
          <DropAction
            key={action.id}
            action={action}
            index={i}
            frame={frame}
            live={active && !compact}
          />
        ))}

        <AnimatePresence>
          {panel && active && !compact && (
            <motion.div
              className={cn(
                "pointer-events-auto absolute inset-x-0 mx-auto w-fit origin-top rounded-3xl bg-zinc-950 p-3 shadow-2xl dark:bg-zinc-50",
                INK,
              )}
              style={{ top: H + 10 }}
              initial={{ opacity: 0, scale: still ? 1 : 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: still ? 1 : 0.9 }}
              transition={{ duration: 0.18 }}
            >
              {panel}
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
      <span role="status" aria-live="polite" className="sr-only">
        {open ? labels.status : ""}
      </span>
    </div>
  );
}

export function PillIsland(props: PillIslandProps) {
  const [last, setLast] = useState<PillCall | null>(props.call);
  // L'ultima chiamata resta in mano finché l'isola non ha finito di chiudersi.
  if (props.call && props.call !== last) setLast(props.call);
  const call = props.call ?? last;
  if (!call) return null;
  return (
    <Island
      {...props}
      call={call}
      open={!!props.call}
      onClosed={() => setLast(null)}
    />
  );
}
