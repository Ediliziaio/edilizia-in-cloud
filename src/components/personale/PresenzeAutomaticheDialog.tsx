import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { UniformSelect } from "@/components/ui/uniform-select";
import { oggiRoma } from "@/hooks/useOperai";
import type { useRegolePersonale } from "@/hooks/useRegolePersonale";
import { presenzaDaOrarioPossibile, senzaOrario } from "@/lib/personale/regolePersonale";
import type { HrProfilo } from "@/types/hr";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Chi non timbra risulta presente secondo il suo orario: una scelta sola per tutta l'azienda. */
export function PresenzeAutomaticheDialog({ regola, profili, onClose }: { regola: ReturnType<typeof useRegolePersonale>; profili: HrProfilo[]; onClose: () => void }) {
  const t = useT();
  const { regole, salva } = regola;
  const [accesa, setAccesa] = useState(!!regole.presenze_da_orario_dal);
  const [dal, setDal] = useState(regole.presenze_da_orario_dal ?? oggiRoma());
  const [esclusi, setEsclusi] = useState<Set<string>>(() => new Set(regole.presenze_esclusi));
  const [daRapportini, setDaRapportini] = useState(regole.presenze_da_rapportini);
  const [valeRapportino, setValeRapportino] = useState(regole.rapportino_vale_su_timbratura);
  const cambiaRapportini = daRapportini !== regole.presenze_da_rapportini || valeRapportino !== regole.rapportino_vale_su_timbratura;
  const [cerca, setCerca] = useState("");
  const persone = useMemo(() => profili.filter(presenzaDaOrarioPossibile).sort((a, b) => `${a.cognome} ${a.nome}`.localeCompare(`${b.cognome} ${b.nome}`, "it")), [profili]);
  const mancaOrario = persone.filter((p) => senzaOrario(p) && !esclusi.has(p.id)).length;
  const testo = cerca.trim().toLocaleLowerCase("it-IT");
  const visibili = testo ? persone.filter((p) => `${p.nome} ${p.cognome} ${p.mansione ?? ""}`.toLocaleLowerCase("it-IT").includes(testo)) : persone;
  const ore = (p: HrProfilo) => senzaOrario(p) ? t("Orario da scrivere") : t("{ore} ore al giorno", { ore: String(p.ore_giornaliere).replace(".", ",") });
  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="flex max-h-[90dvh] max-w-lg flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle>{t("Presenze di chi non timbra")}</DialogTitle>
          <DialogDescription>{t("Come si riempiono le presenze quando mancano le timbrature.")}</DialogDescription>
        </DialogHeader>
        <div className="-mx-1 min-h-0 space-y-3 overflow-y-auto px-1">
          <div className="space-y-3 rounded-lg border p-3">
            <label className="flex cursor-pointer items-center justify-between gap-4">
              <span><span className="block text-sm font-medium">{t("Il rapportino approvato segna la presenza")}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">{t("Se il rapportino si corregge, la presenza segue. Le ferie e le ore che hai scritto diverse non cambiano.")}</span></span>
              <Switch aria-label={t("Il rapportino approvato segna la presenza")} checked={daRapportini} onCheckedChange={setDaRapportini} />
            </label>
            {daRapportini && <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <Label htmlFor="presenze-timbrato" className="text-xs font-normal">{t("Se la persona ha anche timbrato")}</Label>
              <UniformSelect id="presenze-timbrato" className="w-full sm:w-60" value={valeRapportino ? "rapportino" : "timbratura"} onChange={(e) => setValeRapportino(e.target.value === "rapportino")}>
                <option value="timbratura">{t("Contano le ore timbrate")}</option>
                <option value="rapportino">{t("Contano le ore del rapportino")}</option>
              </UniformSelect>
            </div>}
            {cambiaRapportini && daRapportini && <p className="text-xs text-muted-foreground">{t("Vale dal mese scorso in poi. I mesi chiusi non cambiano.")}</p>}
          </div>
          <label className="flex cursor-pointer items-center justify-between gap-4 rounded-lg border p-3">
            <span><span className="block text-sm font-medium">{t("Segna le presenze da solo")}</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">{t("Ogni giorno lavorativo chi non timbra risulta presente per le ore del suo orario. Ferie, permessi, malattia e festività restano come sono.")}</span></span>
            <Switch aria-label={t("Segna le presenze da solo")} checked={accesa} onCheckedChange={setAccesa} />
          </label>
          {accesa ? <>
            <div className="space-y-1">
              <Label htmlFor="presenze-auto-dal">{t("A partire dal")}</Label>
              <Input id="presenze-auto-dal" type="date" className="w-44" value={dal} onChange={(e) => setDal(e.target.value)} />
              <p className="text-xs text-muted-foreground">{t("I giorni già registrati e i mesi chiusi non cambiano.")}</p>
            </div>
            {mancaOrario > 0 && <p className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-950">
              {mancaOrario === 1 ? t("1 persona non ha l'orario scritto: finché manca non la segno presente.") : t("{n} persone non hanno l'orario scritto: finché manca non le segno presenti.", { n: mancaOrario })}{" "}
              <Link className="font-medium underline" to="/azienda/personale?tab=profili&filtro=senzaOrario" onClick={onClose}>{t("Vedi chi")}</Link>
            </p>}
            <div className="space-y-2">
              <p className="text-sm font-medium">{t("Per chi vale")}</p>
              {persone.length > 10 && <Input aria-label={t("Cerca una persona")} placeholder={t("Cerca una persona")} value={cerca} onChange={(e) => setCerca(e.target.value)} />}
              <ul className="max-h-60 divide-y overflow-y-auto rounded-lg border">
                {visibili.map((p) => (
                  <li key={p.id}><label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-sm">
                    <Checkbox checked={!esclusi.has(p.id)} aria-label={`${p.nome} ${p.cognome}`}
                      onCheckedChange={(v) => setEsclusi((s) => { const n = new Set(s); if (v) n.delete(p.id); else n.add(p.id); return n; })} />
                    <span className="min-w-0 flex-1 truncate">{p.nome} {p.cognome}</span>
                    <span className={senzaOrario(p) ? "text-xs text-amber-800" : "text-xs text-muted-foreground"}>{ore(p)}</span>
                  </label></li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">{t("Chi timbra di solito continua con le sue timbrature: se se ne dimentica, lo vedi. Partite IVA e collaboratori restano fuori.")}</p>
            </div>
          </> : <p className="text-sm text-muted-foreground">{daRapportini ? t("Spento: contano solo le timbrature, i rapportini e quello che scrivi a mano.") : t("Spento: contano solo le timbrature e quello che scrivi a mano.")}</p>}
        </div>
        <DialogFooter className="gap-2 sm:space-x-0">
          <Button variant="outline" onClick={onClose}>{t("Annulla")}</Button>
          <Button disabled={salva.isPending || (accesa && !dal)} onClick={() => salva.mutate({ presenze_da_orario_dal: accesa ? dal : null, presenze_esclusi: [...esclusi], presenze_da_rapportini: daRapportini, rapportino_vale_su_timbratura: valeRapportino }, { onSuccess: onClose })}>{t("Salva")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
