import { useId, useState } from "react";
import { format, parseISO } from "date-fns";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useSalvaFesta, useTogliFeste } from "@/hooks/useHrFestivita";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import type { VoceCalendario } from "@/lib/personale/calendarioAziendale";
import { PiedeFesta } from "./PiedeFesta";

export interface FestaDaAggiungere { data: string; descrizione: string; /** Il patrono si ripete sempre; `citta` c'è solo se la data l'abbiamo proposta noi. */ patrono?: { citta: string | null } }

export function FestaDialog({ voce, nuova, voci, onClose }: { voce?: VoceCalendario; nuova?: FestaDaAggiungere; voci: readonly VoceCalendario[]; onClose: () => void }) {
  const t = useT();
  const id = useId();
  const salva = useSalvaFesta();
  const togli = useTogliFeste();
  const prima = { data: voce?.dal ?? nuova?.data ?? "", descrizione: voce?.descrizione ?? nuova?.descrizione ?? "", ricorrente: voce ? !!voce.righe[0].ricorrente : !!nuova?.patrono };
  const [data, setData] = useState(prima.data);
  const [descrizione, setDescrizione] = useState(prima.descrizione);
  const [ricorrente, setRicorrente] = useState(prima.ricorrente);
  const nazionale = voce?.tipo === "nazionale";
  const nome = descrizione.trim();
  const cambiata = !voce || data !== prima.data || nome !== prima.descrizione || ricorrente !== prima.ricorrente;
  const gia = data ? voci.find((v) => v.chiave !== voce?.chiave && v.dal <= data && v.al >= data) : undefined;
  const giorno = (d: string) => format(parseISO(d), "EEEE d MMMM yyyy", { locale: dateFnsCampo() });

  return <Dialog open onOpenChange={(aperto) => { if (!aperto && !salva.isPending) onClose(); }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (data && nome && cambiata) salva.mutate({ id: voce?.righe[0].id, data, descrizione: nome, ricorrente }, { onSuccess: onClose }); }}>
        <DialogHeader>
          <DialogTitle>{nazionale ? voce.descrizione : nuova?.patrono ? t("Santo patrono") : voce ? t("Modifica festa") : t("Altra festa")}</DialogTitle>
          <DialogDescription>{nazionale ? t("Festa nazionale: {giorno}. Se quel giorno in azienda si lavora, puoi toglierla.", { giorno: giorno(voce.dal) })
            : nuova?.patrono?.citta ? t("Data proposta per {citta}: controllala prima di salvare.", { citta: nuova.patrono.citta })
            : nuova?.patrono ? t("Il giorno del patrono del comune dove lavorate. Si ripete ogni anno.")
            : t("Quel giorno nessuno è atteso al lavoro.")}</DialogDescription>
        </DialogHeader>
        {!nazionale && <>
          <div className="space-y-1">
            <Label htmlFor={`${id}-data`}>{t("Giorno")}</Label>
            <Input id={`${id}-data`} type="date" value={data} onChange={(e) => setData(e.target.value)} />
            {gia && <p className="text-xs text-muted-foreground">{t("Quel giorno è già in calendario: {festa}.", { festa: gia.descrizione })}</p>}
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${id}-nome`}>{t("Nome")}</Label>
            <Input id={`${id}-nome`} value={descrizione} maxLength={120} onChange={(e) => setDescrizione(e.target.value)} />
          </div>
          {!nuova?.patrono && <div className="flex min-h-11 items-center justify-between gap-3">
            <Label htmlFor={`${id}-ogni`}>{t("Si ripete ogni anno")}</Label>
            <Switch id={`${id}-ogni`} checked={ricorrente} onCheckedChange={setRicorrente} />
          </div>}
        </>}
        <PiedeFesta togli={voce && { domanda: voce.righe[0].ricorrente ? t("La togli per tutti gli anni?") : t("La togli dal calendario?"), inCorso: togli.isPending, onTogli: () => togli.mutate(voce.righe.map((r) => r.id), { onSuccess: onClose }) }}
          onClose={onClose} salva={nazionale ? undefined : { pronto: !!data && !!nome && cambiata, inCorso: salva.isPending }} />
      </form>
    </DialogContent>
  </Dialog>;
}
