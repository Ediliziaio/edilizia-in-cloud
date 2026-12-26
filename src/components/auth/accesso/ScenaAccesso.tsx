/**
 * La scena accanto al modulo: il nostro logo al centro e, intorno, le aree del gestionale su due orbite inclinate
 * che seguono appena il mouse.
 *
 * Solo CSS (scenaAccesso.css): il giro lo fa la scheda grafica, JavaScript scrive due numeri quando il mouse si muove.
 * Si ferma con la scheda del browser nascosta, con «riduci movimento», col risparmio dati e sui computer che non ce la fanno
 * (pochi processori, oppure meno di ~24 disegni al secondo misurati all'inizio): resta ferma e leggibile.
 * Le due orbite girano insieme, sfalsate di mezzo passo: così le schede non si coprono mai fra loro e non passano sul logo.
 * Il logo è quello ufficiale, intero: sta fuori dal piano che si inclina, così resta sempre dritto e nelle sue proporzioni.
 * È un ornamento: chi usa il lettore di schermo non la incontra.
 */
import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  BookOpen, Building2, CalendarClock, CalendarDays, CalendarRange, Camera, ClipboardList, Clock, CreditCard, FileSignature, FileStack, FileText, HardHat,
  Landmark, LifeBuoy, Link2, NotebookPen, Palette, Ruler, Settings, ShieldCheck, Store, TrendingUp, Truck, Users, Wallet, Warehouse, type LucideIcon,
} from "lucide-react";
import ediliziaLogo from "@/assets/edilizia-in-cloud-logo.webp";
import type { Porta } from "./porte";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import "./scenaAccesso.css";

type Area = readonly [nome: string, icona: LucideIcon];

/** Stesse icone del menu, dove la voce c'è (sidebarConfig.ts). Prima metà sull'orbita vicina, seconda su quella larga. */
const AREE: Record<Porta, readonly Area[]> = {
  azienda: [["Commesse", ClipboardList], ["Preventivi", FileSignature], ["Rapportini", NotebookPen], ["Magazzino", Warehouse],
    ["Programmazione", CalendarRange], ["Fatture", FileText], ["SAL", Ruler], ["Mezzi", Truck]],
  lavori: [["Timbrature", Clock], ["Rapportini", NotebookPen], ["Foto", Camera], ["Calendario", CalendarDays], ["Mezzi", Truck], ["Sicurezza", ShieldCheck]],
  clienti: [["Lavori", HardHat], ["Documenti", FileText], ["Foto", Camera], ["Appuntamenti", CalendarDays], ["Pagamenti", CreditCard], ["Assistenza", LifeBuoy]],
  commercialista: [["Imprese", Building2], ["Fatture", FileText], ["Prima nota", BookOpen], ["Tesoreria", Landmark], ["Scadenze", CalendarClock], ["Documenti", FileStack]],
  produttore: [["Rivenditori", Store], ["Marchio", Palette], ["Fatturazione", FileText], ["Impostazioni", Settings]],
  partner: [["Link", Link2], ["Clienti", Users], ["Andamento", TrendingUp], ["Commissioni", Wallet], ["Pagamenti", Landmark], ["Materiali", FileStack]],
  admin: [["Aziende", Building2], ["Utenti", Users], ["Assistenza", LifeBuoy], ["Abbonamenti", CreditCard], ["Sicurezza", ShieldCheck], ["Impostazioni", Settings]],
};

/** Quanto spazio occupa la scena a grandezza naturale: serve a farla stare in qualunque pannello. */
const LARGA = 890, ALTA = 640;

function computerDebole(): boolean {
  const n = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  return (n.hardwareConcurrency ?? 8) <= 2 || (n.deviceMemory ?? 8) <= 2 || !!n.connection?.saveData;
}

export default function ScenaAccesso({ porta }: { porta: Porta }) {
  const t = useT();
  const riquadro = useRef<HTMLDivElement>(null);
  const [ferma, setFerma] = useState(() => computerDebole() || window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [nascosta, setNascosta] = useState(false);

  // La grandezza, senza far ridisegnare React.
  useEffect(() => {
    const el = riquadro.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const misura = new ResizeObserver(([r]) => {
      const { width, height } = r.contentRect;
      el.style.setProperty("--grandezza", String(Math.max(0.4, Math.min(width / LARGA, height / ALTA, 1.25)).toFixed(3)));
    });
    misura.observe(el);
    return () => misura.disconnect();
  }, []);

  useEffect(() => {
    const guarda = () => setNascosta(document.hidden);
    guarda();
    document.addEventListener("visibilitychange", guarda);
    return () => document.removeEventListener("visibilitychange", guarda);
  }, []);

  // Il computer ce la fa? Quaranta disegni, dopo l'entrata.
  useEffect(() => {
    if (ferma) return;
    let giro = 0, n = 0, inizio = 0;
    const conta = (ora: number) => {
      if (document.hidden) return;
      if (!n) inizio = ora;
      if (++n <= 40) { giro = requestAnimationFrame(conta); return; }
      if ((ora - inizio) / 40 > 42) setFerma(true);
    };
    const attesa = setTimeout(() => { giro = requestAnimationFrame(conta); }, 1200);
    return () => { clearTimeout(attesa); cancelAnimationFrame(giro); };
  }, [ferma]);

  // Il mouse, su tutto il pannello: al massimo una scrittura per disegno, l'inseguimento morbido lo fa il CSS.
  useEffect(() => {
    const el = riquadro.current, pannello = el?.closest("aside");
    if (ferma || !el || !pannello) return;
    let giro = 0;
    const scrivi = (x: number, y: number) => {
      cancelAnimationFrame(giro);
      giro = requestAnimationFrame(() => { el.style.setProperty("--mx", x.toFixed(3)); el.style.setProperty("--my", y.toFixed(3)); });
    };
    const muove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const r = pannello.getBoundingClientRect();
      scrivi((e.clientX - r.left) / r.width - 0.5, (e.clientY - r.top) / r.height - 0.5);
    };
    const esce = () => scrivi(0, 0);
    pannello.addEventListener("pointermove", muove);
    pannello.addEventListener("pointerleave", esce);
    return () => { cancelAnimationFrame(giro); pannello.removeEventListener("pointermove", muove); pannello.removeEventListener("pointerleave", esce); };
  }, [ferma]);

  const aree = AREE[porta];
  const meta = Math.ceil(aree.length / 2);
  return (
    <div ref={riquadro} aria-hidden="true" className="scena-accesso" data-ferma={ferma || undefined} data-nascosta={nascosta || undefined}>
      <div className="scena-accesso__piano">
        {[aree.slice(0, meta), aree.slice(meta)].map((gruppo, orbita) => (
          <div key={orbita} className="scena-accesso__orbita" data-orbita={orbita}>
            <div className="scena-accesso__anello" />
            <div className="scena-accesso__giro">
              {gruppo.map(([nome, Icona], i) => (
                <div key={nome} className="scena-accesso__posto" style={{ "--angolo": `${(360 / gruppo.length) * (i + (orbita ? 0.5 : 0)) + 20}deg` } as CSSProperties}>
                  <div className="scena-accesso__contro">
                    <div className="scena-accesso__scheda"><Icona strokeWidth={1.75} /><span>{t(nome)}</span></div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="scena-accesso__centro"><img src={ediliziaLogo} alt="" width={720} height={174} decoding="async" draggable={false} /></div>
    </div>
  );
}
