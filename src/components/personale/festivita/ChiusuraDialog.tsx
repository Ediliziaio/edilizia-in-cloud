import { useId, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSalvaChiusura } from "@/hooks/useHrFestivita";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cambiaChiusura, CHIUSURA_MASSIMA, nomeChiusura, quantiGiorni, type VoceCalendario } from "@/lib/personale/calendarioAziendale";
import type { HrFestivita } from "@/types/hr";
import { PiedeFesta } from "./PiedeFesta";

export function ChiusuraDialog({ voce, tutte, onClose }: { voce?: VoceCalendario; tutte: readonly HrFestivita[]; onClose: () => void }) {
  const t = useT();
  const id = useId();
  const salva = useSalvaChiusura();
  const [dal, setDal] = useState(voce?.dal ?? "");
  const [al, setAl] = useState(voce?.al ?? "");
  // Finché non lo si scrive, il nome segue il periodo: agosto → «Chiusura estiva».
  const [scritto, setScritto] = useState<string | null>(voce?.descrizione ?? null);
  const nome = scritto ?? (dal ? nomeChiusura(dal) : "");
  const giorni = dal && al ? quantiGiorni(dal, al) : 0;
  const errore = !dal || !al ? null : giorni < 1 ? t("La fine viene prima dell’inizio.") : giorni > CHIUSURA_MASSIMA ? t("Al massimo {n} giorni: controlla le date.", { n: CHIUSURA_MASSIMA }) : null;
  const cambio = giorni > 0 && !errore && nome.trim() ? cambiaChiusura({ prima: voce?.righe ?? [], tutte, dal, al, descrizione: nome.trim() }) : null;
  const pronto = !!cambio && cambio.aggiungi.length + cambio.rinomina.length + cambio.togli.length > 0;

  return <Dialog open onOpenChange={(aperto) => { if (!aperto && !salva.isPending) onClose(); }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (cambio && pronto) salva.mutate({ ...cambio, descrizione: nome.trim() }, { onSuccess: onClose }); }}>
        <DialogHeader>
          <DialogTitle>{voce ? t("Modifica chiusura") : t("Chiusura aziendale")}</DialogTitle>
          <DialogDescription>{t("In questi giorni nessuno è atteso al lavoro. Non scala le ferie: se devono scalarle, registrale in Richieste.")}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0 space-y-1"><Label htmlFor={`${id}-dal`}>{t("Dal")}</Label><Input id={`${id}-dal`} type="date" value={dal} onChange={(e) => setDal(e.target.value)} /></div>
          <div className="min-w-0 space-y-1"><Label htmlFor={`${id}-al`}>{t("Al")}</Label><Input id={`${id}-al`} type="date" min={dal || undefined} value={al} onChange={(e) => setAl(e.target.value)} /></div>
          <p className={`col-span-2 min-h-4 text-xs ${errore ? "text-destructive" : "text-muted-foreground"}`} role={errore ? "alert" : undefined}>
            {errore ?? (giorni === 1 ? t("1 giorno") : giorni ? t("{n} giorni, sabati, domeniche e feste compresi", { n: giorni }) : "")}</p>
        </div>
        <div className="space-y-1"><Label htmlFor={`${id}-nome`}>{t("Nome")}</Label><Input id={`${id}-nome`} value={nome} maxLength={120} onChange={(e) => setScritto(e.target.value)} /></div>
        <PiedeFesta righe={voce?.righe.map((r) => r.id) ?? []} onClose={onClose} salva={{ pronto, inCorso: salva.isPending }} />
      </form>
    </DialogContent>
  </Dialog>;
}
