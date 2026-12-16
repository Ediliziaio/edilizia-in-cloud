import { UniformSelect } from "@/components/ui/uniform-select";
import { viste } from "@/lib/moduli-vendita/visteOfferta";
import { VistaSettore } from "./VistaSettore";
import { PosizioneCopertina } from "../computo/PosizioneCopertina";
import { StudioWriting } from "@/components/ui/studioWriting";
import { RichTextEditorSafe } from "@/components/ui/rich-text-editor-safe";
import DOMPurify from "dompurify";
import { useRef, useState } from "react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { collezioni } from "@/components/computo/CollezioniComputo";

type Dati = Record<string, unknown>;
const testi = [
  ["Copertina", "pdf_cover_eyebrow", "Occhiello", 120],
  ["Copertina", "pdf_cover_hero", "Titolo", 180],
  ["Copertina", "pdf_cover_subhero", "Sottotitolo", 420],
  ["Copertina", "cover_title", "Titolo", 180],
  ["Copertina", "cover_subtitle", "Sottotitolo", 420],
  ["Copertina", "title", "Titolo", 120],
  ["Copertina", "subtitle", "Sottotitolo", 300],
  ["Copertina", "sopratitolo", "Sopratitolo", 120],
  ["Presentazione", "premessa", "Premessa", 3000],
  ["Presentazione", "chi_siamo_titolo", "Titolo della presentazione", 160],
  ["Presentazione", "chi_siamo", "Chi siamo", 6000],
  ["Presentazione", "chi_siamo_testo", "Chi siamo", 6000],
  ["Proposta", "esigenze", "Esigenze", 6000],
  ["Proposta", "soluzione", "Soluzione", 6000],
  ["Proposta", "inclusioni", "Lavori inclusi", 6000],
  ["Proposta", "esclusioni", "Lavori esclusi", 6000],
  ["Condizioni", "tempi", "Tempi", 3000],
  ["Condizioni", "pagamenti", "Pagamenti", 3000],
  ["Condizioni", "payment_terms_text", "Modalità di pagamento", 3000],
  ["Condizioni", "validity_text", "Validità", 1000],
  ["Condizioni", "condizioni", "Condizioni", 12000],
  ["Chiusura", "piePagina", "Piè di pagina", 200],
  ["Chiusura", "firmatario", "Firmatario", 160],
  ["Chiusura", "footer_text", "Piè di pagina", 400],
] as const;
const varianti = [
  ["classica", "center", "line", "#a6855b"],
  ["editoriale", "bottom", "square", "#c17855"],
  ["lineare", "top", "pattern", "#397694"],
  ["lineare", "center", "square", "#4879ad"],
  ["editoriale", "bottom", "circle", "#8d784c"],
  ["lineare", "bottom", "line", "#656a72"],
] as const;
export function stileSettore(v: Dati, i: number) {
  const [, color, , , , size] = collezioni[i];
  const [font, pos, shape, accent] = varianti[i];
  if ("pages" in v) return { color };
  const chiaviItaliane = "colore_primario" in v || !("color_primary" in v);
  return {
    ...(chiaviItaliane
      ? { colore_primario: color, colore_accento: accent }
      : {
          color_primary: color,
          color_secondary: accent,
          color_accent: accent,
          font_family: font,
        }),
    pdf_cover_bg_color: color,
    pdf_cover_text_color: "#FFFFFF",
    pdf_cover_title_size: size,
    pdf_cover_text_vertical: pos,
    pdf_cover_text_align: i === 0 ? "center" : "left",
    pdf_cover_decoration_style: shape,
    pdf_cover_show_decoration: i !== 5,
    pdf_cover_overlay_opacity: 65,
    ...("pdf_cover_title_color" in v
      ? {
          pdf_cover_title_color: "#FFFFFF",
          pdf_cover_eyebrow_color: "#FFFFFF",
          pdf_cover_subtitle_color: "#FFFFFF",
        }
      : {}),
  };
}
type Copia = { data: string; nome: string; campi: Dati; autore: string };
const locale =
  import.meta.env.DEV && import.meta.env.VITE_UFFICIO_LOCAL_COPY === "1";
async function versioni(id: string, versione?: { nome: string; campi: Dati }) {
  const { supabase } = await import("@/integrations/supabase/client");
  const { data, error } = await supabase.rpc(
    "studio_versioni_locali" as never,
    { company: id.split(":")[0], id, versione } as never,
  );
  if (error || !Array.isArray(data))
    throw Error(error?.message || "Archivio non disponibile");
  return data as Copia[];
}
type Campo = readonly [string, string, string, number];
const ricco = (k: string) => k === "chi_siamo" || k === "chi_siamo_testo";
// Solo i testi esistenti, senza permettere alla versione di sostituire righe, ID o prezzi.
function blocchi(v: Dati) {
  const result: Array<{
    key: string;
    campo: Campo;
    valore: string;
    indice: number;
    gruppo: string;
    prop: string;
  }> = [];
  for (const gruppo of ["esigenze", "soluzione", "pages"]) {
    const elenco = v[gruppo];
    if (!Array.isArray(elenco)) continue;
    elenco.forEach((r, indice) => {
      if (!r || typeof r !== "object") return;
      const sezione =
        gruppo === "pages"
          ? "Pagina " + (indice + 1)
          : gruppo === "esigenze"
            ? "Esigenze"
            : "Soluzione";
      for (const prop of gruppo === "pages"
        ? ["title", "intro"]
        : ["titolo", "descrizione"]) {
        if (typeof r[prop] !== "string" || /<[a-z][^>]*>/i.test(r[prop]))
          continue;
        const key = [gruppo, r.id ?? indice, prop].join(":");
        const titolo = prop === "title" || prop === "titolo";
        result.push({
          key,
          indice,
          gruppo,
          prop,
          valore: r[prop],
          campo: [
            sezione,
            key,
            (titolo ? "Titolo " : "Testo ") + (indice + 1),
            gruppo === "pages" ? (titolo ? 120 : 800) : titolo ? 180 : 3000,
          ],
        });
      }
    });
  }
  return result;
}
function campiPresenti(v: Dati): Campo[] {
  return [
    ...testi.filter(
      ([, k]) =>
        k in v &&
        !(k === "cover_title" && "pdf_cover_hero" in v) &&
        !(k === "cover_subtitle" && "pdf_cover_subhero" in v) &&
        (v[k] == null ||
          (typeof v[k] === "string" &&
            (ricco(k) || !/<[a-z][^>]*>/i.test(String(v[k]))))),
    ),
    ...blocchi(v).map((b) => b.campo),
  ];
}
// Le versioni condivise conservano solo i campi grafici, mai gli altri blocchi del modello.
function campiVista(v: Dati): Dati {
  const b = v.pdf_blocchi as Dati | undefined;
  if (!b?.modulo_intervento) return {};
  const campi: Dati = {
    studio_vista: b.studio_vista ?? null,
    studio_presentazione: b.studio_presentazione ?? "commerciale",
  };
  for (let i = 0; i < 3; i++) {
    const c = Array.isArray(b.studio_finiture) ? b.studio_finiture[i] : null;
    campi["finitura_" + i] = c?.nome ?? "";
    campi["colore_finitura_" + i] = c?.colore ?? null;
  }
  return campi;
}

function applicaVista(v: Dati, next: Dati, patch: Dati) {
  const campi = campiVista(v);
  if (!Object.keys(campi).some(k => Object.hasOwn(patch, k))) return;
  const b = { ...(v.pdf_blocchi as Dati) };
  for (const k of Object.keys(campi)) delete next[k];
  const scelta = patch.studio_vista;
  if (scelta === null || (typeof scelta === "string" && Object.hasOwn(viste, scelta)))
    b.studio_vista = scelta;
  if (["commerciale", "rapida", "premium"].includes(String(patch.studio_presentazione)))
    b.studio_presentazione = String(patch.studio_presentazione);
  if (Object.keys(patch).some(k => /^(colore_)?finitura_[0-2]$/.test(k))) {
    const valori = { ...campi, ...patch };
    b.studio_finiture = [0,1,2].map(i => {
      const nome = valori["finitura_" + i], colore = valori["colore_finitura_" + i];
      return {
        nome: typeof nome === "string" ? nome.slice(0,32) : "",
        colore: typeof colore === "string" && /^#[a-f0-9]{6}$/i.test(colore) ? colore : null,
      };
    });
  }
  next.pdf_blocchi = b;
}

export function modificaBlocchi(v: Dati, patch: Dati) {
  const next = { ...v, ...patch };
  applicaVista(v, next, patch);
  for (const { key, indice, gruppo, prop } of blocchi(v)) {
    if (typeof patch[key] !== "string") continue;
    const elenco = [...(next[gruppo] as Dati[])];
    elenco[indice] = { ...elenco[indice], [prop]: patch[key] };
    next[gruppo] = elenco;
    delete next[key];
  }
  return next;
}
export function differenzePagina(v: Dati, computo: boolean, copia: Dati) {
  const attuali = estraiPagina(v, computo),
    patch: Dati = {};
  for (const [k, x] of Object.entries(copia)) {
    if (!Object.hasOwn(attuali, k) || x === attuali[k]) continue;
    const campo = campiPresenti(v).find((f) => f[1] === k);
    if (campo) {
      if (typeof x === "string" && x.length <= campo[3])
        patch[k] = ricco(k)
          ? DOMPurify.sanitize(x, {
              ALLOWED_TAGS: [
                "p",
                "strong",
                "em",
                "b",
                "i",
                "u",
                "ul",
                "ol",
                "li",
                "br",
                "h2",
                "h3",
                "blockquote",
              ],
              ALLOWED_ATTR: [],
            })
          : x;
      else if (x === null && !k.includes(":")) patch[k] = null;
    } else if (
      x === null ||
      typeof x === typeof attuali[k] ||
      (attuali[k] == null && ["string", "number", "boolean"].includes(typeof x))
    )
      patch[k] = x;
  }
  return patch;
}
export function estraiPagina(v: Dati, computo: boolean) {
  const grafica = computo ? {} : campiVista(v);
  v = { ...v, ...grafica, ...Object.fromEntries(blocchi(v).map((b) => [b.key, b.valore])) };
  const keys: string[] = [
    ...Object.keys(grafica),
    ...campiPresenti(v).map((x) => x[1]),
    ...(computo
      ? [
          "colorePrimario",
          "fontFamiglia",
          "fontTitoli",
          "dimensioneTitolo",
          "titoloX",
          "titoloY",
          "logoAllineamento",
          "righeCompatte",
          "copertina",
        ]
      : Object.keys(stileSettore(v, 0))),
  ];
  return Object.fromEntries(
    keys
      .filter(
        (k) =>
          k in v &&
          (v[k] === null ||
            ["string", "number", "boolean"].includes(typeof v[k])),
      )
      .map((k) => [k, v[k]]),
  );
}
const etichette: Record<string, string> = {
  studio_vista: "Vista delle pagine interne",
  studio_presentazione: "Presentazione",
  finitura_0: "Finitura 1", finitura_1: "Finitura 2", finitura_2: "Finitura 3",
  colore_finitura_0: "Colore finitura 1", colore_finitura_1: "Colore finitura 2", colore_finitura_2: "Colore finitura 3",
  titoloX: "Posizione orizzontale",
  titoloY: "Posizione verticale",
  logoAllineamento: "Allineamento logo",
  righeCompatte: "Righe compatte",
  color_primary: "Colore primario",
  colore_primario: "Colore primario",
  colorePrimario: "Colore primario",
  color_secondary: "Colore secondario",
  color_accent: "Accento",
  colore_accento: "Accento",
  color: "Colore",
  font_family: "Carattere",
  fontFamiglia: "Carattere del testo",
  fontTitoli: "Carattere dei titoli",
  dimensioneTitolo: "Dimensione titolo",
  copertina: "Copertina",
  pdf_cover_title_size: "Dimensione titolo",
  pdf_cover_text_color: "Colore del testo",
  pdf_cover_bg_color: "Sfondo",
  pdf_cover_text_vertical: "Posizione del testo",
  pdf_cover_text_align: "Allineamento",
  pdf_cover_show_decoration: "Decorazione visibile",
  pdf_cover_overlay_opacity: "Opacità (%)",
  pdf_cover_decoration_style: "Decorazione",
  pdf_cover_title_color: "Colore del titolo",
  pdf_cover_eyebrow_color: "Colore occhiello",
  pdf_cover_subtitle_color: "Colore sottotitolo",
};
function Confronto({
  attuali,
  patch,
  fields,
}: {
  attuali: Dati;
  patch: Dati;
  fields: Campo[];
}) {
  const t = useT();
  if (!Object.keys(patch).length) return null;
  const testo = (x: unknown) =>
    x == null || x === ""
      ? "—"
      : typeof x === "boolean"
        ? t(x ? "Sì" : "No")
        : String(x)
            .replace(/<[^>]*>/g, " ")
            .trim();
  return (
    <details className="w-full min-w-0 text-xs">
      <summary className="cursor-pointer font-medium text-teal-900">
        {t("Confronta le modifiche")}
      </summary>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <strong>{t("Bozza attuale")}</strong>
        <strong>{t("Versione salvata")}</strong>
      </div>
      {Object.entries(patch).map(([k, val]) => {
        const campo = fields.find((x) => x[1] === k);
        return (
          <div key={k} className="mt-2 border-t pt-2">
            <span className="text-slate-500">
              {campo ? t(campo[0]) + " · " + t(campo[2]) : t(etichette[k] ?? k)}
            </span>
            <div className="mt-1 grid grid-cols-2 gap-2">
              <div className="max-h-28 overflow-auto break-words p-2">
                {testo(attuali[k])}
              </div>
              <div className="max-h-28 overflow-auto break-words rounded bg-teal-50 p-2">
                {testo(val)}
              </div>
            </div>
          </div>
        );
      })}
    </details>
  );
}
export function PagineStudio<T extends object>({
  id,
  value,
  restore,
  disabled,
  user,
}: {
  id: string;
  value: T;
  restore: (v: T) => void;
  disabled?: boolean;
  user: string;
}) {
  const t = useT(),
    ref = useRef<HTMLDialogElement>(null);
  const [aperto, mostra] = useState(false);
  const [ambito,setAmbito] = useState("");
  const [precedente, memorizza] = useState<{id:string; campi:Dati} | null>(null);
  const [pagina, apri] = useState("Copertina"),
    [nome, setNome] = useState(""),
    [lista, setLista] = useState<Copia[]>([]),
    [busy, attesa] = useState(false),
    [errore, avvisa] = useState("");
  const v = value as Dati,
    computo = id.endsWith(":computo");
  const fields = campiPresenti(v);
  const valori = {
    ...v,
    ...campiVista(v),
    ...Object.fromEntries(blocchi(v).map((b) => [b.key, b.valore])),
  };
  const pages = [...new Set<string>(fields.map((f) => f[0]))];
  if (!pages.length) return null;
  const color = String(
    v.colorePrimario ||
      v.color_primary ||
      v.colore_primario ||
      v.color ||
      "#183b42",
  );
  const modifica = (patch: Dati) => restore(modificaBlocchi(v, patch) as T);
  const carica = async (save = false) => {
    const campi=estraiPagina(v,computo);
    if(ambito){
      const pertinenti=new Set(fields.filter(f=>f[0]===ambito).map(f=>f[1]));
      const diTesto=new Set(fields.map(f=>f[1]));
      for(const k of Object.keys(campi))
        if(!pertinenti.has(k) && (ambito!=="Copertina" || diTesto.has(k)))delete campi[k];
    }
    attesa(true);
    avvisa("");
    try {
      setLista(
        await versioni(
          id,
          save
            ? { nome: ((ambito ? t(ambito)+" · " : "")+nome.trim()).slice(0,70), campi }
            : undefined,
        ),
      );
      if (save) setNome("");
    } catch (e) {
      avvisa((e as Error).message);
    } finally {
      attesa(false);
    }
  };
  const storico = pagina === "Versioni";
  return (
    <>
      <button
        type="button"
        className="rounded-lg border bg-white px-3 py-2 font-semibold text-teal-900 hover:bg-teal-50"
        disabled={disabled}
        onClick={() => {
          apri(pages[0]);
          mostra(true);
          ref.current?.showModal();
        }}
      >
        {t("Modifica pagine")}
      </button>
      <dialog
        onClose={() => { mostra(false); memorizza(null); }}
        ref={ref}
        aria-label={t("Modifica pagine")}
        className="m-auto max-h-[92dvh] w-[940px] max-w-[96vw] rounded-2xl bg-slate-100 text-sm text-slate-900 shadow-xl backdrop:bg-slate-950/50"
        onKeyDown={(e) => {
          if (e.key === "Escape") e.stopPropagation();
        }}
      >
        {aperto && (
          <>
            <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b bg-white p-3">
              {[...pages, ...(locale && user ? ["Versioni"] : [])].map((p) => (
                <button
                  type="button"
                  key={p}
                  aria-pressed={p === pagina}
                  className="rounded-lg px-3 py-2 text-xs font-medium aria-pressed:bg-teal-900 aria-pressed:text-white"
                  onClick={() => {
                    apri(p);
                    if (p === "Versioni" && !busy) void carica();
                  }}
                >
                  {t(p)}
                </button>
              ))}
              <button
                type="button"
                onClick={() => ref.current?.close()}
                className="ml-auto rounded-lg border px-3 py-2 text-xs"
              >
                {t("Torna al PDF")}
              </button>
            </div>
            {storico ? (
              <div className="space-y-4 p-5">
                <strong>{t("Versioni di testi e grafica")}</strong>
                <p>
                  {t(
                    "Le ultime 20 copie sono condivise tra gli editor di Demo Azienda 2 su questo server locale. Immagini, dati aziendali, contratti collegati e calcoli restano invariati.",
                  )}
                </p>
                <div className="flex flex-wrap gap-2">
                  <UniformSelect className="max-w-full rounded-lg border p-3" aria-label={t("Contenuto da salvare")} value={ambito} onChange={e=>setAmbito(e.target.value)}>
                    <option value="">{t("Tutto il modello")}</option>
                    {pages.map(k=><option key={k} value={k}>{t("Solo sezione")} · {t(k)}</option>)}
                  </UniformSelect>
                  <input
                    maxLength={70}
                    aria-label={t("Nome della versione")}
                    placeholder={t("Es. Proposta dopo il sopralluogo")}
                    className="min-w-0 flex-1 rounded-lg border p-3"
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                  />
                  <button
                    type="button"
                    disabled={busy || !nome.trim() || disabled}
                    onClick={() => void carica(true)}
                    className="rounded-lg bg-teal-900 p-3 text-white disabled:opacity-50"
                  >
                    {t("Salva versione")}
                  </button>
                </div>
                {errore && <p role="alert">{errore}</p>}
                {busy ? (
                  <p role="status">{t("Aggiornamento…")}</p>
                ) : !errore && !lista.length ? (
                  <p>{t("Nessuna versione salvata")}</p>
                ) : (
                  lista.map((r, i) => {
                    const patch = differenzePagina(v, computo, r.campi);
                    return (
                      <div
                        key={r.data + i}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white p-4"
                      >
                        <div>
                          <strong>{r.nome}</strong>
                          <p className="text-xs">
                            {new Date(r.data).toLocaleString("it-IT")} ·{" "}
                            {r.autore === user ? t("Tu") : t("Collega")} ·{" "}
                            {Object.keys(patch).length} {t("differenze")}
                          </p>
                        </div>
                        <button
                          type="button"
                          className="rounded-lg border p-2 disabled:opacity-40"
                          disabled={!Object.keys(patch).length || disabled}
                          onClick={() => {
                            if (
                              window.confirm(
                                t(
                                  "Applicare le differenze alla bozza? Per confermarle dovrai salvare il modello.",
                                ),
                              )
                            ) {
                              modifica(patch);
                              ref.current?.close();
                            }
                          }}
                        >
                          {t("Applica alla bozza")}
                        </button>
                        <Confronto
                          attuali={valori}
                          fields={fields}
                          patch={patch}
                        />
                      </div>
                    );
                  })
                )}
              </div>
            ) : (
              <div className="p-4 sm:p-6">
                {!computo && pagina==="Copertina" && <VistaSettore id={id} blocchi={v.pdf_blocchi} modifica={modifica} disabled={disabled}/>}
                {!computo && (pagina === "Copertina" || (!pages.includes("Copertina") && pagina === pages[0])) && (
                  <details className="mb-3 rounded-lg border bg-white px-3 py-2">
                  <summary className="cursor-pointer text-xs font-semibold">{t("Collezioni grafiche")} · {t(collezioni.find(([,c])=>c===color)?.[0] ?? "Stile personalizzato")}</summary>
                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                    {collezioni.map(([label, c], i) => (
                      <button
                        type="button"
                        key={label}
                        disabled={disabled}
                        className="rounded-lg border bg-white p-2 text-left text-xs aria-pressed:ring-2 aria-pressed:ring-teal-800"
                        aria-pressed={color === c}
                        onClick={() => {
                          const stile = stileSettore(v,i);
                          if (precedente?.id !== id) memorizza({id, campi:Object.fromEntries(Object.keys(stile).map(k=>[k,v[k]]))});
                          modifica(stile);
                        }}
                      >
                        <span
                          className="mb-2 block h-2 rounded-sm"
                          style={{ background: c }}
                        />
                        {t(label)}
                      </button>
                    ))}
                  </div>
                  {precedente?.id === id && <button type="button" disabled={disabled}
                    className="mt-2 text-xs text-teal-900 underline"
                    onClick={() => { modifica(precedente.campi); memorizza(null); }}>{t("Ripristina stile iniziale")}</button>}
                  </details>
                )}
                {computo && pagina === "Copertina" && (
                  <PosizioneCopertina
                    v={v}
                    modifica={modifica}
                    disabled={disabled}
                  />
                )}
                <p className="mb-3 text-xs text-slate-600">
                  {t(
                    "Scrivi direttamente nei blocchi. Le modifiche restano in bozza. Controlla impaginazione e pagine attive nel PDF.",
                  )}
                </p>
                <div
                  className="studio-paper mx-auto min-h-[380px] max-w-[760px] space-y-5 border-t-8 bg-white p-6 shadow-sm sm:p-10"
                  style={{ borderColor: color }}
                >
                  {fields
                    .filter((f) => f[0] === pagina)
                    .map(([, k, label, max]) => (
                      <div key={k} className="space-y-2 text-sm font-medium text-slate-700">
                        <div className="flex justify-between gap-2">
                          {t(label)}
                          {!ricco(k) && <span className="text-xs font-normal tabular-nums text-slate-500">{String(valori[k] ?? "").length}/{max}</span>}
                        </div>
                        {ricco(k) ? (
                          <StudioWriting.Provider value>
                          <RichTextEditorSafe
                            value={String(v[k] ?? "")}
                            readOnly={disabled}
                            onChange={(html) => modifica({ [k]: html })}
                          />
                          </StudioWriting.Provider>
                        ) : (
                          <textarea aria-label={t(label)}
                            disabled={disabled}
                            maxLength={max}
                            rows={max > 500 ? 7 : 2}
                            value={String(valori[k] ?? "")}
                            className="mt-1 block w-full resize-y rounded-md border border-dashed border-slate-200 bg-white p-2 text-sm leading-relaxed text-slate-800 hover:border-teal-600 focus:outline-teal-700"
                            style={
                              label === "Titolo"
                                ? {
                                    fontSize: 26,
                                    fontWeight: 700,
                                    color,
                                    fontFamily: [
                                      "classica",
                                      "editoriale",
                                    ].includes(String(v.font_family))
                                      ? "Georgia"
                                      : undefined,
                                  }
                                : undefined
                            }
                            onChange={(e) => modifica({ [k]: e.target.value })}
                          />
                        )}
                      </div>
                    ))}
                </div>
              </div>
            )}
          </>
        )}
      </dialog>
    </>
  );
}
