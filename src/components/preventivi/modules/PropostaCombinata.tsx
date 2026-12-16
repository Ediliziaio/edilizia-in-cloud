import { UniformSelect } from "@/components/ui/uniform-select";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from "@/components/ui/dialog";
import { type SalesArea } from "@/lib/moduli-vendita/areas";
import { fullModuleCover } from "@/lib/moduli-vendita/fullModuleCatalog";
import { specializzazione } from "@/lib/moduli-vendita/settori";
import {
  euro,
  livelli,
  piano,
  riepilogo,
  validaRiga,
  videoValido,
  type Proposta,
  type RigaOfferta,
} from "@/lib/moduli-vendita/propostaCombinata";

export function PropostaCombinata({
  companyId,
  azienda,
  aree,
  cliente = "",
  onImport,
}: {
  companyId: string;
  azienda: string;
  aree: readonly SalesArea[];
  cliente?: string;
  onImport?: (righe: RigaOfferta[], livello: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const key = "eic:proposta-combinata:1:" + companyId;
  const [draft, setDraft] = useState<Proposta>(() => ({
    azienda,
    cliente,
    video: "",
    rate: 1,
    righe: [],
  }));
  const [areaId, setArea] = useState("");
  const [busy, setBusy] = useState(false);
  const area = aree.find((a) => a.id === areaId) ?? aree[0];
  const update = (patch: Partial<Proposta>) =>
    setDraft((d) => ({ ...d, ...patch }));
  const patchRow = (i: number, patch: Partial<RigaOfferta>) =>
    update({
      righe: draft.righe.map((r, j) => (i === j ? { ...r, ...patch } : r)),
    });
  const valid = draft.righe.every(validaRiga) && videoValido(draft.video);
  const sums = livelli.map((_, i) => riepilogo(draft.righe, i));
  const ready =
    valid &&
    draft.cliente.trim() &&
    draft.azienda.trim() &&
    sums[0].voci.length > 0;
  function add(id: string) {
    const item = area.interventions.find((m) => m.id === id);
    if (!item) return;
    update({
      righe: [
        ...draft.righe,
        {
          modello: area.id + "/" + id,
          descrizione: item.title,
          quantita: 1,
          unita: specializzazione(id)?.unit ?? "corpo",
          prezzo: 0,
          costo: 0,
          iva: 22,
          livello: 0,
          optional: false,
          incluso: false,
          giorni: 1,
        },
      ],
    });
  }
  function restore() {
    try {
      const json = localStorage.getItem(key);
      if (!json) return toast.info("Nessuna bozza salvata in questo browser.");
      const p: Proposta = JSON.parse(json);
      if (
        ![p.azienda, p.cliente, p.video].every((v) => typeof v === "string") ||
        (p.consigliata != null && ![0,1,2].includes(p.consigliata)) ||
        !videoValido(p.video) ||
        !Number.isInteger(p.rate) ||
        p.rate < 1 ||
        p.rate > 36 ||
        !p.righe.every(
          (r) =>
            validaRiga(r) &&
            aree.some((a) =>
              a.interventions.some((m) => a.id + "/" + m.id === r.modello),
            ),
        )
      )
        throw Error();
      if (
        !draft.righe.length ||
        window.confirm("Sostituire le righe attuali con la bozza locale?")
      ) {
        setDraft(p);
        setArea(p.righe.at(-1)?.modello.split("/")[0] ?? "");
      }
    } catch {
      toast.error("Bozza non disponibile o modelli non accessibili.");
    }
  }
  async function download() {
    setBusy(true);
    try {
      const { propostaPdf } = await import("@/lib/moduli-vendita/propostaPdf");
      const pdf = await propostaPdf(draft);
      pdf.save("Proposta-combinata.pdf");
    } catch {
      toast.error(
        "Impossibile creare il documento. Controlla i dati della proposta.",
      );
    } finally {
      setBusy(false);
    }
  }
  if (!area) return null;
  const select = "h-10 rounded-md border bg-background px-2 text-sm min-w-0";
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline">
          Proposta combinata
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-5xl max-h-[92dvh] overflow-y-auto">
        <DialogTitle>Proposta combinata</DialogTitle>
        <DialogDescription>
          Aggiungi interventi anche da aree diverse. Ogni livello comprende le
          voci dei precedenti. Prezzi e IVA sono modificabili. Questa
          simulazione resta nel browser.
        </DialogDescription>
        <div className="grid gap-3 md:grid-cols-3 text-sm">
          <label>
            Impresa
            <Input
              maxLength={70}
              value={draft.azienda}
              onChange={(e) => update({ azienda: e.target.value })}
            />
          </label>
          <label>
            Cliente
            <Input
              maxLength={60}
              value={draft.cliente}
              onChange={(e) => update({ cliente: e.target.value })}
            />
          </label>
          <label>
            Video per il QR facoltativo
            <Input
              type="url"
              placeholder="https://"
              value={draft.video}
              onChange={(e) => update({ video: e.target.value })}
            />
          </label>
          <UniformSelect
            aria-label="Area da combinare"
            className={select}
            value={area.id}
            onChange={(e) => setArea(e.target.value)}
          >
            {aree.map((a) => (
              <option key={a.id} value={a.id}>
                {a.title}
              </option>
            ))}
          </UniformSelect>
          <UniformSelect
            aria-label="Aggiungi intervento"
            className={select + " md:col-span-2"}
            value=""
            onChange={(e) => add(e.target.value)}
          >
            <option value="">+ Aggiungi intervento</option>
            {area.interventions.map((m) => (
              <option key={m.id} value={m.id}>
                {m.title}
              </option>
            ))}
          </UniformSelect>
        </div>
        {draft.righe.map((r, i) => {
          const [a, m] = r.modello.split("/");
          const cover = fullModuleCover(a, m);
          return (
            <section
              key={i}
              className="space-y-2 border rounded-xl p-3 text-xs"
            >
              <div className="grid grid-cols-[1fr_auto] items-center gap-2 sm:grid-cols-[auto_1fr_auto]">
                {cover && (
                  <img
                    src={cover}
                    alt=""
                    className="h-14 w-24 sm:w-20 rounded object-cover"
                  />
                )}
                <Textarea
                  rows={2}
                  className="col-span-2 row-start-2 min-h-16 sm:col-span-1 sm:row-start-1 sm:col-start-2"
                  aria-label={"Descrizione " + (i + 1)}
                  maxLength={160}
                  value={r.descrizione}
                  onChange={(e) => patchRow(i, { descrizione: e.target.value })}
                />
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    update({ righe: draft.righe.filter((_, j) => j !== i) })
                  }
                >
                  Rimuovi
                </Button>
              </div>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                <label>
                  Unità
                  <Input
                    value={r.unita}
                    maxLength={8}
                    onChange={(e) => patchRow(i, { unita: e.target.value })}
                  />
                </label>
                {(
                  [
                    ["quantita", "Quantità"],
                    ["prezzo", "Prezzo netto €"],
                    ["costo", "Costo interno €"],
                    ["iva", "IVA %"],
                    ["giorni", "Giorni"],
                  ] as const
                ).map(([field, label]) => (
                  <label key={field}>
                    {label}
                    <Input
                      type="number"
                      step={field === "giorni" ? 1 : 0.01}
                      min={0}
                      value={Number.isFinite(r[field]) ? r[field] : ""}
                      onChange={(e) =>
                        patchRow(i, { [field]: e.target.valueAsNumber })
                      }
                    />
                  </label>
                ))}
              </div>
              <div className="flex flex-wrap gap-3 items-center">
                <UniformSelect
                  aria-label={"Categoria " + (i + 1)}
                  className={select}
                  value={r.categoria ?? "posa"}
                  onChange={(e) =>
                    patchRow(i, {
                      categoria: e.target.value as RigaOfferta["categoria"],
                    })
                  }
                >
                  <option value="posa">Intervento / posa</option>
                  <option value="prodotto">Prodotto</option>
                  <option value="nolo">Noleggio</option>
                  <option value="trasporto">Trasporto</option>
                  <option value="smaltimento">Smaltimento</option>
                </UniformSelect>
                <UniformSelect
                  aria-label={"Livello " + (i + 1)}
                  className={select}
                  value={r.livello}
                  onChange={(e) => patchRow(i, { livello: +e.target.value })}
                >
                  {livelli.map((l, j) => (
                    <option key={l} value={j}>
                      Da {l}
                    </option>
                  ))}
                </UniformSelect>
                <label>
                  <input
                    type="checkbox"
                    checked={r.optional}
                    onChange={(e) =>
                      patchRow(i, { optional: e.target.checked })
                    }
                  />{" "}
                  Optional
                </label>
                {r.optional && (
                  <label>
                    <input
                      type="checkbox"
                      checked={r.incluso}
                      onChange={(e) =>
                        patchRow(i, { incluso: e.target.checked })
                      }
                    />{" "}
                    Includi nel totale
                  </label>
                )}
                {validaRiga(r) && (
                  <span className="ml-auto">
                    Margine interno{" "}
                    {euro(
                      Math.round(r.quantita * r.prezzo * 100) -
                        Math.round(r.quantita * r.costo * 100),
                    )}
                  </span>
                )}
              </div>
            </section>
          );
        })}
        {valid &&
          draft.righe.some((r) => r.prezzo === 0 || r.costo > r.prezzo) && (
            <p
              role="status"
              className="rounded-lg border border-amber-400 p-3 text-sm"
            >
              Controlla le voci gratuite o con prezzo inferiore al costo prima
              di esportare.
            </p>
          )}
        {!valid ? (
          <p role="alert">
            Controlla descrizioni, quantità, prezzi, IVA, giorni e indirizzo
            HTTPS.
          </p>
        ) : (
          <> <label className="flex flex-wrap items-center gap-2 text-sm">Soluzione consigliata al cliente
            <UniformSelect className="rounded-md border bg-background px-2 py-1" value={draft.consigliata ?? ""}
              onChange={e=>update({consigliata:e.target.value===""?undefined:Number(e.target.value)})}>
              <option value="">Nessuna preferenza</option>
              {livelli.map((l,i)=><option key={l} value={i}>{l}</option>)}
            </UniformSelect>
          </label>
          <div className="grid gap-2 sm:grid-cols-3">
            {sums.map((s, i) => (
              <div
                key={i}
                className={draft.consigliata===i?"rounded-xl border border-teal-700 bg-teal-50 p-3 text-xs text-teal-950":"rounded-xl border bg-muted/40 p-3 text-xs"}
              >
                <strong>{livelli[i]}{draft.consigliata===i && " · Consigliata"}</strong>
                {i>0 && <p className="mt-1">+ {euro(s.totale-sums[i-1].totale)} rispetto a {livelli[i-1]}</p>}
                <p className="text-xl my-1 font-bold">{euro(s.totale)}</p>
                <p>
                  IVA inclusa · {s.giorni}{" "}
                  {s.giorni === 1 ? "giorno" : "giorni"} · {s.voci.length}{" "}
                  {s.voci.length === 1 ? "voce" : "voci"}
                </p>
                <p>{piano(s.totale, draft.rate)}</p>
                {onImport && (
                  <Button
                    type="button"
                    size="sm"
                    className="my-2"
                    disabled={!s.voci.length}
                    onClick={() => {
                      if (
                        !window.confirm(
                          "Aggiungere al preventivo di " +
                            (cliente || "questo cliente") +
                            " le " +
                            s.voci.length +
                            " voci di " +
                            livelli[i] +
                            "? Le righe esistenti saranno conservate. Verifica categorie e IVA prima di salvare.",
                        )
                      )
                        return;
                      onImport(draft.righe, i);
                      setOpen(false);
                    }}
                  >
                    Aggiungi {livelli[i]}
                  </Button>
                )}
                <p className="mt-2">Margine interno {euro(s.margine)}</p>
              </div>
            ))}
          </div></>
        )}
        <div className="flex flex-wrap gap-2 items-center">
          <label className="text-xs">
            Rate senza interessi{" "}
            <UniformSelect
              className={select}
              value={draft.rate}
              onChange={(e) => update({ rate: +e.target.value })}
            >
              {Array.from({ length: 36 }, (_, j) => (
                <option key={j}>{j + 1}</option>
              ))}
            </UniformSelect>
          </label>
          <Button variant="outline" onClick={restore}>
            Riapri bozza
          </Button>
          <Button
            variant="outline"
            disabled={!valid}
            onClick={() => {
              try {
                localStorage.setItem(key, JSON.stringify(draft));
                toast.success("Bozza locale aggiornata.");
              } catch {
                toast.error("Salvataggio locale non disponibile.");
              }
            }}
          >
            Salva bozza locale
          </Button>
          <Button
            disabled={!ready || busy}
            variant="outline"
            onClick={async () => {
              try {
                const { propostaInterattiva } =
                  await import("@/lib/moduli-vendita/propostaInterattiva");
                const url = URL.createObjectURL(
                  new Blob([propostaInterattiva(draft)], {
                    type: "text/html;charset=utf-8",
                  }),
                );
                const a = document.createElement("a");
                a.href = url;
                a.download = "Proposta-interattiva.html";
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 30000);
              } catch {
                toast.error("Impossibile creare la proposta interattiva.");
              }
            }}
          >
            Versione interattiva
          </Button>
          <Button disabled={!ready || busy} onClick={download}>
            Scarica confronto PDF
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Per il PDF servono impresa, cliente e una voce Essential inclusa.
          Verifica le aliquote prima di esportare. Costi e margini interni
          restano fuori dal documento.
        </p>
      </DialogContent>
    </Dialog>
  );
}
