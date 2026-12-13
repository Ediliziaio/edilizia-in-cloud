// Tutto quello che aspetta il titolare (08/12/2026).
// Dal 19/10 leggeva solo le segnalazioni (ticket con fonte «campo»). Alla domanda «ci sono
// richieste dei ragazzi da approvare? rapportini, spese, materiale» il modello non lo chiamava
// e rispondeva a memoria: «2 rapportini… nessuna spesa o richiesta di materiale in sospeso»,
// mentre in Demo 2 c'erano rapportini da approvare su più cantieri, uno scontrino da
// verificare e due richieste di materiale aperte. Ora conta tutto, dal gestionale:
// rapportini inviati, scontrini e spese, richieste di materiale, ferie, ritiri dal magazzino
// e segnalazioni; le segnalazioni restano bottoni da toccare.

import type { ToolCtx, ToolResult, ToolDef } from "../shared/types.ts";
import { errResult, okResult } from "../shared/types.ts";
import { buildInteractivePayload } from "../../interactive.ts";

export const listaApprovazioniDef: Omit<ToolDef, "handler"> = {
  name: "lista_approvazioni",
  description:
    "Tutto quello che dal cantiere aspetta il titolare o l'ufficio: rapportini da approvare (ultimi 14 giorni, con ore e persone), " +
    "scontrini e spese da verificare, richieste di materiale aperte, ferie e permessi, ritiri dal magazzino e segnalazioni aperte. " +
    "Usalo SEMPRE per «cosa c'è da approvare», «richieste dei ragazzi», «cosa è in sospeso»: non rispondere a memoria.",
  parameters: {
    type: "object",
    properties: {},
    additionalProperties: false,
  },
  requires_grants: ["approvazioni.list"],
};

type Riga = Record<string, unknown>;

const euro = (n: number) =>
  `€ ${n.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const ore = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 1 });

function giorniFa(n: number): string {
  return new Date(Date.now() - n * 86400_000).toISOString().slice(0, 10);
}

async function righe(q: PromiseLike<{ data: unknown; error: unknown }>): Promise<Riga[] | null> {
  const { data, error } = await q;
  if (error) return null;
  return (data ?? []) as Riga[];
}

export async function listaApprovazioni(
  ctx: ToolCtx,
): Promise<ToolResult> {
  const sb = ctx.supabase;
  const company = ctx.company_id;

  const [ticket, rapportini, acquisti, spese, ferie, ritiri] = await Promise.all([
    righe(sb.from("tickets")
      .select("id, subject, priorita, created_at, order_id, merce_richiesta")
      .eq("company_id", company)
      .eq("fonte", "campo")
      .not("status", "in", "(risolto,chiuso,annullato,preventivo_rifiutato)")
      .order("created_at", { ascending: false })
      .limit(50)),
    righe(sb.from("campo_rapportini")
      .select("id, user_id, ore_lavorate, data_lavoro")
      .eq("company_id", company)
      .eq("stato", "inviato")
      .gte("data_lavoro", giorniFa(14))
      .limit(300)),
    righe(sb.from("campo_acquisti")
      .select("id, fornitore, totale")
      .eq("company_id", company)
      .eq("stato", "da_verificare")
      .limit(100)),
    righe(sb.from("campo_spese")
      .select("id, importo")
      .eq("company_id", company)
      .eq("stato", "inviata")
      .limit(100)),
    righe(sb.from("hr_richieste")
      .select("id")
      .eq("company_id", company)
      .eq("stato", "in_attesa")
      .limit(100)),
    righe(sb.from("prelievi_campo")
      .select("id")
      .eq("company_id", company)
      .eq("stato", "richiesto")
      .limit(100)),
  ]);

  // Senza ticket né rapportini non si può dire «niente in sospeso»: meglio ammetterlo.
  if (ticket === null && rapportini === null) {
    return errResult("segnalazioni_non_leggibili", "Non riesco a leggere le richieste adesso: riprova tra poco.");
  }

  // Rapportini: quanti, quante ore, di chi.
  const rap = rapportini ?? [];
  const oreTot = rap.reduce((s, r) => s + (Number(r.ore_lavorate) || 0), 0);
  const perPersona = new Map<string, number>();
  for (const r of rap) {
    const u = String(r.user_id ?? "");
    if (u) perPersona.set(u, (perPersona.get(u) ?? 0) + 1);
  }
  let nomi = new Map<string, string>();
  if (perPersona.size > 0) {
    const profili = await righe(sb.from("profiles")
      .select("id, first_name, last_name")
      .in("id", [...perPersona.keys()]));
    nomi = new Map((profili ?? []).map((p) => [
      String(p.id),
      [p.first_name, p.last_name].filter(Boolean).join(" ").trim() || "Senza nome",
    ]));
  }
  const persone = [...perPersona.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([u, n]) => `${nomi.get(u) ?? "Senza nome"} ${n}`);

  const tk = ticket ?? [];
  const materiale = tk.filter((t) => t.merce_richiesta === true);
  const segnalazioni = tk.filter((t) => t.merce_richiesta !== true);
  const sc = acquisti ?? [];
  const totSc = sc.reduce((s, r) => s + (Number(r.totale) || 0), 0);
  const sp = spese ?? [];
  const totSp = sp.reduce((s, r) => s + (Number(r.importo) || 0), 0);

  const voci: string[] = [];
  if (rap.length) {
    const chi = persone.slice(0, 4).join(", ") + (persone.length > 4 ? ` e altri ${persone.length - 4}` : "");
    voci.push(`• *Rapportini da approvare*: ${rap.length} (${ore(oreTot)} ore, ultimi 14 giorni) — ${chi}`);
  }
  if (sc.length) voci.push(`• *Scontrini da verificare*: ${sc.length} (${euro(totSc)})`);
  if (sp.length) voci.push(`• *Spese da approvare*: ${sp.length} (${euro(totSp)})`);
  if (materiale.length) voci.push(`• *Richieste di materiale aperte*: ${materiale.length}`);
  if ((ferie ?? []).length) voci.push(`• *Ferie e permessi in attesa*: ${(ferie ?? []).length}`);
  if ((ritiri ?? []).length) voci.push(`• *Ritiri dal magazzino da approvare*: ${(ritiri ?? []).length}`);
  if (segnalazioni.length) voci.push(`• *Segnalazioni aperte*: ${segnalazioni.length}`);

  const riepilogo = {
    rapportini_da_approvare: { numero: rap.length, ore: oreTot, per_persona: persone },
    scontrini_da_verificare: { numero: sc.length, totale: totSc },
    spese_da_approvare: { numero: sp.length, totale: totSp },
    richieste_materiale_aperte: materiale.length,
    ferie_permessi_in_attesa: (ferie ?? []).length,
    ritiri_magazzino_da_approvare: (ritiri ?? []).length,
    segnalazioni_aperte: segnalazioni.length,
  };

  if (voci.length === 0) {
    return okResult({ items: [], riepilogo }, "✅ Niente in sospeso: nessun rapportino, spesa o richiesta da guardare.");
  }

  const testo = `📋 *In attesa*\n${voci.join("\n")}`;
  // Le richieste aperte (materiale e segnalazioni) si toccano per aprirle: urgenti prima.
  const peso = (p: unknown) => (p === "alta" ? 0 : p === "media" ? 1 : 2);
  const daToccare = [...tk].sort((a, b) => peso(a.priorita) - peso(b.priorita)).slice(0, 10);
  if (daToccare.length === 0) {
    return okResult({ items: [], riepilogo }, testo);
  }
  return okResult(
    {
      items: daToccare,
      riepilogo,
      __interactive: buildInteractivePayload(
        `${testo}\n\nTocca una richiesta per vederla:`.slice(0, 1000),
        daToccare.map((s) => ({
          id: `richiesta:${s.id}`,
          title: String(s.subject ?? "Richiesta").replace(/^ORD-\d{4}-\d+:\s*/, "").substring(0, 24),
          description: s.merce_richiesta === true
            ? "📦 Materiale"
            : s.priorita === "alta" ? "🔴 Priorità alta" : s.priorita === "media" ? "🟠 Priorità media" : "⚪ Priorità bassa",
        })),
        "Vedi richiesta",
      ),
    },
    "",
  );
}
