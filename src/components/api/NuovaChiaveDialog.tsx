import { useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BloccoCopia } from "@/components/integrations/ConnettoreAiPopup";
import { IstruzioniChiave } from "@/components/api/IstruzioniChiave";
import { ErroreChiave, useCreateApiKey } from "@/hooks/useApiKeys";
import { scopePerLivello } from "@/lib/aiConnector";
import { FINESTRA_CON_CHIAVE } from "@/lib/apiKeyStato";
import type { ExpiryOption } from "@/lib/apiKeyUtils";
import { ALL_SCOPE_IDS, API_SCOPE_GROUPS, PERMESSI_SENSIBILI } from "@/types/apiKeys";
import { userErrorMessage } from "@/lib/userErrorMessage";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const SCADENZE: { value: ExpiryOption; label: string }[] = [
  { value: "30d", label: "30 giorni" },
  { value: "90d", label: "90 giorni" },
  { value: "1y", label: "1 anno" },
  { value: "never", label: "Non scade mai" },
];

type Livello = "lettura" | "modifica" | "scelta";
const LIVELLI: { id: Livello; titolo: string; testo: string }[] = [
  { id: "lettura", titolo: "Solo lettura", testo: "Legge tutto e non cambia niente." },
  { id: "modifica", titolo: "Lettura e modifica", testo: "In più crea e aggiorna. Non invia messaggi e non emette fatture." },
  { id: "scelta", titolo: "Scegli tu", testo: "Decidi i permessi uno per uno." },
];

/** La chiave appena nata: si vede solo qui, quindi la finestra non si chiude con un clic fuori o con Esc. */
export function ChiavePronta({ chiave, avviso, onFine }: { chiave: string; avviso?: string; onFine: () => void }) {
  const t = useT();
  return (
    <div className="min-w-0 space-y-4">
      <Alert variant="destructive">
        <AlertTriangle className="h-4 w-4" />
        <AlertDescription>
          {t("Copia questa chiave adesso. Per sicurezza non la conserviamo in chiaro: dopo aver chiuso questa finestra non potrai più vederla.")}
          {avviso && <span className="mt-1 block font-medium">{avviso}</span>}
        </AlertDescription>
      </Alert>
      <BloccoCopia testo={chiave} etichetta={t("Chiave")} />
      <div className="space-y-2">
        <p className="text-sm font-medium">{t("Dove si incolla")}</p>
        <IstruzioniChiave chiave={chiave} />
      </div>
      <Button onClick={onFine} className="w-full">{t("Ho salvato la chiave — Chiudi")}</Button>
    </div>
  );
}

export function NuovaChiaveDialog({ open, onOpenChange, companyId }: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  companyId: string;
}) {
  const t = useT();
  const crea = useCreateApiKey(companyId);
  const [nome, setNome] = useState("");
  const [livello, setLivello] = useState<Livello>("lettura");
  const [permessi, setPermessi] = useState<string[]>(() => scopePerLivello("consulente"));
  const [scadenza, setScadenza] = useState<ExpiryOption>("1y");
  const [chiave, setChiave] = useState<string | null>(null);

  const chiudi = () => {
    setNome("");
    setLivello("lettura");
    setPermessi(scopePerLivello("consulente"));
    setScadenza("1y");
    setChiave(null);
    onOpenChange(false);
  };

  const scegliLivello = (l: Livello) => {
    setLivello(l);
    // «Scegli tu» parte dai permessi già scelti: così si toglie o si aggiunge una voce sola.
    if (l !== "scelta") setPermessi(scopePerLivello(l === "lettura" ? "consulente" : "operativo"));
  };

  const cambiaGruppo = (ids: string[], attivo: boolean) =>
    setPermessi((p) => [...p.filter((s) => !ids.includes(s)), ...(attivo ? ids : [])]);

  const tutti = ALL_SCOPE_IDS.every((s) => permessi.includes(s));
  const sensibili = permessi.some((s) => PERMESSI_SENSIBILI.has(s));

  const invia = async () => {
    const n = nome.trim();
    if (!n || permessi.length === 0) {
      toast.error(t("Scrivi il nome della chiave e scegli almeno una cosa che può fare."));
      return;
    }
    if (n.length < 3 || n.length > 80) {
      toast.error(t("Il nome della chiave deve contenere tra 3 e 80 caratteri."));
      return;
    }
    try {
      setChiave(await crea.mutateAsync({ name: n, scopes: permessi, expiryOption: scadenza }));
    } catch (e) {
      toast.error(e instanceof ErroreChiave ? t(e.message) : userErrorMessage(e, t("Non sono riuscito a creare la chiave. Riprova.")));
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => (v ? onOpenChange(true) : chiudi())}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg" {...(chiave ? FINESTRA_CON_CHIAVE : {})}>
        <DialogHeader>
          <DialogTitle>{chiave ? t("Chiave creata") : t("Nuova chiave di accesso")}</DialogTitle>
          <DialogDescription>
            {chiave ? t("Copiala ora: dopo non si vede più.") : t("Scegli il nome, cosa può fare e fino a quando vale.")}
          </DialogDescription>
        </DialogHeader>

        {chiave ? <ChiavePronta chiave={chiave} onFine={chiudi} /> : (
          <div className="min-w-0 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="chiave-nome">{t("Nome della chiave *")}</Label>
              <Input id="chiave-nome" maxLength={80} placeholder={t("Es. Claude Code di Marco")} value={nome} onChange={(e) => setNome(e.target.value)} />
            </div>

            <div className="space-y-2">
              <Label htmlFor="chiave-scadenza">{t("Scadenza")}</Label>
              <Select value={scadenza} onValueChange={(v) => setScadenza(v as ExpiryOption)}>
                <SelectTrigger id="chiave-scadenza"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {SCADENZE.map((o) => <SelectItem key={o.value} value={o.value}>{t(o.label)}</SelectItem>)}
                </SelectContent>
              </Select>
              {scadenza === "never" && (
                <p className="text-xs text-amber-700 dark:text-amber-400">{t("Se qualcuno la trova, funziona finché non la revochi tu.")}</p>
              )}
            </div>

            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm font-medium">{t("Cosa può fare la chiave *")}</legend>
              {LIVELLI.map((l) => (
                <label key={l.id} className={cn("flex cursor-pointer items-start gap-3 rounded-lg border p-3", livello === l.id && "border-primary bg-primary/5")}>
                  <input type="radio" name="livello-chiave" className="mt-1 accent-primary" checked={livello === l.id} onChange={() => scegliLivello(l.id)} />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{t(l.titolo)}</span>
                    <span className="block text-xs text-muted-foreground">{t(l.testo)}</span>
                  </span>
                </label>
              ))}
            </fieldset>

            {livello === "scelta" && (
              <div className="space-y-3">
                <div className="flex justify-end">
                  <Button variant="ghost" size="sm" onClick={() => setPermessi(tutti ? [] : [...ALL_SCOPE_IDS])}>
                    {tutti ? t("Deseleziona tutti") : t("Seleziona tutti")}
                  </Button>
                </div>
                {API_SCOPE_GROUPS.map((g) => {
                  const ids = g.scopes.map((s) => s.id);
                  const scelti = ids.filter((id) => permessi.includes(id)).length;
                  return (
                    <div key={g.id} className="space-y-2">
                      <div className="flex items-center gap-2">
                        <Checkbox
                          checked={scelti === ids.length ? true : scelti > 0 ? "indeterminate" : false}
                          onCheckedChange={(v) => cambiaGruppo(ids, v === true)}
                          aria-label={t("{label}: tutto", { label: t(g.label) })}
                        />
                        <span className="flex-1 text-sm font-medium">{t(g.label)}</span>
                        {scelti > 0 && <Badge variant="secondary" className="text-xs">{scelti}/{ids.length}</Badge>}
                      </div>
                      <div className="ml-6 space-y-1.5">
                        {g.scopes.map((s) => (
                          <label key={s.id} className="flex cursor-pointer items-start gap-2">
                            <Checkbox
                              checked={permessi.includes(s.id)}
                              onCheckedChange={(v) => cambiaGruppo([s.id], v === true)}
                              className="mt-0.5"
                              aria-label={`${t(g.label)}: ${t(s.label)}`}
                            />
                            <span>
                              <span className="text-sm">{t(s.label)}</span>
                              <span className="block text-xs text-muted-foreground">{t(s.description)}</span>
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {sensibili && (
              <Alert className="border-amber-400">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                <AlertDescription className="text-xs">
                  {t("Questa chiave potrà inviare messaggi veri ai clienti o emettere documenti. Dalla solo a chi ne ha bisogno.")}
                </AlertDescription>
              </Alert>
            )}

            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={chiudi}>{t("Annulla")}</Button>
              <Button onClick={invia} disabled={crea.isPending}>
                {crea.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t("Crea chiave")}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
