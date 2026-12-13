import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  profili,
  pannelli,
  type Pannello,
  type Config,
} from "@/lib/programmazione/modalita";
import { useModalita } from "@/hooks/useModalitaProgrammazione";
export default function Modalita() {
  const { read, save, company } = useModalita();
  if (read.isLoading) return <p>Carico le preferenze…</p>;
  if (!read.data || read.error)
    return (
      <Button onClick={() => void read.refetch()}>
        Preferenze non disponibili · Riprova
      </Button>
    );
  if (!read.data.disponibile)
    return (
      <p>
        La personalizzazione non è abilitata per questa azienda. Rimane
        disponibile la lavagna standard.
      </p>
    );
  return (
    <Scelte
      key={company + ":" + read.data.versione}
      initial={read.data}
      pending={save.isPending}
      submit={save.mutate}
    />
  );
}
function Scelte({
  initial,
  pending,
  submit,
}: {
  initial: Config;
  pending: boolean;
  submit: (v: Config) => void;
}) {
  const [cfg, set] = useState(initial);
  return (
    <fieldset
      disabled={!cfg.admin || pending}
      className="max-w-3xl space-y-5 rounded-xl border bg-background p-5 text-sm"
    >
      <h2 className="text-lg font-semibold">Programmazione operativa</h2>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={cfg.attiva}
          onChange={(e) => set({ ...cfg, attiva: e.target.checked })}
        />
        Personalizza per questa azienda
      </label>
      {!cfg.attiva && (
        <p>
          Resta attiva la lavagna con i suggerimenti automatici. Le note già
          salvate vengono conservate.
        </p>
      )}
      <fieldset
        disabled={!cfg.attiva}
        className="grid gap-3 disabled:opacity-60"
      >
        <div
          className="grid grid-cols-2 gap-2 sm:grid-cols-4"
          role="group"
          aria-label="Configurazioni rapide"
        >
          {profili.map(({ nome, descrizione, origine, vista }) => {
            const attivo = cfg.origine === origine && cfg.vista === vista;
            return (
              <button
                type="button"
                key={nome}
                aria-pressed={attivo}
                onClick={() => set({ ...cfg, origine, vista })}
                className="rounded-lg border p-3 text-left hover:bg-muted aria-pressed:border-primary aria-pressed:bg-primary/5"
              >
                <strong className="block">{nome}</strong>
                <span className="text-xs text-muted-foreground">
                  {descrizione}
                </span>
              </button>
            );
          })}
        </div>
        <p className="text-sm text-muted-foreground">
          Lavori da solo o con pochi operai? Prova Blocco note. Per più squadre
          scegli Ibrida o Tradizionale. Con Manuale parti da una giornata vuota.
          Puoi cambiare in seguito senza perdere le giornate salvate.
        </p>
        <label className="grid gap-1">
          Come vuoi programmare?
          <select
            className="rounded-md border bg-background p-3"
            value={cfg.vista}
            onChange={(e) =>
              set({ ...cfg, vista: e.target.value as Config["vista"] })
            }
          >
            <option value="lavagna">Trascinamento su schede</option>
            <option value="note">Scrittura libera</option>
            <option value="ibrida">Scrittura e schede</option>
            <option value="mappa">Mappa</option>
            <option value="periodo">Periodo</option>
          </select>
        </label>
        <label className="grid gap-1">
          Da dove parte una nuova giornata?
          <select
            className="rounded-md border bg-background p-3"
            value={cfg.origine}
            onChange={(e) =>
              set({ ...cfg, origine: e.target.value as Config["origine"] })
            }
          >
            <option value="automatica">
              Automatica · calendario e squadre
            </option>
            <option value="manuale">Manuale · giornata vuota</option>
            <option value="ibrida">Ibrida · suggerimenti separati</option>
          </select>
        </label>
        <fieldset className="grid gap-2 sm:grid-cols-2">
          <legend className="mb-2 font-medium">Pannelli visibili</legend>
          {(Object.keys(pannelli) as Pannello[]).map((k) => (
            <label key={k} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={!cfg.nascosti?.includes(k)}
                onChange={(e) =>
                  set({
                    ...cfg,
                    nascosti: e.target.checked
                      ? cfg.nascosti?.filter((x) => x !== k)
                      : [...(cfg.nascosti ?? []), k],
                  })
                }
              />
              {pannelli[k]}
            </label>
          ))}
        </fieldset>
        <p>
          Le assegnazioni salvate restano visibili. Ciascuno può cambiare vista
          senza modificare queste preferenze.
        </p>
      </fieldset>
      {cfg.admin && (
        <label className="grid gap-1">
          Dizionario aziendale · una corrispondenza per riga
          <textarea
            className="rounded border p-3"
            maxLength={4000}
            value={cfg.alias ?? ""}
            onChange={(e) => set({ ...cfg, alias: e.target.value })}
            placeholder="Alex = Alessandro Rossi"
          />
          <small>
            Visibile a chi consulta la programmazione. Usa solo nomi
            condivisibili con tutti.
          </small>
        </label>
      )}
      {cfg.admin ? (
        <Button onClick={() => submit(cfg)}>Salva per l’azienda</Button>
      ) : (
        <p>Solo un amministratore può cambiare le preferenze.</p>
      )}
    </fieldset>
  );
}
