import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import resolveConfig from "tailwindcss/resolveConfig";
import config from "../../../tailwind.config";

/** Il titolare non vuole viola in Edilizia in Cloud: né nelle classi, né scritto a mano. */
const viola = (r: number, g: number, b: number): boolean => {
  const [max, min] = [Math.max(r, g, b) / 255, Math.min(r, g, b) / 255];
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0 || l < 0.2 || l > 0.985) return false;
  const s = d / (1 - Math.abs(2 * l - 1));
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const h = max === R ? ((G - B) / d + 6) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  // Fino a 235° è blu; da 325° in su è rosa.
  return s > 0.25 && h * 60 > 236 && h * 60 < 325;
};
const daHex = (x: string): [number, number, number] =>
  [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16)) as [number, number, number];

/** Qui il viola è un dato, non una nostra scelta: tinte RAL dei prodotti e marchi altrui. */
const AMMESSI = /ralColori\.ts|brand-logos\.tsx|[/\\]test[/\\]|dizionari|\.test\.|_render\.mjs|integrations[/\\]supabase/;

/** Il blu notte del piè di pagina di un'impresa cliente, preso dal suo esempio. */
const COLORE_DEL_CLIENTE = "1c1650";

const file = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? file(join(dir, e.name)) : /\.(tsx?|css)$/.test(e.name) ? [join(dir, e.name)] : [],
  );

it("nessun viola scritto a mano nel codice", () => {
  const trovati: string[] = [];
  for (const f of ["src", "shared", "supabase/functions"].flatMap(file)) {
    if (AMMESSI.test(f)) continue;
    readFileSync(f, "utf8").split("\n").forEach((riga, i) => {
      const hex = [...riga.matchAll(/#([0-9a-fA-F]{6})\b/g)].some((m) => m[1].toLowerCase() !== COLORE_DEL_CLIENTE && viola(...daHex(m[1])));
      const hsl = [...riga.matchAll(/hsla?\(\s*(\d+)/g)].some((m) => +m[1] > 236 && +m[1] < 325);
      if (hex || hsl) trovati.push(`${f}:${i + 1}`);
    });
  }
  expect(trovati, "usa blu, azzurro, verde o arancio").toEqual([]);
}, 60000);

it("le classi violet, purple, fuchsia e indigo non danno viola", () => {
  const colori = resolveConfig(config).theme.colors as unknown as Record<string, Record<string, unknown>>;
  const tinta = colori.tinta as unknown as Record<string, Record<string, string>>;
  for (const famiglia of ["violet", "purple", "fuchsia", "indigo"]) {
    for (const scala of [colori[famiglia], tinta[famiglia]]) {
      for (const valore of Object.values(scala ?? {})) {
        const hex = /#([0-9a-fA-F]{6})/.exec(String(valore));
        const terna = /(\d+) (\d+) (\d+)/.exec(String(valore));
        const rgb = hex ? daHex(hex[1]) : (terna!.slice(1).map(Number) as [number, number, number]);
        expect(viola(...rgb), `${famiglia}: ${valore}`).toBe(false);
      }
    }
  }
});
