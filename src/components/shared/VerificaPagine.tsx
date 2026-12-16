import { UniformSelect } from "@/components/ui/uniform-select";
import { resolveEdileSectionPage } from "@/components/preventivi/pdf/sectionDestinations";
import { EstrattoStudio } from "./EstrattoStudio";
import { useEffect, useState, type RefObject } from "react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  verificaPagine,
  type DocumentoLeggibile,
  type EsitoPagina,
} from "@/lib/preventivi/verificaOfferta";

function copia(canvas: HTMLCanvasElement, w: number) {
  const out = document.createElement("canvas");
  out.width = Math.min(w, canvas.width);
  out.height = Math.round((canvas.height * out.width) / canvas.width);
  out.getContext("2d")?.drawImage(canvas, 0, 0, out.width, out.height);
  return out.toDataURL("image/jpeg", 0.88);
}

export function VerificaPagine({
  container,
  url,
  doc,
  pronto,
  revision,
  vai,
  modo,
  onModo,
}: {
  container: RefObject<HTMLDivElement | null>;
  doc: DocumentoLeggibile | null;
  url: string | null;
  pronto: boolean;
  revision: number;
  vai: (pagina: number) => void;
  modo: string;
  onModo: (v: string) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [mini, setMini] = useState<string[]>([]);
  const [verifica, aggiorna] = useState<{doc: DocumentoLeggibile; esito: EsitoPagina[] | null} | null>(null);
  const corrente = pronto && doc && verifica?.doc === doc ? verifica : null;
  const esito = corrente?.esito;
  const errore = corrente?.esito === null;
  const [prima, setPrima] = useState<{ i: number; src: string } | null>(null);
  const [confronto, confronta] = useState(false);
  const [sezioni, setSezioni] = useState<
    { n: number; section: HTMLButtonElement }[]
  >([]);
  const [pagina, seleziona] = useState(1);
  useEffect(() => {
    let attivo = true;
    if (open && pronto && doc && container.current) {
      const root = container.current.closest("[data-template-workspace]");
      const links = Array.from(
        root?.querySelectorAll<HTMLButtonElement>("[data-studio-section]") ??
          [],
      );
      Promise.all(
        links.map(async (section) => ({
          section,
          n:
            (await resolveEdileSectionPage(
              doc,
              section.dataset.studioSection,
            )) ?? 0,
        })),
      ).then((rows) => {
        if (attivo) setSezioni(rows.filter((r) => r.n > 0));
      });
      const canvases = [
        ...container.current.querySelectorAll<HTMLCanvasElement>(
          "canvas[data-page]",
        ),
      ];
      const frame = requestAnimationFrame(() => { if (attivo) setMini(canvases.map((c) => copia(c, 104))); });
      return () => { attivo = false; cancelAnimationFrame(frame); };
    }
    return () => {
      attivo = false;
    };
  }, [open, pronto, doc, container, revision]);
  useEffect(() => {
    if (!doc || !pronto || !url) return;
    let attivo = true;
    const timer = window.setTimeout(() => {
      verificaPagine(doc, () => attivo).then(
        (r) => { if (attivo) aggiorna({doc,esito:r}); },
        () => { if (attivo) aggiorna({doc,esito:null}); },
      );
    }, 250);
    return () => {
      attivo = false;
      window.clearTimeout(timer);
    };
  }, [doc, pronto, url]);
  const primaNota = esito?.[0];
  function acquisisci() {
    const c = container.current?.querySelector<HTMLCanvasElement>(
      'canvas[data-page="' + pagina + '"]',
    );
    if (c) setPrima({ i: pagina, src: copia(c, 860) });
  }
  const dopo =
    confronto && prima && pronto
      ? container.current?.querySelector<HTMLCanvasElement>(
          'canvas[data-page="' + prima.i + '"]',
        )
      : null;
  return (
    <div className="shrink-0 border-b bg-background text-xs">
      <div className="flex flex-wrap items-center justify-between gap-1 px-2 py-1">
        <button
          type="button"
          className="rounded px-2 py-1 font-medium text-teal-800 hover:bg-teal-50"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
        >
          {t("Pagine e verifiche")} {open ? "−" : "+"}
        </button>
        {!open && primaNota && (
          <button type="button" className="rounded bg-amber-50 px-2 py-1 text-amber-900"
            onClick={() => {
              setOpen(true);
              seleziona(primaNota.pagina);
              vai(primaNota.pagina);
            }}>
            {t("Pagine da verificare")} · {esito?.length}
          </button>
        )}
        <UniformSelect
          aria-label={t("Vista anteprima")}
          value={modo}
          onChange={(e) => onModo(e.target.value)}
          className="max-w-full rounded border bg-background px-2 py-1"
        >
          <option value="pdf">{t("Documento")}</option>
          <option value="mobile">{t("Telefono · 360 px")}</option>
          <option value="grigio">{t("Stampa in grigio")}</option>
        </UniformSelect>
      </div>
      {open && (
        <div className="max-h-[36vh] overflow-auto px-3 pb-2">
          {!pronto ? (
            <p>{t("Aggiorno le pagine…")}</p>
          ) : (
            <>
              <div className="flex gap-2 overflow-auto py-1">
                {mini.map((src, i) => (
                  <button
                    type="button"
                    className={
                      "shrink-0 rounded border p-1 " +
                      (pagina === i + 1 ? "border-teal-700" : "")
                    }
                    key={i}
                    onClick={() => {
                      seleziona(i + 1);
                      vai(i + 1);
                    }}
                    aria-label={t("Vai a pagina") + " " + (i + 1)}
                  >
                    <img alt="" src={src} width={48} />
                    {i + 1}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-3 py-1 text-teal-800">
                <button
                  type="button"
                  disabled={pagina > mini.length}
                  onClick={() => {
                    acquisisci();
                    confronta(false);
                  }}
                >
                  {t("Fissa pagina")} {pagina}
                </button>
                {sezioni
                  .filter((r) => r.n === pagina)
                  .map(({ section }) => (
                    <button
                      type="button"
                      key={section.dataset.studioSection}
                      onClick={() => {
                        if (!section.isConnected) return;
                        section.click();
                        requestAnimationFrame(() =>
                          section
                            .closest("[data-template-workspace]")
                            ?.querySelector("[data-template-content]")
                            ?.scrollIntoView({ block: "nearest" }),
                        );
                      }}
                    >
                      {t("Modifica")} · {section.getAttribute("aria-label")}
                    </button>
                  ))}
                {prima && (
                  <>
                    <button type="button" onClick={() => confronta(!confronto)}>
                      {confronto
                        ? t("Chiudi confronto")
                        : t("Confronta pagina") + " " + prima.i}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPrima(null);
                        confronta(false);
                      }}
                    >
                      {t("Rimuovi riferimento")}
                    </button>
                  </>
                )}
              </div>
              {doc && url && <EstrattoStudio key={url} doc={doc} url={url} />}
              {confronto && prima && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    {t("Prima")}
                    <img alt={t("Pagina fissata")} src={prima.src} />
                  </div>
                  <div>
                    {t("Ora")}
                    {dopo ? (
                      <img alt={t("Pagina corrente")} src={copia(dopo, 860)} />
                    ) : (
                      t("Pagina assente")
                    )}
                  </div>
                </div>
              )}
              {errore ? (
                t("Verifica del testo non disponibile")
              ) : !esito ? (
                t("Controllo il testo…")
              ) : esito.length ? (
                <details>
                  <summary className="cursor-pointer">
                    {t("Pagine da rivedere")} · {esito.length}
                  </summary>
                  {esito.map((r) => (
                    <button
                      type="button"
                      className="block py-1 text-left underline"
                      key={r.pagina}
                      onClick={() => {
                        seleziona(r.pagina);
                        vai(r.pagina);
                      }}
                    >
                      {r.pagina} · {r.note.map((x) => t(x)).join(" · ")}
                    </button>
                  ))}
                </details>
              ) : (
                t("Nessuna anomalia testuale rilevata")
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
