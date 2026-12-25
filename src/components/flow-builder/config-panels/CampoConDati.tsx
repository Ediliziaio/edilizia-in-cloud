/**
 * Un campo di testo in cui i dati da riempire si leggono per nome: «Buongiorno [Nome contatto]», mai
 * «{{contatto.first_name}}». Nel passo resta scritto il segnaposto di sempre: cambia solo come si vede.
 */
import { useCallback, useEffect, useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { nomeCampo } from "@/lib/automations/fraseAutomazione";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const SEGNAPOSTO = /\{\{\s*[^{}]+?\s*\}\}/g;

/** Il testo da salvare, riletto dal campo. */
export function testoDelCampo(radice: globalThis.Node): string {
  let testo = "";
  radice.childNodes.forEach((n) => {
    if (n.nodeType === 3) testo += n.textContent ?? "";
    else if (n instanceof HTMLElement) {
      if (n.dataset.dato) testo += n.dataset.dato;
      else if (n.tagName === "BR") testo += "\n";
      else testo += (n.tagName === "DIV" && testo ? "\n" : "") + testoDelCampo(n);
    }
  });
  return testo;
}

export function CampoConDati({ value, onChange, etichetta, segnaposto, righe = 1, dati, className }: {
  value: string;
  onChange: (testo: string) => void;
  /** Il nome del campo per chi usa un lettore di schermo. */
  etichetta: string;
  segnaposto?: string;
  righe?: number;
  /** Il bottone «Dati da inserire»: riceve la funzione che scrive il dato dove c'è il cursore. */
  dati?: (inserisci: (tag: string) => void) => ReactNode;
  className?: string;
}) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const scritto = useRef<string | null>(null);
  const cursore = useRef<Range | null>(null);

  const pezzo = useCallback((tag: string) => {
    const span = document.createElement("span");
    span.contentEditable = "false";
    span.dataset.dato = tag;
    span.className = "mx-px inline-block rounded bg-primary/10 px-1 text-primary";
    span.textContent = t(nomeCampo(tag));
    return span;
  }, [t]);

  // Si riscrive solo quando il testo cambia da fuori (Annulla, un modello scelto): mentre si scrive il cursore non si tocca.
  useEffect(() => {
    const el = ref.current;
    if (!el || scritto.current === value) return;
    scritto.current = value;
    cursore.current = null;
    const pezzi: (globalThis.Node | string)[] = [];
    let da = 0;
    for (const m of value.matchAll(SEGNAPOSTO)) {
      pezzi.push(value.slice(da, m.index), pezzo(m[0]));
      da = m.index + m[0].length;
    }
    pezzi.push(value.slice(da));
    el.replaceChildren(...pezzi.filter((p) => p !== ""));
  }, [value, pezzo]);

  const leggi = () => {
    // Chrome lascia un a capo invisibile in fondo: in un campo di una riga sola non va salvato.
    const testo = righe > 1 ? testoDelCampo(ref.current!) : testoDelCampo(ref.current!).replace(/\n+/g, " ").replace(/^ $/, "");
    if (testo === scritto.current) return;
    scritto.current = testo;
    onChange(testo);
  };
  const ricorda = () => {
    const s = window.getSelection();
    if (s?.rangeCount && ref.current?.contains(s.anchorNode)) cursore.current = s.getRangeAt(0).cloneRange();
  };
  const inserisci = (tag: string) => {
    const el = ref.current!;
    const r = cursore.current && el.contains(cursore.current.startContainer) ? cursore.current : null;
    const span = pezzo(tag);
    if (r) { r.deleteContents(); r.insertNode(span); } else el.append(span);
    const dopo = document.createRange();
    dopo.setStartAfter(span);
    dopo.collapse(true);
    cursore.current = dopo;
    leggi();
    requestAnimationFrame(() => {
      el.focus();
      const s = window.getSelection();
      s?.removeAllRanges();
      s?.addRange(dopo);
    });
  };

  return (
    <div className="space-y-1.5">
      <div
        ref={ref}
        role="textbox"
        tabIndex={0}
        aria-label={etichetta}
        aria-multiline={righe > 1}
        contentEditable
        suppressContentEditableWarning
        data-segnaposto={segnaposto ?? ""}
        onInput={leggi}
        onKeyUp={ricorda}
        onMouseUp={ricorda}
        onBlur={ricorda}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          if (righe > 1) document.execCommand("insertLineBreak");
        }}
        onPaste={(e) => {
          e.preventDefault();
          document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
        }}
        onDrop={(e) => e.preventDefault()}
        style={{ minHeight: righe > 1 ? `${righe * 1.4 + 1}rem` : undefined }}
        className={cn(
          "w-full whitespace-pre-wrap break-words rounded-md border border-input bg-background px-3 py-2 text-sm leading-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          !value && "before:pointer-events-none before:text-muted-foreground before:content-[attr(data-segnaposto)]",
          className,
        )}
      />
      {dati && <Dati mostra={dati} inserisci={inserisci} />}
    </div>
  );
}

function Dati({ mostra, inserisci }: { mostra: (inserisci: (tag: string) => void) => ReactNode; inserisci: (tag: string) => void }) {
  return <>{mostra(inserisci)}</>;
}
