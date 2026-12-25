import { useMemo, useState } from "react";
import { toast } from "sonner";
import { SaldoRichiestaBox } from "@/components/personale/SaldoRichiestaBox";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useCreateRichiesta, type RichiestaWithProfilo } from "@/hooks/useRichieste";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { assenzeSovrapposte } from "@/lib/personale/richieste";
import { conSaldo } from "@/lib/personale/saldoRichiesta";
import { eAssenza, GRUPPI_TIPO_RICHIESTA, NOME_TIPO_RICHIESTA, oreAmmesse } from "@/lib/personale/tipiRichiesta";
import { cn } from "@/lib/utils";
import type { HrProfilo, RichiestaTipo } from "@/types/hr";
import { ChiManca } from "./ChiManca";
import { durataRichiesta } from "./testiRichiesta";

export function NuovaRichiestaDialog({ profili, richieste, puoApprovare, personaIniziale = "", onClose, onCreata }: {
  profili: HrProfilo[]; richieste: RichiestaWithProfilo[]; puoApprovare: boolean; personaIniziale?: string; onClose: () => void; onCreata: (id: string) => void;
}) {
  const t = useT();
  const create = useCreateRichiesta();
  const companyId = useEffectiveCompanyId();
  const [profiloId, setProfiloId] = useState(personaIniziale);
  const [tipo, setTipo] = useState<RichiestaTipo>("ferie");
  const [dal, setDal] = useState("");
  const [al, setAl] = useState("");
  const [aOre, setAOre] = useState(false);
  const [ore, setOre] = useState("");
  const [motivo, setMotivo] = useState("");
  const attivi = useMemo(() => profili.filter((p) => p.attivo).sort((a, b) => `${a.cognome} ${a.nome}`.localeCompare(`${b.cognome} ${b.nome}`, "it")), [profili]);
  const persona = profili.find((p) => p.id === profiloId);

  const periodo = !!dal && !!al && al >= dal;
  const possibiliOre = oreAmmesse(tipo, dal, al);
  const conOre = possibiliOre && aOre;
  const oreRichieste = conOre && ore.trim() ? Number(ore) : null;
  const oreValide = !conOre || (oreRichieste != null && oreRichieste > 0 && oreRichieste <= 24);
  const bozza = { id: "", tipo, stato: "in_attesa", profilo_id: profiloId, data_inizio: dal, data_fine: al, ore_richieste: oreRichieste };
  const assenti = periodo && profiloId ? assenzeSovrapposte(bozza, richieste) : [];

  const salva = (approva: boolean) => {
    if (!profiloId || !dal || !al) { toast.error(t("Scegli la persona e le date")); return; }
    if (al < dal) { toast.error(t("La data fine non può essere precedente alla data inizio")); return; }
    if (!oreValide) { toast.error(t("Scrivi quante ore")); return; }
    create.mutate(
      { profilo_id: profiloId, tipo, data_inizio: dal, data_fine: al, ore_richieste: oreRichieste, motivo: motivo.trim() || null, approva },
      { onSuccess: ({ id }) => { onCreata(id); onClose(); } },
    );
  };

  return (
    <Dialog open onOpenChange={(aperto) => { if (!aperto) onClose(); }}>
      <DialogContent className="max-h-[90dvh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("Nuova richiesta")}</DialogTitle>
          <DialogDescription className="max-sm:sr-only">{t("Per conto di una persona: ferie, permessi, malattia o altro.")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="nr-persona">{t("Persona")}</Label>
            <Select value={profiloId} onValueChange={setProfiloId}>
              <SelectTrigger id="nr-persona"><SelectValue placeholder={t("Seleziona persona…")} /></SelectTrigger>
              <SelectContent>
                {attivi.length === 0 && <p className="px-3 py-2 text-sm text-muted-foreground">{t("Nessun profilo attivo disponibile")}</p>}
                {attivi.map((p) => <SelectItem key={p.id} value={p.id}>{p.cognome} {p.nome}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="nr-tipo">{t("Tipo")}</Label>
            <Select value={tipo} onValueChange={(v) => setTipo(v as RichiestaTipo)}>
              <SelectTrigger id="nr-tipo"><SelectValue /></SelectTrigger>
              <SelectContent>
                {GRUPPI_TIPO_RICHIESTA.map((g) => (
                  <SelectGroup key={g.titolo}>
                    <SelectLabel>{t(g.titolo)}</SelectLabel>
                    {g.tipi.map((x) => <SelectItem key={x} value={x}>{t(NOME_TIPO_RICHIESTA[x])}</SelectItem>)}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="nr-dal">{t("Dal")}</Label>
              {/* La fine segue l'inizio: la maggior parte delle richieste è di un giorno. */}
              <Input id="nr-dal" type="date" value={dal} onChange={(e) => { const v = e.target.value; setDal(v); if (!al || al < v || al === dal) setAl(v); }} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="nr-al">{t("Al")}</Label>
              <Input id="nr-al" type="date" min={dal || undefined} value={al} onChange={(e) => setAl(e.target.value)} />
            </div>
          </div>
          {possibiliOre && (
            <div className="flex flex-wrap items-center gap-2">
              <div role="group" aria-label={t("Durata")} className="flex rounded-lg border p-0.5">
                {[{ v: false, l: "Tutto il giorno" }, { v: true, l: "Solo alcune ore" }].map((x) => (
                  <button key={x.l} type="button" aria-pressed={aOre === x.v} onClick={() => setAOre(x.v)}
                    className={cn("min-h-8 rounded-md px-3 text-sm", aOre === x.v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>{t(x.l)}</button>
                ))}
              </div>
              {aOre && <label className="flex items-center gap-2 text-sm"><Input type="number" inputMode="decimal" min={0.5} max={24} step={0.5} className="h-9 w-20" value={ore} onChange={(e) => setOre(e.target.value)} aria-label={t("Quante ore")} />{t("ore")}</label>}
            </div>
          )}
          {periodo && dal !== al && <p className="text-xs text-muted-foreground">{t("Durata")}: {durataRichiesta(bozza, t)}</p>}
          {persona && companyId && periodo && oreValide && conSaldo(tipo) && <SaldoRichiestaBox companyId={companyId} persona={persona} richiesta={{ ...bozza, tipo }} />}
          {eAssenza(tipo) && assenti.length > 0 && <div className="text-sm"><ChiManca dal={dal} al={al} assenti={assenti} /></div>}
          <div className="space-y-1.5">
            <Label htmlFor="nr-motivo">{t("Motivo (facoltativo)")}</Label>
            <Textarea id="nr-motivo" rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          </div>
        </div>
        <DialogFooter className="gap-2 sm:space-x-0">
          <Button variant={puoApprovare ? "outline" : "default"} disabled={create.isPending} onClick={() => salva(false)}>{puoApprovare ? t("Lascia in attesa") : t("Crea richiesta")}</Button>
          {puoApprovare && <Button disabled={create.isPending} onClick={() => salva(true)}>{create.isPending ? t("Salvataggio...") : t("Crea e approva")}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
