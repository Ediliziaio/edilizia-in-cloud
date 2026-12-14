export type Presenza = {
  user_id: string;
  telefono: string | null;
  disponibile: boolean;
  ultimo_segnale: string;
  occupato_fino_a: string | null;
  ultimo_passaggio_at: string | null;
  profiles: unknown;
};
export function numeroInterno(value: string | null) {
  const n = value?.replace(/[\s().-]/g, "") ?? "";
  return /^\+[1-9]\d{6,14}$/.test(n) ? n : "";
}
export function statoInterni(
  rows: Presenza[],
  active: Set<string>,
  now: number,
  pending = new Set<string>(),
) {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const n = numeroInterno(row.telefono);
    if (n) counts.set(n, (counts.get(n) ?? 0) + 1);
  }
  return rows
    .map((r) => {
      const profile = r.profiles as {
        first_name?: string;
        last_name?: string;
        email?: string;
      } | null;
      const telefono = numeroInterno(r.telefono);
      const vivo = Date.parse(r.ultimo_segnale) > now - 180000;
      const occupato =
        pending.has(r.user_id) ||
        active.has(r.user_id) ||
        (!!r.occupato_fino_a && Date.parse(r.occupato_fino_a) >= now);
      const duplicato = (counts.get(telefono) ?? 0) > 1;
      const stato = !telefono
        ? "Numero mancante o errato"
        : duplicato
          ? "Numero condiviso"
          : occupato
            ? active.has(r.user_id)
              ? "In conversazione"
              : pending.has(r.user_id)
                ? "Passaggio in attesa"
                : "Occupato"
            : !r.disponibile
              ? "In pausa"
              : !vivo
                ? "Presenza scaduta"
                : "Libero";
      return {
        user_id: r.user_id,
        nome:
          [profile?.first_name, profile?.last_name].filter(Boolean).join(" ") ||
          profile?.email ||
          "Collega",
        telefono,
        disponibile: r.disponibile,
        vivo,
        occupato,
        inChiamata: active.has(r.user_id),
        inAttesa: pending.has(r.user_id) && !active.has(r.user_id),
        duplicato,
        stato,
        libero: stato === "Libero",
        ultimo: r.ultimo_passaggio_at,
        segnale: r.ultimo_segnale,
      };
    })
    .sort(
      (a, b) =>
        Number(b.libero) - Number(a.libero) ||
        a.nome.localeCompare(b.nome, "it"),
    );
}
export type Interno = ReturnType<typeof statoInterni>[number];
export type Reparto = {
  routing_retry?: boolean;
  routing_ticket_owner?: boolean;
  routing?: string;
  routing_member_ids?: string[] | null;
  routing_department?: string;
  routing_extensions?: Record<string, string>;
  routing_strategy?: string;
  routing_hours?: {
    enabled?: boolean;
    days: number[];
    start: string;
    end: string;
  };
  timezone?: string;
};
export function turnoAperto(cfg: Reparto, now: Date) {
  const h = cfg.routing_hours;
  if (!h?.enabled) return true;
  try {
    const time = new Intl.DateTimeFormat("en-GB", {
      timeZone: cfg.timezone || "Europe/Rome",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
    const part = (type: string) =>
      time.find((p) => p.type === type)?.value ?? "";
    const day = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(
      part("weekday"),
    );
    const hour = part("hour") + ":" + part("minute");
    if (
      ![h.start, h.end].every((v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v)) ||
      h.start === h.end ||
      !Array.isArray(h.days)
    )
      return false;
    return h.start < h.end
      ? h.days.includes(day) && hour >= h.start && hour < h.end
      : (h.days.includes(day) && hour >= h.start) ||
          (h.days.includes(day === 1 ? 7 : day - 1) && hour < h.end);
  } catch {
    return false;
  }
}
export function ordineInterni(team: Interno[], cfg: Reparto) {
  const ids = cfg.routing_member_ids;
  return team
    .filter((row) => !ids || ids.includes(row.user_id))
    .sort((a, b) => {
      if (ids && cfg.routing_strategy === "priority")
        return ids.indexOf(a.user_id) - ids.indexOf(b.user_id);
      return (
        (a.ultimo ? Date.parse(a.ultimo) : 0) -
          (b.ultimo ? Date.parse(b.ultimo) : 0) ||
        Date.parse(b.segnale) - Date.parse(a.segnale) ||
        a.user_id.localeCompare(b.user_id)
      );
    });
}
