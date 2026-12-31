import { soloContatto } from "./contatto";
import { AssistentePopup } from "./AssistentePopup";
import { perSettore } from "./configPopup";
import { sectorLabels } from "@/lib/companyUtils";
import { useState, useRef, useEffect } from "react";
import ReactCrop, {
  centerCrop,
  makeAspectCrop,
  type PercentCrop,
} from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";
import { Eye, ImagePlus, RotateCcw, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Foto } from "./Foto";
import { Dettaglio } from "./Dettaglio";
import { campo, testo, type Scheda, type Dati } from "./modello";
import { fotoPopup, testiPopup, formatoPopup, type Popup } from "./configPopup";
import { aiutoVoce } from "./testiFinestra";
import { proposte } from "./propostePopup";
function Ritaglio({
  file,
  chiudi,
}: {
  file: File;
  chiudi: (foto?: string) => void;
}) {
  const ref = useRef<HTMLImageElement>(null);
  const [crop, set] = useState<PercentCrop>();
  const [errore, avvisa] = useState("");
  const [src, mostra] = useState<string>();
  useEffect(() => {
    const reader = new FileReader();
    reader.onload = () => mostra(String(reader.result));
    reader.onerror = () => avvisa("Immagine non leggibile.");
    reader.readAsDataURL(file);
    return () => reader.abort();
  }, [file]);
  function applica() {
    const img = ref.current;
    if (!img || !crop) return;
    const w = img.naturalWidth / 100,
      h = img.naturalHeight / 100;
    const canvas = document.createElement("canvas");
    canvas.width = Math.min(1512, Math.round(crop.width * w));
    canvas.height = Math.round(canvas.width / formatoPopup);
    const ctx = canvas.getContext("2d");
    if (!ctx || !canvas.height) return;
    ctx.drawImage(
      img,
      crop.x * w,
      crop.y * h,
      crop.width * w,
      crop.height * h,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    for (const q of [0.9, 0.8, 0.68, 0.5]) {
      const data = canvas.toDataURL("image/webp", q);
      if (data.startsWith("data:image/") && data.length <= 400000)
        return chiudi(data);
    }
    avvisa("Immagine troppo pesante. Prova con un’altra foto.");
  }
  return (
    <Dialog open onOpenChange={(v) => !v && chiudi()}>
      <DialogContent ampiezza="modulo">
        <DialogTitle>Ritaglia la copertina</DialogTitle>
        <DialogDescription>
          Trascina il riquadro per scegliere la parte visibile. Il titolo
          apparirà in basso a sinistra.
        </DialogDescription>
        <div className="flex justify-center">
          <ReactCrop
            aspect={formatoPopup}
            keepSelection
            crop={crop}
            onChange={(_, c) => set(c)}
          >
            <img
              ref={ref}
              src={src}
              alt="Copertina da ritagliare"
              className="block max-h-[50dvh] max-w-full"
              onError={() => avvisa("Immagine non leggibile.")}
              onLoad={(e) => {
                const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
                set(
                  centerCrop(
                    makeAspectCrop(
                      { unit: "%", width: 100 },
                      formatoPopup,
                      w,
                      h,
                    ),
                    w,
                    h,
                  ),
                );
              }}
            />
          </ReactCrop>
        </div>
        {errore && <p role="alert">{errore}</p>}
        <Button disabled={!crop?.width} onClick={applica}>
          Applica ritaglio
        </Button>
      </DialogContent>
    </Dialog>
  );
}
export function EditorPopup({
  s,
  dati,
  cambia,
}: {
  s: Scheda;
  dati: Dati;
  cambia: (p: Popup) => void;
}) {
  const [scelta, seleziona] = useState("");
  const [preview, mostra] = useState(false);
  const [foto, carica] = useState<File>();
  const [errore, avvisa] = useState("");
  const [settore, settoreSet] = useState("");
  const [tab, vai] = useState("Contenuto");
  const ai = tab === "Assistente AI";
  const voce = s.opzioni.includes(scelta) ? scelta : s.opzioni[0] || "";
  const p = s.popup || {},
    op = p.voci?.[voce] || {};
  const set = (a: Partial<Popup>) => cambia({ ...p, ...a });
  const voceSet = (a: typeof op) =>
    set({ voci: { ...p.voci, [voce]: { ...op, ...a } } });
  const base = testiPopup({ ...s, popup: undefined }, voce),
    live = testiPopup(s, voce);
  const descrizione = op.descrizione?.trim() || proposte[voce]?.[1];
  const campoTesto = (
    label: string,
    val: string | undefined,
    placeholder: string,
    onChange: (v: string) => void,
    max = 65,
  ) => {
    const props = {
      value: val ?? "",
      placeholder,
      maxLength: max,
      onChange: (e: { target: { value: string } }) => onChange(e.target.value),
    };
    return (
      <label>
        <span className="font-medium">{label}</span>
        {max > 90 ? (
          <textarea rows={3} className={testo} {...props} />
        ) : (
          <Input {...props} />
        )}
      </label>
    );
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-lg font-bold">Popup aziendale</h3>
          <p className="text-muted-foreground">
            Lascia vuoto un campo per usare il testo predefinito. Il catalogo
            resta invariato.
          </p>
        </div>
        <Button variant="outline" disabled={!voce} onClick={() => mostra(true)}>
          <Eye />
          Anteprima popup
        </Button>
      </div>
      <div
        className={ai ? "" : "grid gap-6 lg:grid-cols-[1.25fr_1fr] items-start"}
      >
        <div className="space-y-4 min-w-0">
          <div className="flex flex-wrap gap-1">
            {[
              ...(import.meta.env.DEV ? ["Assistente AI"] : []),
              "Contenuto",
              "Immagine",
              "Prestazioni",
              "Pulsanti",
              ...(!soloContatto(s) ? ["Dopo l’invio"] : []),
            ].map((t) => (
              <Button
                key={t}
                size="sm"
                variant={tab === t ? "scelta" : "ghost"}
                aria-pressed={tab === t}
                onClick={() => vai(t)}
              >
                {t}
              </Button>
            ))}
          </div>
          {ai && (
            <AssistentePopup
              s={s}
              voce={voce}
              seleziona={seleziona}
              cambia={cambia}
              settore={settore}
              settoreSet={settoreSet}
            />
          )}
          {tab === "Contenuto" && (
            <>
              {campoTesto(
                "Titolo sulla foto",
                p.titolo,
                base.titolo,
                (v) => set({ titolo: v }),
                50,
              )}
              {campoTesto(
                "Introduzione",
                p.intro,
                base.intro,
                (v) => set({ intro: v }),
                350,
              )}
              {campoTesto(
                "Domanda sopra le prestazioni",
                p.scelta,
                base.scelta,
                (v) => set({ scelta: v }),
              )}
              {campoTesto("Titolo del modulo", p.modulo, base.modulo, (v) =>
                set({ modulo: v }),
              )}
            </>
          )}
          {tab === "Immagine" && (
            <>
              <label>
                <span className="font-semibold flex items-center gap-2">
                  <ImagePlus className="size-4" />
                  Carica e ritaglia una foto
                </span>
                <Input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (!f) return;
                    if (
                      !["image/jpeg", "image/png", "image/webp"].includes(
                        f.type,
                      ) ||
                      f.size > 10000000
                    )
                      return avvisa("Scegli JPEG, PNG o WebP fino a 10 MB.");
                    avvisa("");
                    carica(f);
                  }}
                />
              </label>
              {errore && <p role="alert">{errore}</p>}
              <div className="grid grid-cols-3 gap-2">
                {Array.from({ length: 22 }, (_, i) => (
                  <button
                    type="button"
                    className={
                      "rounded-md overflow-hidden " +
                      (p.foto === i ? "ring-2 ring-orange-500" : "")
                    }
                    key={i}
                    aria-pressed={p.foto === i}
                    aria-label={"Copertina " + (i + 1)}
                    onClick={() => set({ foto: i, immagine: undefined })}
                  >
                    <Foto s={{ foto: i }} />
                  </button>
                ))}
              </div>
              <Button
                variant="outline"
                onClick={() => set({ foto: undefined, immagine: undefined })}
              >
                <RotateCcw />
                Usa la foto del servizio
              </Button>
            </>
          )}
          {tab === "Prestazioni" &&
            (voce ? (
              <>
                <label>
                  Prestazione
                  <select
                    className={campo}
                    value={voce}
                    onChange={(e) => seleziona(e.target.value)}
                  >
                    {s.opzioni.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
                {campoTesto(
                  "Descrizione della prestazione",
                  op.descrizione,
                  proposte[voce]?.[1] || "Spiega quando sceglierla",
                  (v) => voceSet({ descrizione: v }),
                  175,
                )}
                {!soloContatto(s) &&
                  campoTesto(
                    "Istruzioni per la compilazione",
                    op.aiuto,
                    aiutoVoce[voce] || "Quali informazioni servono?",
                    (v) => voceSet({ aiuto: v }),
                    200,
                  )}
                {campoTesto(
                  "Pulsante di invio per questa prestazione",
                  op.invia,
                  p.invia || base.invia,
                  (v) => voceSet({ invia: v }),
                  44,
                )}
              </>
            ) : (
              <p>Aggiungi una prestazione in Prezzi.</p>
            ))}
          {tab === "Pulsanti" && (
            <>
              {campoTesto(
                "Pulsante di invio",
                p.invia,
                base.invia,
                (v) => set({ invia: v }),
                44,
              )}
              {!soloContatto(s) &&
                campoTesto(
                  "Pulsante della bozza",
                  p.bozza,
                  base.bozza,
                  (v) => set({ bozza: v }),
                  36,
                )}
              <p className="text-muted-foreground">
                Il testo specifico della prestazione ha la precedenza. Per
                cambiare il pulsante che apre il popup usa la scheda Pulsanti
                del Super Admin.
              </p>
            </>
          )}
          {tab === "Dopo l’invio" &&
            base.passi.map((t, i) => (
              <div key={i}>
                {campoTesto(
                  "Passaggio " + (i + 1),
                  p.passi?.[i],
                  t,
                  (v) => {
                    const passi = [...(p.passi || [])];
                    passi[i] = v;
                    set({ passi });
                  },
                  230,
                )}
              </div>
            ))}
        </div>
        {!ai && (
          <div className="rounded-2xl border bg-muted/40 p-3 space-y-3">
            <span className="text-xs font-semibold text-muted-foreground">
              Anteprima in tempo reale
            </span>
            <div className="overflow-hidden rounded-xl border bg-card">
              <div className="relative">
                <Foto s={fotoPopup(s, voce)} />
                <div className="absolute inset-0 flex items-end px-4 pb-3 bg-gradient-to-t from-slate-950/90 to-transparent text-white font-bold text-xl break-words">
                  {live.titolo}
                </div>
              </div>
              <div className="space-y-3 p-4">
                <p>{live.intro}</p>
                {voce && (
                  <>
                    <strong className="block">{live.scelta}</strong>
                    <div className="rounded-xl border border-orange-300 bg-orange-50 dark:bg-orange-950 p-3">
                      <span className="flex items-center gap-2 font-semibold">
                        <Check className="size-4 text-orange-600" />
                        {voce}
                      </span>
                      {descrizione && (
                        <p className="mt-1 text-muted-foreground">
                          {descrizione}
                        </p>
                      )}
                    </div>
                  </>
                )}
                <strong className="block">{live.modulo}</strong>
                {!soloContatto(s) && live.aiuto && <p>{live.aiuto}</p>}
                <Button
                  variant="brand"
                  className="w-full whitespace-normal h-auto min-h-10"
                  aria-disabled
                >
                  {live.invia}
                </Button>
                <div className="text-center text-muted-foreground">
                  {soloContatto(s) ? "Solo richiesta di contatto" : live.bozza}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
      {foto && (
        <Ritaglio
          file={foto}
          chiudi={(v) => {
            if (v) set({ immagine: v, foto: undefined });
            carica(undefined);
          }}
        />
      )}
      <Dialog open={preview} onOpenChange={mostra}>
        <DialogContent
          ampiezza="spazio"
          struttura="contenuta"
          className="h-[92dvh] bg-muted p-0 gap-0 sm:rounded-2xl"
        >
          <div className="bg-card py-4 pl-5 pr-14 border-b">
            <DialogTitle>
              Anteprima · {s.titolo}
              {ai && settore ? " · " + sectorLabels[settore] : ""}
            </DialogTitle>
            <DialogDescription>
              Puoi cambiare prestazione. L’invio è disabilitato.
            </DialogDescription>
          </div>
          <div className="overflow-auto p-4 sm:p-5">
            <Dettaglio
              finestra
              iniziale={voce}
              dati={dati}
              s={ai ? perSettore(s, settore) : s}
              indietro={() => mostra(false)}
            />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
