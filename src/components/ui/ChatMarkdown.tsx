/**
 * ChatMarkdown — renderer markdown leggero per i messaggi di chat AI.
 *
 * Niente dipendenze esterne (no react-markdown). Gestisce gli elementi
 * che le risposte AI usano davvero:
 *   - Heading ### / ## / # → h3/h2/h1 (semantica + tipografia chat)
 *   - **bold** / __bold__
 *   - *italic* / _italic_
 *   - `inline code` e blocchi ```code```
 *   - Liste numerate "1. " e bullet "- " / "* "
 *   - [link](url)
 *   - --- → divider
 *   - Tabelle markdown semplici (| col1 | col2 |)
 *   - Marker citation [S1] / [S2+] → riferimento statico discreto (per MP-03)
 *
 * Le righe rimangono in flusso compatto adatto al bubble chat.
 * Sicurezza: no innerHTML grezzo. Solo React nodes.
 */
import React from "react";
import type { JSX } from "react";
import { Link, useInRouterContext } from "react-router-dom";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface ChatMarkdownSource {
  id: string;          // "S1", "S2"
  scope?: "universal" | "company";
  area?: string;
  source_type?: string;
  title: string;
  similarity: number;  // 0..1
  snippet?: string;    // primi 500 char
}

interface Props {
  content: string;
  className?: string;
  /** Sources RAG mantenute per compatibilita' dati, senza tooltip in chat. */
  sources?: ChatMarkdownSource[];
  /** Short AI comparisons become labelled rows on phones; other chats keep their tables. */
  mobileCards?: boolean;
}

// Grafico/infografica in chat: lazy → recharts entra nel bundle solo se servono.
const SilvioChartBlock = React.lazy(() => import("@/components/silvio/SilvioChartBlock"));
const SilvioInfographicBlock = React.lazy(() => import("@/components/silvio/SilvioInfographicBlock"));
const SilvioImageJob = React.lazy(() => import("@/components/silvio/SilvioImageJob"));

/** ImageFence — rende un blocco ```silvio-image``` (con {"job_id":"…"} o un uuid)
 *  come immagine generata live da Silvio (polling sul job). */
function ImageFence({ raw }: { raw: string }) {
  let jobId: string;
  const t = raw.trim();
  try {
    const o = JSON.parse(t) as { job_id?: string; jobId?: string; id?: string };
    jobId = String(o?.job_id ?? o?.jobId ?? o?.id ?? "");
  } catch {
    jobId = t.replace(/["'`]/g, "").trim();
  }
  if (!/^[0-9a-f-]{20,}$/i.test(jobId)) {
    return (
      <pre className="my-2 px-3 py-2 bg-slate-900 text-slate-100 rounded-md text-[11px] overflow-x-auto whitespace-pre-wrap">
        <code>{raw}</code>
      </pre>
    );
  }
  return (
    <React.Suspense fallback={<div className="my-3 h-[220px] max-w-md rounded-xl border border-slate-200 bg-slate-50 animate-pulse" />}>
      <SilvioImageJob jobId={jobId} />
    </React.Suspense>
  );
}

/** InfographicFence — rende un blocco ```infografica``` come card KPI brandizzata. */
function InfographicFence({ raw }: { raw: string }) {
  let spec: unknown;
  try { spec = JSON.parse(raw); } catch { spec = null; }
  if (!spec || typeof spec !== "object") {
    return (
      <pre className="my-2 px-3 py-2 bg-slate-900 text-slate-100 rounded-md text-[11px] overflow-x-auto whitespace-pre-wrap">
        <code>{raw}</code>
      </pre>
    );
  }
  return (
    <React.Suspense fallback={<div className="my-3 h-[120px] rounded-xl border border-slate-200 bg-slate-50 animate-pulse" />}>
      <SilvioInfographicBlock spec={spec as React.ComponentProps<typeof SilvioInfographicBlock>["spec"]} />
    </React.Suspense>
  );
}

/**
 * ChartFence — rende un blocco ```chart``` come grafico. Se il JSON non è
 * valido, ricade su un code-block (mostra comunque i dati, niente crash).
 */
function ChartFence({ raw }: { raw: string }) {
  let spec: unknown;
  try { spec = JSON.parse(raw); } catch { spec = null; }
  if (!spec || typeof spec !== "object") {
    return (
      <pre className="my-2 px-3 py-2 bg-slate-900 text-slate-100 rounded-md text-[11px] overflow-x-auto whitespace-pre-wrap">
        <code>{raw}</code>
      </pre>
    );
  }
  return (
    <React.Suspense fallback={<div className="my-3 h-[240px] rounded-lg border border-slate-200 bg-slate-50 animate-pulse" />}>
      <SilvioChartBlock spec={spec as React.ComponentProps<typeof SilvioChartBlock>["spec"]} />
    </React.Suspense>
  );
}

// Context per passare le sources ai render inline (evita prop drilling)
const SourcesCtx = React.createContext<ChatMarkdownSource[] | undefined>(undefined);

export function ChatMarkdown({ content, className, sources, mobileCards = false }: Props) {
  if (!content) return null;
  return (
    <SourcesCtx.Provider value={sources}>
      <div className={className}>{renderBlocks(content, mobileCards)}</div>
    </SourcesCtx.Provider>
  );
}

// ─────────────────────────────────────────────────────────────────────────
// Block-level
// ─────────────────────────────────────────────────────────────────────────
function renderBlocks(text: string, mobileCards = false): React.ReactNode[] {
  const lines = text.split("\n");
  const out: React.ReactNode[] = [];
  let i = 0;
  let key = 0;

  const flushPara = (paraLines: string[]) => {
    if (paraLines.length === 0) return;
    out.push(
      // A capo singolo = riga nuova, come in ogni chat. Unite con uno spazio,
      // «Cosa: … / Quando: … / Assegnata a: …» diventavano un unico blocco.
      <p key={`p-${key++}`} className="my-1 leading-relaxed">
        {paraLines.map((riga, idx) => (
          <React.Fragment key={idx}>
            {idx > 0 && <br />}
            {renderInline(riga)}
          </React.Fragment>
        ))}
      </p>,
    );
  };

  let para: string[] = [];
  // «Fonti» in fondo alla risposta: su mobile è una nota a piè di pagina,
  // non un titolo in grassetto con un elenco grande quanto il testo.
  let inFonti = false;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Code fence (con lingua: ```chart / ```grafico → grafico, altrimenti code)
    if (/^```/.test(trimmed)) {
      flushPara(para); para = [];
      const lang = trimmed.slice(3).trim().toLowerCase();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // skip closing fence
      const raw = codeLines.join("\n");
      if (lang === "chart" || lang === "grafico") {
        out.push(<ChartFence key={`chart-${key++}`} raw={raw} />);
      } else if (lang === "infografica" || lang === "infographic") {
        out.push(<InfographicFence key={`info-${key++}`} raw={raw} />);
      } else if (lang === "silvio-image" || lang === "immagine") {
        out.push(<ImageFence key={`img-${key++}`} raw={raw} />);
      } else {
        out.push(
          <pre key={`code-${key++}`} className="my-2 px-3 py-2 bg-slate-900 text-slate-100 rounded-md text-[11px] overflow-x-auto whitespace-pre-wrap">
            <code>{raw}</code>
          </pre>,
        );
      }
      continue;
    }

    // Divider
    if (/^---+$/.test(trimmed) || /^\*\*\*+$/.test(trimmed)) {
      flushPara(para); para = [];
      out.push(<hr key={`hr-${key++}`} className="my-2 border-slate-200" />);
      i++; continue;
    }

    if (/^(?:#{1,6}\s*)?\**\s*fonti\s*\**:?\s*\**$/i.test(trimmed)) {
      flushPara(para); para = [];
      inFonti = true;
      out.push(
        <p key={`fonti-${key++}`} className="mt-2 mb-0.5 text-sm font-semibold text-slate-800 max-sm:mt-1.5 max-sm:text-[11px] max-sm:font-medium max-sm:uppercase max-sm:tracking-wide max-sm:text-slate-400">
          Fonti
        </p>,
      );
      i++; continue;
    }

    // Heading
    const heading = /^(#{1,6})\s+(.+?)\s*$/.exec(trimmed);
    if (heading) {
      flushPara(para); para = [];
      const level = heading[1].length;
      const txt = heading[2];
      const cls =
        level === 1 ? "text-base font-bold text-slate-900 mt-3 mb-1" :
        level === 2 ? "text-sm font-bold text-slate-900 mt-2.5 mb-1" :
        level === 3 ? "text-sm font-semibold text-slate-800 mt-2 mb-0.5" :
        "text-xs font-semibold text-slate-700 mt-1.5";
      const Tag = (`h${Math.min(level, 6)}`) as keyof JSX.IntrinsicElements;
      out.push(<Tag key={`h-${key++}`} className={cls}>{renderInline(txt)}</Tag>);
      i++; continue;
    }

    // Tabella markdown semplice (header + separator + body)
    if (line.includes("|") && i + 1 < lines.length && /^[\s|:-]+$/.test(lines[i + 1].trim()) && lines[i + 1].includes("|")) {
      flushPara(para); para = [];
      const headerCells = parseTableRow(line);
      // Su un telefono una tabella fino a sei colonne diventa un elenco di schede: con lo
      // scorrimento laterale l'importo, che è l'ultima colonna, restava fuori dallo schermo.
      const cards = mobileCards && headerCells.length <= 6;
      const allineamenti = parseTableRow(lines[i + 1]);
      const bodyRows: string[][] = [];
      i += 2; // skip header + separator
      while (i < lines.length && lines[i].includes("|") && lines[i].trim().length > 0) {
        bodyRows.push(parseTableRow(lines[i]));
        i++;
      }
      const colonne = headerCells.map((_, ci) => ({
        destra: /^-+:$/.test(allineamenti[ci] ?? "") || colonnaDiNumeri(bodyRows, ci),
        intera: colonnaCorta(bodyRows, ci),
      }));
      // Sul telefono l'ultima colonna di numeri (di solito l'importo) sta accanto al nome.
      const inEvidenza = colonne.reduce((ultima, c, ci) => (ci > 0 && c.destra ? ci : ultima), -1);
      out.push(
        <div key={`tbl-${key++}`} className={cn("my-2 overflow-x-auto rounded-lg border border-slate-200", cards && "max-sm:overflow-visible max-sm:rounded-none max-sm:border-0")}>
          <table role="table" className={cn("tabella-libera w-full border-collapse text-[13px] leading-5 [overflow-wrap:normal]", cards && "max-sm:block max-sm:text-sm")}>
            <thead role="rowgroup" className={cards ? "max-sm:sr-only" : undefined}>
              <tr role="row">
                {headerCells.map((c, idx) => (
                  <th role="columnheader" scope="col" key={idx} className={cn("whitespace-nowrap border-b border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left text-xs font-medium text-slate-500", colonne[idx].destra && "text-right")}>
                    {renderInline(c)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody role="rowgroup" className={cards ? "max-sm:grid max-sm:divide-y max-sm:divide-slate-200 dark:max-sm:divide-slate-700 max-sm:rounded-lg max-sm:border max-sm:border-slate-200 dark:max-sm:border-slate-700" : undefined}>
              {bodyRows.map((row, ri) => (
                <tr role="row" key={ri} className={cn("border-t border-slate-100 dark:border-slate-700 first:border-t-0", cards && "max-sm:flex max-sm:flex-wrap max-sm:items-baseline max-sm:gap-x-3 max-sm:gap-y-0.5 max-sm:px-3 max-sm:py-2")}>
                  {cards && inEvidenza > 0 && headerCells.length > 2 && <td aria-hidden="true" className="hidden max-sm:order-2 max-sm:block max-sm:h-0 max-sm:basis-full max-sm:p-0" />}
                  {row.map((c, ci) => (
                    <td role="cell" key={ci} className={cn(
                      "px-2.5 py-1.5 align-top",
                      colonne[ci]?.destra && "text-right tabular-nums",
                      colonne[ci]?.intera && "whitespace-nowrap",
                      cards && "max-sm:block max-sm:p-0",
                      cards && ci === 0 && "max-sm:order-first max-sm:min-w-0 max-sm:flex-1 max-sm:basis-1/2 max-sm:font-semibold max-sm:text-slate-900 dark:max-sm:text-slate-100 max-sm:[overflow-wrap:anywhere]",
                      // L'importo resta sulla riga del nome; order lo porta prima delle altre celle.
                      cards && ci === inEvidenza && "max-sm:order-1 max-sm:shrink-0 max-sm:font-semibold max-sm:text-slate-900 dark:max-sm:text-slate-100",
                      cards && ci > 0 && ci !== inEvidenza && "max-sm:order-3 max-sm:text-left max-sm:text-[13px] max-sm:text-slate-600 dark:max-sm:text-slate-300",
                    )}>
                      {cards && ci > 0 && ci !== inEvidenza && headerCells[ci] && <span aria-hidden="true" className="text-slate-500 sm:hidden">{renderInline(headerCells[ci])}: </span>}
                      {renderInline(c)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Lista bullet o numerata
    const isBullet = /^\s*[-*]\s+/.test(line);
    const isNumbered = /^\s*\d+\.\s+/.test(line);
    if (isBullet || isNumbered) {
      flushPara(para); para = [];
      const items: string[] = [];
      const ordered = isNumbered;
      while (i < lines.length) {
        const l = lines[i];
        const m = ordered ? /^\s*\d+\.\s+(.+)$/.exec(l) : /^\s*[-*]\s+(.+)$/.exec(l);
        if (!m) break;
        items.push(m[1]);
        i++;
      }
      const ListTag = ordered ? "ol" : "ul";
      out.push(
        React.createElement(
          ListTag,
          {
            key: `list-${key++}`,
            className: cn(
              ordered ? "my-1 ml-5 list-decimal space-y-0.5" : "my-1 ml-5 list-disc space-y-0.5",
              inFonti && "max-sm:ml-4 max-sm:text-[11px] max-sm:leading-snug max-sm:text-slate-500",
            ),
          },
          items.map((it, idx) => (
            <li key={idx} className={cn("leading-relaxed", inFonti && "max-sm:leading-snug")}>{renderInline(it)}</li>
          )),
        ),
      );
      continue;
    }

    // Riga vuota → flush
    if (trimmed === "") {
      flushPara(para); para = [];
      i++; continue;
    }

    // Default: linea normale → accumula nel paragrafo
    para.push(line);
    i++;
  }
  flushPara(para);
  return out;
}

// ─────────────────────────────────────────────────────────────────────────
// Inline-level
// ─────────────────────────────────────────────────────────────────────────
const INLINE_RE = /(\*\*[^*\n]+\*\*)|(__[^_\n]+__)|(\*[^*\n]+\*)|(_[^_\n]+_)|(`[^`\n]+`)|(\[[^\]\n]+\]\([^)\n]+\))|(\[S\d+\+?\])/g;

function renderInline(text: string): React.ReactNode[] {
  if (!text) return [];
  const out: React.ReactNode[] = [];
  let last = 0;
  let key = 0;
  let m: RegExpExecArray | null;
  INLINE_RE.lastIndex = 0;
  while ((m = INLINE_RE.exec(text)) !== null) {
    if (m.index > last) {
      out.push(text.slice(last, m.index));
    }
    const tok = m[0];
    if (/^\*\*.+\*\*$/.test(tok) || /^__.+__$/.test(tok)) {
      out.push(<strong key={`b-${key++}`} className="font-semibold text-slate-900">{tok.slice(2, -2)}</strong>);
    } else if (/^\*[^*]+\*$/.test(tok) || /^_[^_]+_$/.test(tok)) {
      out.push(<em key={`i-${key++}`}>{tok.slice(1, -1)}</em>);
    } else if (/^`[^`]+`$/.test(tok)) {
      out.push(<code key={`c-${key++}`} className="px-1 py-0.5 bg-slate-100 rounded text-[12px] font-mono text-slate-800">{tok.slice(1, -1)}</code>);
    } else if (/^\[.+\]\(.+\)$/.test(tok)) {
      const lm = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(tok);
      if (lm) {
        out.push(
          <LinkRisposta key={`a-${key++}`} href={lm[2]}>{lm[1]}</LinkRisposta>,
        );
      } else {
        out.push(tok);
      }
    } else if (/^\[S\d+\+?\]$/.test(tok)) {
      // Citation marker MP-03: riferimento statico, senza popup fonte in chat.
      const id = tok.slice(1, -1).replace(/\+$/, "");
      out.push(<CitationChip key={`s-${key++}`} id={id} />);
    }
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function parseTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\||\|$/g, "");
  return trimmed.split("|").map((c) => c.trim());
}

/** Importi, percentuali e quantità: si leggono in colonna solo se allineati a destra. */
function colonnaDiNumeri(righe: string[][], ci: number): boolean {
  const valori = righe.map((r) => senzaSegni(r[ci])).filter((v) => v && v !== "—" && v !== "-");
  return valori.length > 0 && valori.every((v) => /^[€$]?\s*[+\-−]?\s*\d[\d.,\s]*\s*(?:€|%|h|gg|giorni|mq|pz|kg|m|ml)?$/i.test(v));
}

/** Date, importi e codici non vanno a capo a metà («12/11/2 026»). */
function colonnaCorta(righe: string[][], ci: number): boolean {
  return righe.every((r) => {
    const v = senzaSegni(r[ci]);
    return v.length <= 16 && /\d/.test(v) || v.length <= 2;
  });
}

function senzaSegni(cella: string | undefined): string {
  return (cella ?? "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[*_`]/g, "").trim();
}

/** Le schede dell'app si aprono qui; una scheda nuova del browser serve solo per i siti esterni. */
function LinkRisposta({ href, children }: { href: string; children: React.ReactNode }) {
  const conRouter = useInRouterContext();
  const classe = "font-medium text-blue-700 underline decoration-blue-300 underline-offset-2 hover:decoration-blue-700 dark:text-blue-300";
  const interno = percorsoInterno(href);
  if (interno && conRouter) return <Link to={interno} className={classe}>{children}</Link>;
  if (interno) return <a href={interno} className={classe}>{children}</a>;
  return <a href={href} target="_blank" rel="noopener noreferrer" className={classe}>{children}</a>;
}

function percorsoInterno(href: string): string | null {
  if (/^\/(?!\/)/.test(href)) return href;
  if (typeof window === "undefined") return null;
  try {
    const url = new URL(href);
    return url.origin === window.location.origin ? `${url.pathname}${url.search}${url.hash}` : null;
  } catch { return null; }
}

// ─────────────────────────────────────────────────────────────────────────
// CitationChip: marker [S1] statico e minimale.
// Le sources restano nel payload ma non aprono piu' riquadri hover nella chat.
// ─────────────────────────────────────────────────────────────────────────
function CitationChip({ id }: { id: string }) {
  const t = useT();
  return (
    <span
      className="inline-flex items-center px-1.5 py-0 mx-0.5 rounded text-[10px] font-mono bg-slate-100 text-slate-500 border border-slate-200 align-baseline"
      aria-label={t("Fonte {id}", { id: String(id ?? "") })}
    >
      {id}
    </span>
  );
}
