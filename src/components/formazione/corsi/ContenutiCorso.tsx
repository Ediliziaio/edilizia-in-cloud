import { useState } from "react";
import { ClipboardList, Eye, FileText, Film, HelpCircle, Image as Immagine, Link2, MoreHorizontal, Plus, Type } from "lucide-react";
import { toast } from "sonner";
import { VisoreContenuto } from "@/components/formazione/VisoreContenuto";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  TIPI_CONTENUTO, contenutiDelModulo, contenutiGenerali, daCompletare, mettiContenuto, moduloNuovo, siApre, spostaContenuto, spostaModulo, tipoVero, togliModulo,
  type Contenuto, type Corso,
} from "@/lib/formazione/corsi";
import { pesoFile, urlContenuto } from "@/lib/formazione/fileCorso";
import type { PortalAssetType } from "@/lib/portalLearningApi";
import { ContenutoDialog } from "./ContenutoDialog";

const ICONE: Record<PortalAssetType, typeof FileText> = {
  video: Film, pdf: FileText, documento: FileText, procedura: ClipboardList, quiz: HelpCircle, link: Link2, testo: Type, immagine: Immagine,
};

type Cambia = (cambia: (corso: Corso) => Corso) => void;
type Voce = { testo: string; onSelect: () => void; spenta?: boolean; rossa?: boolean };

function MenuVoci({ di, voci }: { di: string; voci: Voce[] }) {
  return <DropdownMenu>
    <DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label={di}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
    <DropdownMenuContent align="end">{voci.map((v) => (
      <DropdownMenuItem key={v.testo} disabled={v.spenta} onSelect={v.onSelect} className={v.rossa ? "text-destructive focus:text-destructive" : undefined}>{v.testo}</DropdownMenuItem>
    ))}</DropdownMenuContent>
  </DropdownMenu>;
}

export function ContenutiCorso({ companyId, corso, bloccato, onCambia }: { companyId: string; corso: Corso; bloccato: boolean; onCambia: Cambia }) {
  const t = useT();
  const [scrivo, setScrivo] = useState<{ contenuto?: Contenuto; moduloId?: string } | null>(null);
  const [guardo, setGuardo] = useState<{ contenuto: Contenuto; url: string | null } | null>(null);
  const generali = contenutiGenerali(corso);

  const apri = async (contenuto: Contenuto) => {
    try {
      setGuardo({ contenuto, url: await urlContenuto(contenuto) });
    } catch {
      toast.error(t("Impossibile aprire il materiale."));
    }
  };

  const togli = (contenuto: Contenuto) => {
    const posto = corso.assets.indexOf(contenuto);
    onCambia((c) => ({ ...c, assets: c.assets.filter((x) => x.id !== contenuto.id) }));
    toast(t("«{title}» tolto dal corso", { title: contenuto.title }), {
      action: { label: t("Annulla"), onClick: () => onCambia((c) => (c.assets.some((x) => x.id === contenuto.id) ? c : { ...c, assets: [...c.assets.slice(0, posto), contenuto, ...c.assets.slice(posto)] })) },
    });
  };

  const riga = (contenuto: Contenuto, i: number, tutti: Contenuto[]) => {
    const tipo = tipoVero(contenuto), Icona = ICONE[tipo], buchi = daCompletare(contenuto), aperto = siApre(contenuto);
    const nota = !aperto ? t("Non si apre: manca il file o il testo") : buchi === 1 ? t("1 punto da completare") : buchi ? t("{n} punti da completare", { n: buchi }) : "";
    return <li key={contenuto.id} className="flex items-center gap-2 px-3 py-1.5">
      <Icona className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <button type="button" className="min-w-0 flex-1 rounded text-left hover:underline disabled:no-underline" disabled={bloccato && !aperto}
        onClick={() => (bloccato ? void apri(contenuto) : setScrivo({ contenuto }))}>
        <span className="block truncate text-sm">{contenuto.title}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {[t(TIPI_CONTENUTO[tipo]), pesoFile(contenuto.fileSize)].filter(Boolean).join(" · ")}
          {nota && <span className="text-orange-800 dark:text-orange-300"> · {nota}</span>}
        </span>
      </button>
      <Button type="button" variant="ghost" size="icon" className="h-8 w-8 shrink-0" disabled={!aperto} aria-label={t("Guarda «{title}»", { title: contenuto.title })} onClick={() => void apri(contenuto)}><Eye className="h-4 w-4" /></Button>
      {!bloccato && <MenuVoci di={t("Altro su «{title}»", { title: contenuto.title })} voci={[
        { testo: t("Modifica"), onSelect: () => setScrivo({ contenuto }) },
        { testo: t("Sposta su"), spenta: i === 0, onSelect: () => onCambia((c) => spostaContenuto(c, contenuto.id, -1)) },
        { testo: t("Sposta giù"), spenta: i === tutti.length - 1, onSelect: () => onCambia((c) => spostaContenuto(c, contenuto.id, 1)) },
        { testo: t("Togli"), rossa: true, onSelect: () => togli(contenuto) },
      ]} />}
    </li>;
  };

  return <div className="space-y-3">
    {corso.modules.map((modulo, i) => {
      const contenuti = contenutiDelModulo(corso, modulo.id);
      const nome = modulo.title.trim() || t("Modulo senza titolo");
      return <section key={modulo.id} aria-label={nome} className="rounded-lg border">
        <div className="flex items-center gap-2 border-b bg-muted/40 px-3 py-1.5">
          <Input value={modulo.title} disabled={bloccato} maxLength={180} aria-label={t("Titolo del modulo {n}", { n: i + 1 })} placeholder={t("Titolo del modulo")}
            className="h-8 min-w-0 flex-1 border-transparent bg-transparent px-1 text-sm font-semibold shadow-none hover:border-input focus-visible:bg-background disabled:cursor-default disabled:opacity-100"
            onChange={(e) => { const title = e.target.value; onCambia((c) => ({ ...c, modules: c.modules.map((m) => (m.id === modulo.id ? { ...m, title } : m)) })); }} />
          {!bloccato && <>
            <Button type="button" variant="ghost" size="sm" className="h-8 gap-1 px-2 text-xs" onClick={() => setScrivo({ moduloId: modulo.id })} aria-label={t("Aggiungi contenuto a «{title}»", { title: nome })}><Plus className="h-3.5 w-3.5" />{t("Contenuto")}</Button>
            <MenuVoci di={t("Altro su «{title}»", { title: nome })} voci={[
              { testo: t("Sposta su"), spenta: i === 0, onSelect: () => onCambia((c) => spostaModulo(c, modulo.id, -1)) },
              { testo: t("Sposta giù"), spenta: i === corso.modules.length - 1, onSelect: () => onCambia((c) => spostaModulo(c, modulo.id, 1)) },
              { testo: contenuti.length ? t("Togli il modulo, tieni i contenuti") : t("Togli il modulo"), rossa: true, onSelect: () => onCambia((c) => togliModulo(c, modulo.id)) },
            ]} />
          </>}
        </div>
        {contenuti.length ? <ul className="divide-y">{contenuti.map(riga)}</ul> : <p className="px-3 py-3 text-sm text-muted-foreground">{t("Ancora nessun contenuto.")}</p>}
      </section>;
    })}
    {generali.length > 0 && <section aria-label={t("Fuori dai moduli")} className="rounded-lg border">
      <h3 className="border-b bg-muted/40 px-4 py-2.5 text-sm font-semibold">{t("Fuori dai moduli")}</h3>
      <ul className="divide-y">{generali.map(riga)}</ul>
    </section>}
    {!bloccato && <div className="flex flex-wrap justify-end gap-2">
      <Button type="button" variant="outline" size="sm" onClick={() => onCambia((c) => ({ ...c, modules: [...c.modules, moduloNuovo(t("Modulo {n}", { n: c.modules.length + 1 }))] }))}><Plus className="mr-1 h-4 w-4" />{t("Modulo")}</Button>
      {!corso.modules.length && <Button type="button" size="sm" onClick={() => setScrivo({})}><Plus className="mr-1 h-4 w-4" />{t("Contenuto")}</Button>}
    </div>}

    {scrivo && <ContenutoDialog companyId={companyId} corsoId={corso.id} contenuto={scrivo.contenuto} moduloId={scrivo.moduloId} moduli={corso.modules} onClose={() => setScrivo(null)}
      onSalva={(contenuto) => { onCambia((c) => mettiContenuto(c, contenuto)); setScrivo(null); }} />}
    {guardo && <Dialog open onOpenChange={(aperto) => { if (!aperto) setGuardo(null); }}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader><DialogTitle>{guardo.contenuto.title}</DialogTitle><DialogDescription>{t("Così lo vede chi segue il corso.")}</DialogDescription></DialogHeader>
        <VisoreContenuto asset={guardo.contenuto} url={guardo.url} />
      </DialogContent>
    </Dialog>}
  </div>;
}
