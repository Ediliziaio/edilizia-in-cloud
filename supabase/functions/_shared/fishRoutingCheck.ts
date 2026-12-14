import type { FishRuntimeDeps } from "./fishCentralino.ts";
import {
  enabledFishTools,
  fishConfigurationFingerprint,
} from "./fishAgentConfig.ts";
import { fishOperatorDestinations } from "./fishOperatorRouting.ts";
import { fishPhone } from "./fishAudio.ts";

type Destination = { label: string; phone_number: string };
type Line = { id: string; numero: string; agent_id: string };
type Connection = { phone_id: string; fish_phone_id: string; agent_id: string };

// Read-only check. Never expose customer data, provider IDs or private numbers.
export async function fishRoutingCheck(
  deps: FishRuntimeDeps,
  company: string,
  agent: Parameters<typeof enabledFishTools>[0],
  binding: Parameters<typeof fishConfigurationFingerprint>[1],
) {
  const [local, remote] = await Promise.all([
    deps.db
      .from("ai_phone_numbers_v2")
      .select("id,numero,agent_id")
      .eq("company_id", company)
      .eq("attivo", true),
    deps.db
      .from("ai_fish_numbers")
      .select("phone_id,fish_phone_id,agent_id")
      .eq("company_id", company),
  ]);
  if (local.error || remote.error)
    throw Error("Non riesco a verificare le linee.");
  const connections = new Map<string, string>(
    (remote.data ?? [])
      .filter((r: Connection) => !!r.fish_phone_id)
      .map((r: Connection) => [r.phone_id, r.agent_id]),
  );
  const active: Line[] = (local.data ?? []).filter(
    (l: Line) => !!l.agent_id && connections.get(l.id) === l.agent_id,
  );
  const lines = active.filter((l) => l.agent_id === agent.id);
  const cfg = agent.tools_config ?? {};
  const tools = enabledFishTools(agent);
  const checks: { label: string; ok: boolean; hint: string }[] = [];
  const check = (label: string, ok: boolean, hint: string) =>
    checks.push({ label, ok, hint });
  check(
    "Linea in ingresso",
    lines.length > 0,
    "Collega una linea attiva a questo assistente.",
  );
  check(
    "Assistente pubblicato",
    !!binding?.published &&
      !!binding?.enabled &&
      !!binding?.fish_agent_id &&
      agent.stato === "attivo" &&
      cfg.voice_provider === "fish_audio",
    "Pubblica e attiva l’assistente sulla linea di prova.",
  );
  check(
    "Configurazione sincronizzata",
    !!binding?.config_fingerprint &&
      binding.config_fingerprint ===
        (await fishConfigurationFingerprint(agent, binding)),
    "Sincronizza la bozza e ripubblicala.",
  );
  check(
    "Passaggio e richiamo",
    cfg.system_tools?.transfer_number === true &&
      tools.includes("passa_a_operatore") &&
      tools.includes("richiesta_richiamo") &&
      (!cfg.fish?.routing_ticket_owner || tools.includes("memoria_pratica")),
    "Controlla gli strumenti del reparto e la memoria delle pratiche.",
  );
  const target: Destination[] = Array.isArray(binding?.transfer_destinations)
    ? binding.transfer_destinations
    : [];
  const inbound = new Set(active.map((l) => l.numero.replace(/[\s().-]/g, "")));
  let destinations: Destination[] = [];
  let hint =
    "Registra i recapiti, controlla il reparto e ripubblica l’assistente.";
  try {
    if (cfg.fish?.routing === "first_available") {
      destinations = await fishOperatorDestinations(deps.db, company, agent);
    } else {
      const phone = fishPhone(cfg.trasferimento?.numero ?? "");
      const people = await deps.db
        .from("operatori_presenza")
        .select("telefono")
        .eq("company_id", company);
      if (
        !people.error &&
        people.data?.filter(
          (p: { telefono: string | null }) =>
            p.telefono?.replace(/[\s().-]/g, "") === phone,
        ).length === 1
      )
        destinations = [{ label: "Operatore", phone_number: phone }];
    }
  } catch {
    hint = "Controlla numeri mancanti, duplicati e membri del reparto.";
  }
  const loop = destinations.some((d) => inbound.has(d.phone_number));
  check(
    "Recapiti pubblicati",
    !loop &&
      destinations.length > 0 &&
      destinations.length === target.length &&
      destinations.every((d) =>
        target.some(
          (t) => t.label === d.label && t.phone_number === d.phone_number,
        ),
      ),
    loop
      ? "Un recapito rimanda al centralino. Scegli un numero diretto."
      : hint,
  );
  let allowed = false;
  if (
    binding?.billed_per_min_eur != null &&
    deps.keyConfigured !== false &&
    deps.secret &&
    deps.allowInbound
  ) {
    for (const line of lines) {
      if (await deps.allowInbound(company, binding, agent, line.id)) {
        allowed = true;
        break;
      }
    }
  }
  check(
    "Ingresso consentito adesso",
    allowed,
    "Verifica linea, orari, credito voce e abilitazioni del servizio.",
  );
  return { checks, checkedAt: new Date().toISOString() };
}
