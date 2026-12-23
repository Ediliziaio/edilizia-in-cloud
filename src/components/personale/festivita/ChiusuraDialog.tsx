import { useId, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useSalvaChiusura, useTogliFeste } from "@/hooks/useHrFestivita";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cambiaChiusura, CHIUSURA_MASSIMA, nomeChiusura, quantiGiorni, type VoceCalendario } from "@/lib/personale/calendarioAziendale";
import type { HrFestivita } from "@/types/hr";
import { PiedeFesta } from "./PiedeFesta";
import { ScalaFerie } from "./ScalaFerie";

export function ChiusuraDialog({ voce, tutte, onClose }: { voce?: VoceCalendario; tutte: readonly HrFestivita[]; onClose: () => void }) {
  const t = useT();
  const id = useId();
  const salva = useSalvaChiusura();
  const togli = useTogliFeste();
  const [dal, setDal] = useState(voce?.dal ?? "");
  const [al, setAl] = useState(voce?.al ?? "");
  // Finché non lo si scrive, il nome segue il periodo: agosto → «Chiusura estiva».
  const [scritto, setScritto] = useState<string | null>(voce?.descrizione ?? null);
  const [scala, setScala] = useState(false);
  const [inCorso, setInCorso] = useState(false);
  const nome = (scritto ?? (dal ? nomeChiusura(dal) : "")), pulito = nome.trim();
  const giorni = dal && al ? quantiGiorni(dal, al) : 0;
  const errore = !dal || !al ? null : giorni < 1 ? t("La fine viene prima dell’inizio.") : giorni > CHIUSURA_MASSIMA ? t("Al massimo {n} giorni: controlla le date.", { n: CHIUSURA_MASSIMA }) : null;
  const valido = giorni > 0 && !errore;
  const cambio = valido && pulito ? cambiaChiusura({ prima: voce?.righe ?? [], tutte, dal, al, descrizione: pulito }) : null;
  const pronto = !scala && !!cambio && cambio.aggiungi.length + cambio.rinomina.length + cambio.togli.length > 0;
  const fermo = salva.isPending || inCorso;

  return <Dialog open onOpenChange={(aperto) => { if (!aperto && !fermo) onClose(); }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{voce ? t("Modifica chiusura") : t("Chiusura aziendale")}</DialogTitle>
        <DialogDescription>{voce ? t("In questi giorni nessuno è atteso al lavoro. Le ferie non vengono scalate.") : scala ? t("Chi è scelto risulta in ferie in questi giorni.") : t("In questi giorni nessuno è atteso al lavoro.")}</DialogDescription>
      </DialogHeader>
      {/* I campi stanno fuori dal modulo di «Scala le ferie»: due moduli non si possono mettere uno dentro l'altro. */}
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (cambio && pronto) salva.mutate({ ...cambio, descrizione: pulito }, { onSuccess: onClose }); }}>
        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0 space-y-1"><Label htmlFor={`${id}-dal`}>{t("Dal")}</Label><Input id={`${id}-dal`} type="date" disabled={fermo} value={dal} onChange={(e) => setDal(e.target.value)} /></div>
          <div className="min-w-0 space-y-1"><Label htmlFor={`${id}-al`}>{t("Al")}</Label><Input id={`${id}-al`} type="date" disabled={fermo} min={dal || undefined} value={al} onChange={(e) => setAl(e.target.value)} /></div>
          {(errore || !scala) && <p className={`col-span-2 min-h-4 text-xs ${errore ? "text-destructive" : "text-muted-foreground"}`} role={errore ? "alert" : undefined}>
            {errore ?? (giorni === 1 ? t("1 giorno") : giorni ? t("{n} giorni, sabati, domeniche e feste compresi", { n: giorni }) : "")}</p>}
        </div>
        <div className="space-y-1"><Label htmlFor={`${id}-nome`}>{t("Nome")}</Label><Input id={`${id}-nome`} disabled={fermo} value={nome} maxLength={120} onChange={(e) => setScritto(e.target.value)} /></div>
        {!voce && <div className="flex min-h-11 items-center justify-between gap-3">
          <Label htmlFor={`${id}-scala`}>{t("Scala le ferie di tutti")}
            <span className="mt-0.5 block text-xs font-normal text-muted-foreground">{scala ? t("Contano solo i giorni di lavoro di ognuno. Sono approvate subito e chi usa l’app riceve un avviso.") : t("Adesso le ferie non vengono toccate.")}</span></Label>
          <Switch id={`${id}-scala`} disabled={fermo} checked={scala} onCheckedChange={setScala} />
        </div>}
        {!(scala && valido) && <PiedeFesta togli={voce && { domanda: t("La togli dal calendario?"), inCorso: togli.isPending, onTogli: () => togli.mutate(voce.righe.map((r) => r.id), { onSuccess: onClose }) }}
          onClose={onClose} salva={{ pronto, inCorso: salva.isPending }} />}
      </form>
      {scala && valido && <ScalaFerie key={`${dal}|${al}`} dal={dal} al={al} nome={pulito} onInCorso={setInCorso} onClose={onClose} />}
    </DialogContent>
  </Dialog>;
}
