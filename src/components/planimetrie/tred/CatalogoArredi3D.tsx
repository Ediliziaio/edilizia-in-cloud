import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { UniformSelect } from "@/components/ui/uniform-select";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { SimboloArredo } from "../editor/SimboloArredo";
import { GRUPPI_ARREDO_3D, TIPI_ARREDO_3D, nomeDelTipo, vociCatalogoArredi, type VoceCatalogo } from "../editor/catalogo";
import { modelloArredo } from "../../../../shared/planimetrie/modelliArredo";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
const SUGGERITI: Readonly<Record<string, readonly string[]>> = {
  soggiorno: ["Soggiorno", "Cucina"], cucina: ["Cucina"], bagno: ["Bagno"], lavanderia: ["Bagno"],
  camera: ["Camere"], studio: ["Camere"], garage: ["Esterni e garage"],
  balcone: ["Giardino e piscina"], terrazzo: ["Giardino e piscina"], giardino: ["Giardino e piscina"],
};
const COMPLEMENTI_CAMERA = new Set(["tenda", "quadro", "pianta_vaso"]);
const ARREDI_STUDIO = new Set(["scrivania", "sedia", "libreria", "armadio", "cassettiera", "lampada_piantana", ...COMPLEMENTI_CAMERA]);
const cercaIn = (s: string) => s.toLocaleLowerCase("it").normalize("NFD").replace(/\p{Diacritic}/gu, "").trim();

export function MiniaturaArredo({ voce }: { voce: Pick<VoceCatalogo, "tipo" | "larghezza" | "profondita" | "modello"> }) {
  const { larghezza, profondita } = voce, lato = Math.max(larghezza, profondita, 1);
  const anteprima = modelloArredo(voce.tipo, voce.modello)?.anteprima;
  if (anteprima) return <img alt="" loading="lazy" width={80} height={48} className="h-12 w-20 object-contain" src={import.meta.env.BASE_URL + anteprima}/>;
  return <svg aria-hidden="true" viewBox={`${-lato * .58} ${-lato * .58} ${lato * 1.16} ${lato * 1.16}`} className="size-9">
    <SimboloArredo tipo={voce.tipo} modello={voce.modello} larghezza={larghezza} profondita={profondita} colore="#37577a" spessore={lato / 32} />
  </svg>;
}

export function CatalogoArredi3D({ destinazione, tipo, modello, onScegli }: { destinazione: string; tipo: string; modello?: string; onScegli: (tipo: string, modello?: string) => void }) {
  const t = useT();
  const [ricerca, setRicerca] = useState("");
  const [gruppo, setGruppo] = useState("");
  const [tipoFiltro, setTipoFiltro] = useState("");
  const [varianti, setVarianti] = useState(false);
  const consigliati = SUGGERITI[destinazione] ?? [];
  const filtro = cercaIn(ricerca);
  const conVarianti = varianti || !!filtro;
  const elenco = useMemo(() => vociCatalogoArredi(filtro, conVarianti).filter(a => TIPI_ARREDO_3D.has(a.tipo)), [filtro, conVarianti]);
  const perLaStanza = (a: VoceCatalogo) => destinazione === "studio" ? ARREDI_STUDIO.has(a.tipo)
    : !consigliati.length || consigliati.includes(a.gruppo) || (destinazione === "camera" && COMPLEMENTI_CAMERA.has(a.tipo));
  const nelGruppo = elenco.filter(a => filtro || gruppo === "tutti" || (gruppo ? a.gruppo === gruppo : perLaStanza(a)));
  const tipiNelGruppo = [...new Set(nelGruppo.map(a => a.tipo))];
  const voci = varianti && !filtro && tipoFiltro ? nelGruppo.filter(a => a.tipo === tipoFiltro) : nelGruppo;
  const selezionata = (a: VoceCatalogo) => a.tipo === tipo && (!conVarianti || a.modello === modello);
  const etichetta = (a: VoceCatalogo) => conVarianti ? modelloArredo(a.tipo, a.modello)?.nome ?? a.nome : a.nome;
  const occorrenze = new Map<string, number>();
  for (const a of voci) occorrenze.set(etichetta(a), (occorrenze.get(etichetta(a)) ?? 0) + 1);
  const nomeVoce = (a: VoceCatalogo) => (occorrenze.get(etichetta(a)) ?? 0) > 1 ? nomeDelTipo(a.tipo) + " · " + etichetta(a) : etichetta(a);
  return <div className="space-y-2">
    <div className="relative">
      <Search aria-hidden className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground"/>
      <Input type="search" aria-label={t("Cerca un arredo")} placeholder={t("Cerca nel catalogo")} value={ricerca}
        onChange={e => setRicerca(e.target.value)} className="h-9 pl-8"/>
    </div>
    {!filtro && <div role="group" aria-label={t("Categorie del catalogo")} className="flex flex-wrap gap-1">
      {[...(consigliati.length ? [{ id: "", nome: "Per questa stanza" }] : []), { id: "tutti", nome: "Tutti" }, ...GRUPPI_ARREDO_3D.map(g => ({ id: g, nome: g }))].map(g =>
        <button key={g.id} type="button" aria-pressed={gruppo === g.id || (!consigliati.length && !gruppo && g.id === "tutti")}
          className="rounded-full border px-2 py-1 text-[11px] text-muted-foreground hover:bg-muted aria-pressed:border-primary/40 aria-pressed:bg-primary/10 aria-pressed:text-primary"
          onClick={() => { setGruppo(g.id); setTipoFiltro(""); }}>{t(g.nome)}</button>)}
    </div>}
    {!filtro && <label className="flex items-center gap-2 text-xs">
      <input type="checkbox" checked={varianti} onChange={e => setVarianti(e.target.checked)} />
      {t("Mostra le varianti")}
    </label>}
    {varianti && !filtro && tipiNelGruppo.length > 1 && <label className="block text-xs">
      {t("Tipo di arredo")}
      <UniformSelect value={tipoFiltro} onChange={e => setTipoFiltro(e.target.value)} className="mt-1 h-8 w-full">
        <option value="">{t("Tutti i tipi")}</option>
        {tipiNelGruppo.map(id => <option key={id} value={id}>{t(nomeDelTipo(id))}</option>)}
      </UniformSelect>
    </label>}
    <div role="group" aria-label={t("Arredi del catalogo")} className="grid max-h-48 grid-cols-2 gap-1.5 overflow-y-auto px-0.5 py-0.5">
      {voci.map(a => <button type="button" key={a.tipo + "/" + (a.modello ?? "")} aria-label={nomeVoce(a)} aria-pressed={selezionata(a)} onClick={() => onScegli(a.tipo, a.modello)}
        className={cn("flex min-h-20 flex-col items-center justify-center gap-1 rounded-lg border px-1.5 py-1.5 text-center text-[11px] font-medium leading-tight motion-safe:transition-colors",
          selezionata(a) ? "border-primary bg-primary/10 text-primary" : "bg-card hover:border-primary/40 hover:bg-muted/60")}>
        <MiniaturaArredo voce={a}/><span>{nomeVoce(a)}</span><span className="font-normal text-muted-foreground">{t("{larghezza} × {profondita} cm", { larghezza: String(a.larghezza ?? ""), profondita: String(a.profondita ?? "") })}</span>
      </button>)}
    </div>
    {!voci.length && <p role="status" className="text-xs text-muted-foreground">{t("Nessun arredo corrisponde alla ricerca.")}</p>}
  </div>;
}
