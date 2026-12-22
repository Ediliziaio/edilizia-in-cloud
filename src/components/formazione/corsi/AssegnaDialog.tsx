import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { usePersoneCorsi, type PersonaCorsi } from "@/hooks/usePersoneCorsi";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { PER_CHI, eDelGruppo, pubblicato, type Corso } from "@/lib/formazione/corsi";
import { assignPortalCourseToUsers, type PortalAudience } from "@/lib/portalLearningApi";

/** A chi dare il corso. Solo chi lavora in azienda e può entrare: prima nell'elenco c'erano anche i clienti. */
export function AssegnaDialog({ companyId, userId, corso, gia, onFatto, onClose }: {
  companyId: string; userId: string | null; corso: Corso; gia: string[]; onFatto: () => Promise<unknown>; onClose: () => void;
}) {
  const t = useT();
  const { persone, senzaAccesso, isLoading, isError } = usePersoneCorsi(companyId);
  const [scelti, setScelti] = useState<ReadonlySet<string>>(new Set());
  const [cerca, setCerca] = useState("");
  const [entro, setEntro] = useState("");
  const [salvo, setSalvo] = useState(false);

  const libere = persone.filter((p) => !gia.includes(p.userId));
  const testo = cerca.trim().toLowerCase();
  const viste = libere.filter((p) => !testo || `${p.nome} ${p.mansione ?? ""}`.toLowerCase().includes(testo));
  const gruppi = (Object.keys(PER_CHI) as PortalAudience[])
    .map((g) => ({ g, chi: libere.filter((p) => eDelGruppo(p.gruppo, g)) }))
    .filter(({ chi }) => chi.length > 0);

  const metti = (chi: PersonaCorsi[], dentro: boolean) => setScelti((prima) => {
    const dopo = new Set(prima);
    for (const p of chi) if (dentro) dopo.add(p.userId); else dopo.delete(p.userId);
    return dopo;
  });

  const assegna = async () => {
    setSalvo(true);
    try {
      await assignPortalCourseToUsers(companyId, corso.id, [...scelti], userId, entro || null);
      await onFatto();
      toast.success(scelti.size === 1 ? t("Corso assegnato a 1 persona") : t("Corso assegnato a {n} persone", { n: scelti.size }));
      onClose();
    } catch {
      toast.error(t("Corso non assegnato. Riprova."));
      setSalvo(false);
    }
  };

  return <Dialog open onOpenChange={(aperto) => { if (!aperto && !salvo) onClose(); }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{t("Assegna «{title}»", { title: corso.title })}</DialogTitle>
        <DialogDescription>{pubblicato(corso) ? t("Lo troveranno in cima alla loro formazione.") : t("Il corso è in bozza: chi lo riceve lo vedrà quando lo pubblichi.")}</DialogDescription>
      </DialogHeader>
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (scelti.size && !salvo) void assegna(); }}>
        {isLoading ? <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{t("Carico…")}</p>
          : isError ? <p role="alert" className="py-4 text-sm text-destructive">{t("Elenco delle persone non disponibile")}</p>
          : !libere.length ? <p className="py-4 text-sm text-muted-foreground">{persone.length ? t("Ce l'hanno già tutti.") : t("Nessuno in azienda ha ancora un accesso.")}</p>
          : <div className="grid gap-2">
            <div className="flex flex-wrap gap-1.5">{gruppi.map(({ g, chi }) => {
              const tutti = chi.every((p) => scelti.has(p.userId));
              return <Button key={g} type="button" size="sm" variant={tutti ? "default" : "outline"} aria-pressed={tutti} className="h-7 px-2.5 text-xs" onClick={() => metti(chi, !tutti)}>{t(PER_CHI[g])} · {chi.length}</Button>;
            })}</div>
            {libere.length > 8 && <Input value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder={t("Cerca una persona")} aria-label={t("Cerca una persona")} />}
            <ul className="max-h-64 divide-y overflow-y-auto rounded-lg border">{viste.map((p) => <li key={p.userId}>
              <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted/50">
                <Checkbox checked={scelti.has(p.userId)} onCheckedChange={(si) => metti([p], si === true)} aria-label={p.nome} />
                <span className="min-w-0 flex-1 truncate">{p.nome}</span>
                {p.mansione && <span className="truncate text-xs text-muted-foreground">{p.mansione}</span>}
              </label>
            </li>)}{!viste.length && <li className="px-3 py-3 text-sm text-muted-foreground">{t("Nessun nome trovato.")}</li>}</ul>
          </div>}
        {senzaAccesso.length > 0 && <p className="text-xs text-muted-foreground" title={senzaAccesso.map((p) => p.nome).join(", ")}>
          {senzaAccesso.length === 1 ? t("{nome} non è in elenco perché non ha ancora un accesso.", { nome: senzaAccesso[0].nome }) : t("{n} persone non sono in elenco perché non hanno ancora un accesso.", { n: senzaAccesso.length })}</p>}
        {libere.length > 0 && <div className="grid gap-1.5"><Label htmlFor="assegna-entro">{t("Da finire entro (facoltativo)")}</Label><Input id="assegna-entro" type="date" className="w-fit" value={entro} onChange={(e) => setEntro(e.target.value)} /></div>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={salvo} onClick={onClose}>{t("Annulla")}</Button>
          <Button type="submit" disabled={!scelti.size || salvo}>{salvo && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{scelti.size === 1 ? t("Assegna a 1 persona") : scelti.size ? t("Assegna a {n} persone", { n: scelti.size }) : t("Assegna")}</Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}
