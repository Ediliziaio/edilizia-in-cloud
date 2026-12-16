import { UniformSelect } from "@/components/ui/uniform-select";
import { useMemo, useState } from "react";
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogHeader, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { abacoSerramenti } from "@/lib/planimetrie/abachi";
import { eAmbienteInterno, type Locale, type Planimetria } from "../../../../shared/planimetrie/modello";
import type { Pianta } from "./adattatore";
import { arrediMobili, anteprimaUnione, confermaUnione, confiniStanze } from "./unisciStanze";
import { apertureSulTratto } from "./trattiParete";
import { puntoSulMuro } from "./geometria";
import { scriviMetri } from "./misure";

export function UnisciStanzeDialog({ pianta, documento, pianoId, propostaId, principale, locali, onChiudi, onApplica }: {
  pianta: Pianta; documento: Planimetria; pianoId: string; propostaId: string; principale: Locale; locali: Locale[];
  onChiudi: () => void; onApplica: (p: Pianta, id: string) => void;
}) {
  const t = useT();
  const [secondaId, setSecondaId] = useState("");
  const [scelto, setScelto] = useState("");
  const [nome, setNome] = useState(principale.nome);
  const [togli, setTogli] = useState(false);
  const seconda = locali.find(l => l.id === secondaId);
  const confini = useMemo(() => seconda ? confiniStanze(pianta, principale, seconda) : [], [pianta, principale, seconda]);
  const indice = confini.length === 1 ? 0 : scelto === "" ? -1 : Number(scelto);
  const confine = confini[indice];
  const anteprima = useMemo(() => seconda && confine ? anteprimaUnione(pianta, documento, pianoId, propostaId, principale, seconda, confine) : undefined,
    [seconda, confine, pianta, documento, pianoId, propostaId, principale]);
  const mobili = seconda ? arrediMobili(pianta, seconda) : [];
  const aperture = confine ? apertureSulTratto(pianta, confine.muro.id, confine.tratto) : [];
  const abaco = aperture.length ? abacoSerramenti(documento, pianoId, "progetto:" + propostaId) : [];
  return <Dialog open onOpenChange={aperto => { if (!aperto) onChiudi(); }}>
    <DialogContent>
      <DialogHeader><DialogTitle>{t("Unisci stanze")}</DialogTitle><DialogDescription>{principale.nome}</DialogDescription></DialogHeader>
      <label className="grid gap-1 text-sm">{t("Stanza da unire")}
        <UniformSelect className="h-9 rounded-md border bg-background px-2" value={secondaId} onChange={e => { setSecondaId(e.target.value); setScelto(""); setTogli(false); }}>
          <option value="">{t("Seleziona una stanza")}</option>
          {locali.filter(l => l.id !== principale.id && eAmbienteInterno(l)).map(l => <option key={l.id} value={l.id}>{l.nome}</option>)}
        </UniformSelect>
      </label>
      {seconda && !confini.length && <p role="status">{t("Le stanze selezionate non condividono un tratto demolibile.")}</p>}
      {confini.length > 1 && <label className="grid gap-1 text-sm">{t("Le stanze condividono più tratti. Scegli quale demolire.")}
        <UniformSelect className="h-9 rounded-md border bg-background px-2" value={scelto} onChange={e => setScelto(e.target.value)}>
          <option value="">{t("Scegli il tratto da demolire")}</option>
          {confini.map((c, i) => {
            const p = puntoSulMuro(c.muro, (c.tratto.da + c.tratto.a) / 2);
            return <option key={i} value={i}>{t("Tratto comune")} {i + 1} · {scriviMetri(c.tratto.a - c.tratto.da)} m · X {scriviMetri(p.x)} / Y {scriviMetri(-p.y)}</option>;
          })}
        </UniformSelect>
      </label>}
      {confine && <p className="text-sm">{t("Tratto comune")} · {scriviMetri(confine.tratto.a - confine.tratto.da)} m</p>}
      {confine && !anteprima && <p role="alert">{t("Il tratto scelto non unisce soltanto questi due locali oppure interferisce con un vano o con zone radianti a passo diverso.")}</p>}
      {anteprima && <>
        <label className="grid gap-1 text-sm">{t("Nome del nuovo ambiente")}<Input value={nome} maxLength={120} onChange={e => setNome(e.target.value)} /></label>
        {aperture.length > 0 && <p className="text-sm">{t("Aperture da demolire")} · {aperture.map(a => [abaco.find(r => r.id === a.id)?.codice, a.tipo].filter(Boolean).join(" ")).join(", ")}</p>}
        {mobili.length > 0 && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={togli} onChange={e => setTogli(e.target.checked)} />
          {t("Togli gli arredi di {nome}", { nome: seconda!.nome })} ({mobili.length})</label>}
      </>}
      <DialogFooter><Button variant="outline" onClick={onChiudi}>{t("Annulla")}</Button>
        <Button disabled={!anteprima || !nome.trim()} onClick={() => {
          if (anteprima && nome.trim()) onApplica(confermaUnione(anteprima, nome, togli ? mobili.map(e => e.id) : [], principale), anteprima.locale.id);
        }}>{t("Conferma unione")}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
