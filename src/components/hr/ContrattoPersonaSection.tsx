import { SaldiCassaSection } from "./SaldiCassaSection";
import { useRef, useState } from "react";
import {
  useContrattiPersonale,
  type ConfigurazioneContratto,
} from "@/hooks/useContrattiPersonale";
import {
  validaContratto,
  oreInMinuti,
  CAUSALI_EDILI,
} from "@/lib/personale/contrattoApplicabile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { HrQueryError } from "./HrQueryError";
import { toast } from "sonner";
import { usePermissions } from "@/hooks/usePermissions";
const giorni = [
  "Domenica",
  "Lunedì",
  "Martedì",
  "Mercoledì",
  "Giovedì",
  "Venerdì",
  "Sabato",
];
type BozzaContratto = Omit<ConfigurazioneContratto["dati"], "qualifica"> & {
  qualifica: "operaio" | "impiegato" | "";
};
const vuoto: BozzaContratto = {
  ccnl: "",
  versioneCcnl: "",
  qualifica: "",
  livello: "",
  integrativoTerritoriale: null,
  minutiSettimana: [0, 0, 0, 0, 0, 0, 0],
  eccezioni: {},
};
export function ContrattoPersonaSection({
  companyId,
  profiloId,
}: {
  companyId: string;
  profiloId: string;
}) {
  const [scope, setScope] = useState("persona");
  return (
    <div className="space-y-4">
      <div className="max-w-sm">
        <Label htmlFor="contratto-scope">Applica le impostazioni a</Label>
        <Select value={scope} onValueChange={setScope}>
          <SelectTrigger id="contratto-scope">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="persona">Contratto della persona</SelectItem>
            <SelectItem value="azienda">
              Modello predefinito dell’azienda
            </SelectItem>
          </SelectContent>
        </Select>
      </div>
      <Configurazione
        key={scope + companyId + profiloId}
        companyId={companyId}
        profile={scope === "persona" ? profiloId : null}
      />
      <SaldiCassaSection companyId={companyId} profiloId={profiloId} />
    </div>
  );
}
function Configurazione({
  companyId,
  profile,
}: {
  companyId: string;
  profile: string | null;
}) {
  const permissions = usePermissions();
  const canEdit =
    permissions.canEditPersone &&
    !permissions.solaLettura &&
    !permissions.isLoading;
  const q = useContrattiPersonale(companyId, profile),
    [editing, setEditing] = useState(false),
    [dati, setDati] = useState(vuoto),
    [dal, setDal] = useState(""),
    [base, setBase] = useState(0);
  const request = useRef<string | null>(null);
  if (q.isLoading) return <p role="status">Caricamento contratti…</p>;
  if (q.isError)
    return (
      <HrQueryError
        label="Configurazioni contrattuali non disponibili"
        onRetry={q.refetch}
      />
    );
  const rows = q.data ?? [],
    own = rows.filter((r) => r.profilo_id === profile),
    latest = own[0],
    inherited = rows.find((r) => r.profilo_id === null);
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Rome",
  }).format(new Date());
  const effective = rows
    .filter((r) => r.valido_dal <= today)
    .sort(
      (a, b) =>
        Number(b.profilo_id === profile) - Number(a.profilo_id === profile) ||
        b.valido_dal.localeCompare(a.valido_dal) || b.revisione - a.revisione,
    )[0];
  const planned = own.filter((r) => r.valido_dal > today);
  const apri = () => {
    setDati(structuredClone(latest?.dati ?? inherited?.dati ?? vuoto));
    setBase(latest?.revisione ?? 0);
    setDal("");
    request.current = null;
    setEditing(true);
  };
  const changed = (patch: Partial<typeof dati>) => {
    setDati((d) => ({ ...d, ...patch }));
    request.current = null;
  };
  const salva = async () => {
    if (!canEdit || q.salva.isPending) return;
    try {
      const { qualifica } = dati;
      if (!qualifica) throw new Error("Scegli la qualifica applicata");
      const confermati = { ...dati, qualifica };
      validaContratto({
        ...confermati,
        id: "nuovo",
        companyId,
        profiloId: profile,
        dal,
        al: null,
        revisione: base + 1,
      });
      request.current ??= crypto.randomUUID();
      await q.salva.mutateAsync({
        dal,
        dati: confermati,
        attesa: base,
        richiesta: request.current,
      });
      setEditing(false);
      toast.success("Versione contrattuale salvata");
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : "Configurazione non salvata",
      );
    }
  };
  return (
    <section className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Qualifica, CCNL e calendario valgono dalla decorrenza indicata, conservando lo storico.
        Ferie e permessi retribuiti hanno saldi separati; i permessi non retribuiti non consumano quei saldi.
      </p>
      {!editing ? (
        <>
          <div className="rounded-xl border p-4">
            {effective ? (
              <>
                <p className="font-semibold">
                  {effective.dati.ccnl} · {effective.dati.versioneCcnl}
                </p>
                <p className="text-sm text-muted-foreground">
                  {effective.profilo_id === null ? "Modello aziendale applicato" : "Contratto individuale"} · dal{" "}
                  {effective.valido_dal.split("-").reverse().join("/")} ·
                  versione {effective.revisione} · {effective.dati.qualifica}
                </p>
              </>
            ) : (
              <p>
                {inherited
                  ? "È disponibile un modello aziendale. Registra la decorrenza per assegnarlo alla persona."
                  : "Nessuna versione individuale valida oggi."}
              </p>
            )}
            {planned.length > 0 && (
              <p className="mt-2 text-sm text-muted-foreground">
                {planned.length} versioni con decorrenza futura · vedi lo
                storico
              </p>
            )}
          </div>
          <Button type="button" disabled={!canEdit} onClick={apri}>
            {latest ? "Registra nuova versione" : "Configura contratto"}
          </Button>
        </>
      ) : (
        <fieldset
          disabled={q.salva.isPending || !canEdit}
          aria-busy={q.salva.isPending}
          className="space-y-4 rounded-xl border p-4"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="contratto-ccnl">CCNL applicato</Label>
              <Input
                id="contratto-ccnl"
                value={dati.ccnl}
                onChange={(e) => changed({ ccnl: e.target.value })}
                maxLength={200}
              />
            </div>
            <div>
              <Label htmlFor="contratto-versione">
                Versione / riferimento contrattuale
              </Label>
              <Input
                id="contratto-versione"
                value={dati.versioneCcnl}
                onChange={(e) => changed({ versioneCcnl: e.target.value })}
                maxLength={200}
              />
            </div>
            <div>
              <Label htmlFor="contratto-qualifica">Qualifica</Label>
              <Select
                value={dati.qualifica}
                onValueChange={(v) =>
                  changed({ qualifica: v as "operaio" | "impiegato" })
                }
              >
                <SelectTrigger id="contratto-qualifica">
                  <SelectValue placeholder="Scegli qualifica" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="operaio">Operaio</SelectItem>
                  <SelectItem value="impiegato">Impiegato</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="contratto-livello">Livello</Label>
              <Input
                id="contratto-livello"
                value={dati.livello}
                onChange={(e) => changed({ livello: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="contratto-decorrenza">Decorrenza</Label>
              <Input
                id="contratto-decorrenza"
                type="date"
                value={dal}
                onInput={(e) => {
                  setDal(e.currentTarget.value);
                  request.current = null;
                }}
                onChange={(e) => {
                  setDal(e.target.value);
                  request.current = null;
                }}
              />
            </div>
            <div>
              <Label htmlFor="contratto-integrativo">
                Integrativo territoriale, se applicabile
              </Label>
              <Input
                id="contratto-integrativo"
                value={dati.integrativoTerritoriale ?? ""}
                onChange={(e) =>
                  changed({ integrativoTerritoriale: e.target.value || null })
                }
              />
            </div>
          </div>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">
              Calendario individuale · ore nette per giorno
            </legend>
            <p className="mb-3 text-xs text-muted-foreground">
              Totale settimanale: {new Intl.NumberFormat("it-IT", { maximumFractionDigits: 2 }).format(dati.minutiSettimana.reduce((totale, minuti) => totale + minuti, 0) / 60)} ore.
              Escludi la pausa pranzo dalle ore di ciascun giorno.
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {giorni.map((g, i) => (
                <div key={g}>
                  <Label htmlFor={"contratto-giorno-" + i}>{g}</Label>
                  <Input
                    id={"contratto-giorno-" + i}
                    type="number"
                    min="0"
                    max="24"
                    step="any"
                    value={dati.minutiSettimana[i] / 60}
                    onChange={(e) => {
                      try {
                        const next = [...dati.minutiSettimana];
                        const value = oreInMinuti(Number(e.target.value));
                        if (
                          !Number.isSafeInteger(value) ||
                          value < 0 ||
                          value > 1440
                        )
                          throw new Error();
                        next[i] = value;
                        changed({ minutiSettimana: next });
                      } catch {
                        toast.error("Indica ore valide, fino a 24 al giorno");
                      }
                    }}
                  />
                </div>
              ))}
            </div>
          </fieldset>
          <div className="flex gap-2">
            <Button
              type="button"
              disabled={q.salva.isPending}
              onClick={() => void salva()}
            >
              Salva nuova versione
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={q.salva.isPending}
              onClick={() => setEditing(false)}
            >
              Annulla
            </Button>
          </div>
        </fieldset>
      )}
      <details className="rounded-xl bg-muted/30 p-3">
        <summary className="cursor-pointer text-xs font-medium">
          Causali edili e permessi virtuali
        </summary>
        <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
          {Object.values(CAUSALI_EDILI).map((c) => (
            <li key={c.label}>{c.label} · ore</li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-muted-foreground">
          I permessi virtuali richiedono una definizione aziendale e del
          consulente: nessun effetto economico o esportazione ufficiale
          automatici.
        </p>
      </details>
      {rows.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-medium">
            Storico configurazioni ({rows.length})
          </summary>
          <ul className="mt-2 space-y-2 text-xs text-muted-foreground">
            {rows.map((r) => (
              <li key={r.id}>
                {r.profilo_id ? "Persona" : "Modello aziendale"} ·{" "}
                {r.valido_dal} · {r.dati.ccnl} · revisione {r.revisione}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
