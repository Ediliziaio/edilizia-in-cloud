import { useEffect, useMemo, useRef, useState } from "react";
import { Box, Check, Download, FileText, Layers2, RotateCcw, RotateCw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { UniformSelect } from "@/components/ui/uniform-select";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { descrizioneMotoreFotorealistico, fotorealisticoDisponibile } from "@/lib/planimetrie/renderFotorealisticoLocale";
import { salvaRenderVisita, type VersioneRenderVisita } from "@/lib/planimetrie/renderVisitaArchivio";
import type { PiantaPer3D, Vista3D } from "@/lib/planimetrie/tred";
import type { OpzioniAspetto } from "@/lib/planimetrie/tred/aspettoOpzioni";
import { conFinitureSuggeriteCliente } from "@/lib/planimetrie/tred/finitureCliente";
import { preparaVistaCliente } from "@/lib/planimetrie/tred/vistaCliente";
import { useBlobRef } from "../useBlobRef";
import { catturaVistaProgetto } from "./fotogramma";
import type { InquadraturaRender3D } from "./RenderInquadratura3D";

const RAPPORTO = 4 / 3;
type Preset = "alto" | "spaccato";

interface Props {
  aperto: boolean;
  tipoIniziale?: Preset;
  pianta: PiantaPer3D;
  vista: Vista3D;
  aspetto: OpzioniAspetto;
  piano: string;
  pianoId: string;
  versione?: number;
  archivio?: VersioneRenderVisita;
  onChiudi: () => void;
  onRender: (dati: InquadraturaRender3D) => void;
}

export default function VistaClienteDialog({ aperto, tipoIniziale = "alto", pianta, vista, aspetto, piano, pianoId, versione, archivio, onChiudi, onRender }: Props) {
  const t = useT();
  const [tipo, setTipo] = useState<Preset>(tipoIniziale);
  const [localeId, setLocaleId] = useState("");
  const locali = pianta.locali.filter(l => l.contorno.length >= 3);
  const locale = locali.find(l => l.id === localeId);
  const [rotazione, setRotazione] = useState(0);
  const [paretiBasse, setParetiBasse] = useState(true);
  const [proponiFiniture, setProponiFiniture] = useState(false);
  const piantaVisibile = useMemo(() => proponiFiniture ? conFinitureSuggeriteCliente(pianta) : pianta, [pianta, proponiFiniture]);
  const [tentativo, setTentativo] = useState(0);
  const ultimoLavoro = useRef(Promise.resolve());
  const [salvataggi, setSalvataggi] = useState<Record<string, "salvando" | "salvata" | "errore">>({});
  const nome = tipo === "alto" ? t("Pianta arredata") : t("Spaccato 3D");
  const richiesta = useMemo(() => ({
    pianta: piantaVisibile, vista, aspetto: { ...aspetto, realistico: true, alberi: false, sfondoNeutro: true, dentro: false },
    tipo, localeId: piantaVisibile.locali.find(l => l.contorno.length >= 3 && l.id === localeId)?.id,
    rotazione: tipo === "spaccato" ? rotazione : 0, paretiBasse, tentativo,
  }), [piantaVisibile, vista, aspetto, tipo, localeId, rotazione, paretiBasse, tentativo]);
  const [esito, setEsito] = useState<{ richiesta: typeof richiesta; immagine?: Blob; preparata?: ReturnType<typeof preparaVistaCliente>; errore?: string }>();
  const attuale = esito?.richiesta === richiesta ? esito : undefined;
  const foto = useBlobRef<HTMLImageElement>(attuale?.immagine, "src");
  const scarica = useBlobRef<HTMLAnchorElement>(attuale?.immagine, "href");

  useEffect(() => {
    let chiuso = false;
    // Un solo canvas alla volta anche quando si ruota velocemente su un tablet.
    ultimoLavoro.current = ultimoLavoro.current.then(async () => {
      if (chiuso) return;
      try {
        const preparata = preparaVistaCliente(richiesta.pianta, { vista, tipo: richiesta.tipo, localeId: richiesta.localeId, rotazione: richiesta.rotazione,
          paretiBasse: richiesta.paretiBasse, aspetto: RAPPORTO });
        const immagine = await catturaVistaProgetto({ ...preparata, vista, aspetto: richiesta.aspetto, larghezza: 1200, altezza: 900 });
        if (!chiuso) setEsito({ richiesta, preparata, immagine });
      } catch (e) {
        if (!chiuso) setEsito({ richiesta, errore: e instanceof Error ? e.message : t("Anteprima non disponibile.") });
      }
    });
    return () => { chiuso = true; };
  }, [vista, richiesta, t]);

  const varianteVista = [tipo, locale && "ambiente-" + encodeURIComponent(locale.id), richiesta.rotazione, tipo === "spaccato" && paretiBasse ? "sezione" : "", proponiFiniture ? "finiture-proposte" : "progetto"].filter(Boolean).join("-");
  const nomeVista = [nome, locale?.nome, tipo === "spaccato" && rotazione ? rotazione + "°" : "", tipo === "spaccato" && paretiBasse ? t("Pareti ribassate") : "",
    proponiFiniture ? t("Finiture proposte") : ""].filter(Boolean).join(" · ");
  const idAnteprima = pianoId + "/vista-cliente/anteprima/" + varianteVista;
  const chiaveSalvataggio = JSON.stringify([archivio, idAnteprima]);
  const salvataggio = salvataggi[chiaveSalvataggio];
  const includiNelPdf = async () => {
    if (!archivio || !attuale?.immagine || !attuale.preparata || salvataggio === "salvando" || salvataggio === "salvata") return;
    setSalvataggi(s => ({ ...s, [chiaveSalvataggio]: "salvando" }));
    try {
      await salvaRenderVisita(archivio, { id: idAnteprima, nome: nomeVista, piano, data: new Date().toISOString(), anteprima: attuale.immagine,
        render: attuale.immagine, telecamera: attuale.preparata.telecamera, presentazioneCliente: "anteprima" });
      setSalvataggi(s => ({ ...s, [chiaveSalvataggio]: "salvata" }));
    } catch {
      setSalvataggi(s => ({ ...s, [chiaveSalvataggio]: "errore" }));
    }
  };
  const renderizza = () => {
    if (!attuale?.preparata) return;
    onRender({ ...attuale.preparata, localeId: locale?.id, vista, aspetto: richiesta.aspetto, ambiente: "presentazione", esterno: false,
      preparaScena: pianta => preparaVistaCliente(pianta, { tipo, vista, rotazione: richiesta.rotazione, paretiBasse, aspetto: RAPPORTO }).scena,
      nome: nomeVista, piano, pianoId, archivio, versione, proporzioni: RAPPORTO, varianteVista });
  };
  return <Dialog open={aperto} onOpenChange={aperto => { if (!aperto) onChiudi(); }}>
    <DialogContent className="max-h-[94dvh] max-w-4xl overflow-y-auto">
      <DialogHeader>
        <DialogTitle>{t("Vista per il cliente")}</DialogTitle>
        <DialogDescription>{piano} · {vista === "fatto" ? t("Stato di fatto") : vista === "confronto" ? t("Confronto") : t("Progetto")}</DialogDescription>
      </DialogHeader>
      <div className="flex flex-wrap items-center gap-3">
        <ToggleGroup type="single" aria-label={t("Tipo di vista")} value={tipo} variant="outline" size="sm"
          onValueChange={v => { if (v === "alto" || v === "spaccato") setTipo(v); }}>
          <ToggleGroupItem value="alto" className="gap-1.5"><Layers2 className="size-4" />{t("Pianta arredata")}</ToggleGroupItem>
          <ToggleGroupItem value="spaccato" className="gap-1.5"><Box className="size-4" />{t("Spaccato 3D")}</ToggleGroupItem>
        </ToggleGroup>
        {!!locali.length && <label className="flex items-center gap-2 text-sm">{t("Ambiente")}
          <UniformSelect className="h-8 max-w-56" value={locale?.id ?? ""} onChange={e => setLocaleId(e.target.value)}>
            <option value="">{t("Tutto il piano")}</option>
            {locali.map(l => <option key={l.id} value={l.id}>{l.nome}</option>)}
          </UniformSelect>
        </label>}
        <label className="flex items-center gap-2 text-sm"><Switch checked={proponiFiniture} onCheckedChange={setProponiFiniture} />
          {t("Proponi finiture")}</label>
        {tipo === "spaccato" && <>
          <div className="flex items-center gap-1">
            <Button size="icon" className="size-8" variant="ghost" aria-label={t("Ruota a sinistra di 45°")}
              onClick={() => setRotazione(r => (r + 315) % 360)}><RotateCcw className="size-4" /></Button>
            <output aria-label={t("Rotazione")} className="w-10 text-center text-sm tabular-nums">{rotazione}°</output>
            <Button size="icon" className="size-8" variant="ghost" aria-label={t("Ruota a destra di 45°")}
              onClick={() => setRotazione(r => (r + 45) % 360)}><RotateCw className="size-4" /></Button>
          </div>
          <label className="flex items-center gap-2 text-sm"><Switch checked={paretiBasse} onCheckedChange={setParetiBasse} />
            {t("Abbassa le pareti in primo piano")}</label>
        </>}
      </div>
      <div className="grid min-h-36 place-items-center overflow-hidden rounded-lg border bg-muted/25" aria-busy={!attuale}>
        {attuale?.immagine ? <img ref={foto} alt={[nome, locale?.nome, piano].filter(Boolean).join(" · ")} className="max-h-[56dvh] w-full object-contain" />
          : attuale?.errore ? <div className="p-4 text-center"><p role="alert" className="mb-2 text-sm">{attuale.errore}</p>
            <Button variant="outline" size="sm" onClick={() => setTentativo(n => n + 1)}>{t("Riprova")}</Button></div>
          : <span role="status" className="text-sm text-muted-foreground">{t("Preparo l’inquadratura 3D")}</span>}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {fotorealisticoDisponibile() && <span className="mr-auto text-xs text-muted-foreground">{t(descrizioneMotoreFotorealistico())}</span>}
        {attuale?.immagine && <Button asChild size="sm" variant="outline"><a ref={scarica} download={`${piano}-${nomeVista}.png`}>
          <Download className="size-4" />{t("Scarica immagine")}</a></Button>}
        {archivio && attuale?.immagine && <Button type="button" size="sm" variant="outline" onClick={() => void includiNelPdf()}
          disabled={salvataggio === "salvando" || salvataggio === "salvata"}>
          {salvataggio === "salvata" ? <Check className="size-4" /> : <FileText className="size-4" />}
          {salvataggio === "salvata" ? t("Aggiunto al PDF") : salvataggio === "salvando" ? t("Salvataggio…") : t("Includi nel PDF")}
        </Button>}
        {salvataggio === "errore" && <span role="alert" className="text-xs text-destructive">{t("Archivio del browser non disponibile.")}</span>}
        {fotorealisticoDisponibile() && <Button type="button" size="sm" disabled={!attuale?.immagine} onClick={renderizza}>
          <Sparkles className="size-4" />{t("Render fotorealistico")}</Button>}
      </div>
    </DialogContent>
  </Dialog>;
}
