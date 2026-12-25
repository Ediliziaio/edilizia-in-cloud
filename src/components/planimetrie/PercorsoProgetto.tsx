import { Link } from "react-router-dom";
import {
  ArrowRight,
  ClipboardList,
  Film,
  Box,
  ScanLine,
  Camera,
  FileText,
  PencilRuler,
  Cable,
  ChevronDown,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { nomiAmbienti } from "@/lib/planimetrie/nomiAmbienti";
import type { controlloPrimaDellUso } from "../../../shared/planimetrie/verificaDocumento";
import type { Planimetria } from "../../../shared/planimetrie/modello";

export const obiettivi = ["progetto", "costi", "presentazione"] as const;
export type Obiettivo = (typeof obiettivi)[number];
type Passo =
  | "verifica"
  | "disegno"
  | "impianti"
  | "modello"
  | "render"
  | "computo"
  | "pdf"
  | "video";
type Props = {
  documento: Planimetria;
  verifica: ReturnType<typeof controlloPrimaDellUso>;
  confronto?: string;
  computoPiano?: string;
  materiali?: string;
  prontoSelezionato?: boolean;
  obiettivo: Obiettivo;
  cambia: (o: Obiettivo) => void;
  azione: (passo: Passo) => void;
  editor?: string;
  /** L'editor aperto sul progetto: dallo stato di fatto si correggono le misure, non si progetta. */
  progetta?: string;
  modello: boolean;
  costi: boolean;
  media: boolean;
  bozza: boolean;
  variante: boolean;
  scegliVariante: (id: string) => void;
  nomeAmbito: string;
  piano: string;
  locale?: string;
  seleziona: (id: string) => void;
  interni: { id: string; nome: string; unita?: string }[];
  render?: { pronti: number; attivi: number };
};
export function PercorsoProgetto(p: Props) {
  const t = useT();
  const verifica = p.verifica;
  const proposte = new Map(
    p.documento.livelli.flatMap((l) =>
      l.proposte.map((v) => [v.id, v.nome] as const),
    ),
  );
  const varianti = proposte.size > 0;
  /** Una variante sola: non c'è niente da scegliere, si apre quella. */
  const [unica] = proposte.size === 1 ? [...proposte] : [];
  const nomi = nomiAmbienti(p.interni);
  const scelta = p.locale && nomi.get(p.locale);
  const ambito = scelta || p.piano;
  const disponibili = p.interni.length > 0;
  const costi = p.obiettivo === "costi" && p.costi;
  const presentazione = p.obiettivo === "presentazione" && p.media;
  const etichette = {
    verifica: [ScanLine, t("Verifica misure")],
    disegno: [PencilRuler, t("Progetta e arreda")],
    impianti: [Cable, t("Impianti")],
    modello: [Box, t("Esplora in 3D")],
    render: [Camera, scelta ? t("Render della stanza") : t("Scegli i render")],
    computo: [ClipboardList, p.computoPiano ? t("Computo PDF della variante") : t("Computo metrico")],
    pdf: [FileText, t("Fascicolo PDF")],
    video: [Film, t("Video della casa")],
  } as const;
  const percorsi: Record<Obiettivo, Passo[]> = {
    progetto: [
      "verifica",
      "disegno",
      "impianti",
      "modello",
      "render",
      "computo",
      "pdf",
      "video",
    ],
    costi: ["verifica", "disegno", "impianti", "computo", "pdf"],
    presentazione: ["modello", "render", "video", "pdf"],
  };
  const attivo = costi ? "costi" : presentazione ? "presentazione" : "progetto";
  const bloccoCosti = !p.variante || !verifica.ok;
  const bloccoVista = !verifica.prontoPerRender || p.bozza;
  const n = verifica.daVerificare.length + verifica.problemi.length;
  const impedito = (k: Passo) =>
    k === "computo"
      ? bloccoCosti || p.bozza
      : k === "render" || k === "video"
        ? bloccoVista || !disponibili
        : k === "modello"
          ? !p.modello
          : false;
  const pronto = p.render && p.render.pronti === p.interni.length;
  let prossimo: Passo = "modello";
  let motivo = t(
    "Controlla la distribuzione degli ambienti prima delle finiture.",
  );
  if (p.bozza) {
    motivo = t(
      "Salva o annulla le modifiche 3D prima di generare immagini, video o computi.",
    );
  } else if (!verifica.prontoPerRender || (costi && !verifica.ok)) {
    prossimo = verifica.correzioni.length && p.editor ? "disegno" : "verifica";
    motivo =
      verifica.problemi[0] ?? t("Ci sono misure del documento da confermare.");
  } else if (costi) {
    prossimo = !p.variante
      ? varianti || !p.editor
        ? "verifica"
        : "disegno"
      : "computo";
    motivo = p.variante
      ? t(
          "Scegli un ambiente per preventivarlo oppure considera tutto il piano o la variante. Il PDF del computo include tutti i piani.",
        )
      : unica
        ? t("I costi si calcolano sul progetto, non su com’è oggi.")
        : varianti
        ? t("Scegli la variante da computare prima di esportare.")
        : t(
            "Crea una variante con le opere previste per calcolare il computo.",
          );
  } else if (!p.modello || !disponibili) {
    prossimo = p.editor ? "disegno" : p.modello ? "modello" : "verifica";
    motivo = t(
      "Per le riprese serve un ambiente interno chiuso su questo piano.",
    );
  } else if (presentazione) {
    prossimo = (
      scelta
        ? p.prontoSelezionato
        : pronto ||
          (p.render && p.render.pronti + p.render.attivi >= p.interni.length)
    )
      ? "video"
      : "render";
    motivo =
      prossimo === "render"
        ? t("Scegli le inquadrature da presentare al cliente.")
        : t(
            "Ordina le scene e controlla i dettagli prima di scaricare il video.",
          );
  } else if (p.editor && !p.variante) {
    prossimo = "disegno";
    motivo = t(
      "Parti dallo stato attuale e prepara una variante per le modifiche.",
    );
  }
  const mostra = (k: Passo) =>
    k === "computo"
      ? p.costi
      : k === "render" || k === "video"
        ? p.media
        : k === "disegno" || k === "impianti"
          ? !!p.editor
          : true;
  function comando(k: Passo, primario = false, nelMenu = false) {
    const [Icona, titolo] = etichette[k];
    const correggi = primario && k === "disegno" && verifica.correzioni.length > 0;
    const nome = correggi ? t("Correggi il disegno") : titolo;
    const link =
      k === "disegno"
        ? correggi ? p.editor : p.progetta ?? p.editor
        : k === "impianti" && p.editor
          ? p.editor + (p.editor.includes("?") ? "&" : "?") + "impianti=1"
          : undefined;
    const contenuto = (
      <>
        <Icona className="size-4" />
        {nome}
        {primario && <ArrowRight className="size-4" />}
      </>
    );
    return (
      <Button
        key={k}
        type="button"
        className={primario ? "gap-2" : "justify-start gap-2"}
        size="sm"
        variant={primario ? "default" : nelMenu ? "ghost" : "outline"}
        asChild={!!link}
        disabled={impedito(k)}
        onClick={link ? undefined : () => p.azione(k)}
      >
        {link ? <Link to={link}>{contenuto}</Link> : contenuto}
      </Button>
    );
  }
  return (
    <section
      aria-label={t("Guida al progetto")}
      className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border bg-card p-2 sm:pr-3"
    >
        <div
          role="group"
          aria-label={t("Obiettivo")}
          className="flex flex-wrap gap-1 rounded-lg bg-muted p-1"
        >
          {obiettivi
            .filter(
              (o) => o === "progetto" || (o === "costi" ? p.costi : p.media),
            )
            .map((o) => (
              <Button
                key={o}
                size="sm"
                variant="ghost"
                aria-pressed={o === attivo}
                className={o === attivo ? "bg-background shadow-sm" : ""}
                onClick={() => p.cambia(o)}
              >
                {o === "progetto"
                  ? t("Progettare")
                  : o === "costi"
                    ? t("Preventivare")
                    : t("Presentare")}
              </Button>
            ))}
        </div>
        <div className="min-w-0 flex-1 basis-60">
          <h3 className="sr-only">
            {p.nomeAmbito} · {ambito}
          </h3>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {motivo}
          </p>
          {presentazione && disponibili && p.render && (
            <p className="text-xs text-muted-foreground">
              {t("Render AI del piano")} · {p.render.pronti}/{p.interni.length}{" "}
              {t("ambienti pronti")} · {p.render.attivi} {t("in corso")}
            </p>
          )}
          {n > 0 && (
            <p className="text-xs text-orange-700 dark:text-orange-400">
              {n} {t("controlli aperti per il computo e il PDF definitivo")}
            </p>
          )}
        </div>
      <div className="flex flex-wrap items-center gap-2">
        {costi && unica && !p.variante && (
          <Button type="button" size="sm" className="gap-2" disabled={p.bozza} onClick={() => p.scegliVariante(unica[0])}>
            {t("Passa a {nome}", { nome: unica[1] })}<ArrowRight className="size-4" />
          </Button>
        )}
        {costi && varianti && !unica && !p.variante && (
          <select
            aria-label={t("Variante per il computo")}
            className="max-w-full h-9 rounded-md border bg-background px-2 text-sm"
            value=""
            disabled={p.bozza}
            onChange={(e) => p.scegliVariante(e.target.value)}
          >
            <option value="" disabled>
              {t("Scegli una variante")}
            </option>
            {[...proposte].map(([id, nome]) => (
              <option key={id} value={id}>
                {nome}
              </option>
            ))}
          </select>
        )}
        {disponibili && (presentazione || (costi && p.variante)) && (
          <select
            aria-label={costi ? t("Ambiente da preventivare") : t("Ambiente per 3D e riprese")}
            className="max-w-full h-9 rounded-md border bg-background px-2 text-sm"
            value={scelta ? p.locale : ""}
            onChange={(e) => p.seleziona(e.target.value)}
          >
            <option value="">
              {t("Tutti gli ambienti")} · {p.piano}
            </option>
            {[...nomi].map(([id, nome]) => (
              <option key={id} value={id}>
                {nome}
              </option>
            ))}
          </select>
        )}
        {costi && p.computoPiano && !bloccoCosti && !p.bozza && <Button asChild size="sm">
          <Link to={p.computoPiano}><ClipboardList className="size-4"/>{t("Apri computo del piano")}</Link>
        </Button>}
        {costi && p.materiali && !p.bozza && <Button asChild size="sm" variant="outline">
          <Link to={p.materiali}>{t("Materiali da comprare")}</Link>
        </Button>}
        {costi && p.confronto && !p.bozza && (
          <Button asChild size="sm" variant="outline">
            <Link to={p.confronto}>
              {t("Confronta opere e costi del piano")}
            </Link>
          </Button>
        )}
        {!(costi && !p.variante && varianti && verifica.ok) &&
          !impedito(prossimo) &&
          comando(prossimo, !(prossimo === "computo" && p.computoPiano))}
      {/* Si apre sopra la pagina: il disegno sotto non si sposta. Si chiude scegliendo, o uscendo dal riquadro. */}
      <details className="relative" key={attivo}
        onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) e.currentTarget.open = false; }}
        onKeyDown={(e) => { if (e.key === "Escape") e.currentTarget.open = false; }}>
        <summary className="flex h-9 cursor-pointer list-none items-center rounded-md px-3 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          {t("Altre azioni")}
          <ChevronDown className="ml-1 inline size-4" />
        </summary>
        <div tabIndex={-1} className="absolute right-0 z-20 mt-1 w-72 max-w-[calc(100vw-3rem)] rounded-lg border bg-popover p-2 shadow-lg outline-none max-sm:left-0 max-sm:right-auto">
        <nav
          aria-label={t("Fasi del progetto")}
          className="grid gap-0.5"
        >
          {percorsi[attivo]
            .filter((k) => mostra(k) && (k !== prossimo || impedito(k)))
            .map((k) => comando(k, false, true))}
        </nav>
        {scelta && (
          <p className="mt-2 text-xs text-muted-foreground">
            {t(
              "La stanza selezionata orienta il 3D, le riprese e la proposta economica. Il fascicolo e il computo riguardano il progetto.",
            )}
          </p>
        )}
        </div>
      </details>
      </div>
    </section>
  );
}
