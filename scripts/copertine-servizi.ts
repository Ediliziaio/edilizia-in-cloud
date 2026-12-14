/** bun scripts/copertine-servizi.ts — original geometric layouts, Lucide icons. */
import * as icons from "lucide-react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";
import { settoriServizi } from "../src/lib/moduli-vendita/settoriServizi";

const segni = [
  "Truck PackageOpen Mountain Shovel Tractor Route Construction Truck PackageCheck Truck Building Container Layers User Repeat Warehouse Factory CalendarDays",
  "Handshake Users Package PenTool Ruler Banknote Hourglass UserRound HardHat Layers House Calculator Percent ListPlus FilePen Calendar Hammer PaintRoller",
  "Flower2 Flower Flower2 Sprout Leaf TreeDeciduous Fence Scissors Axe Trees Layers Sprout Building House Trees Mountain Flower Waves",
  "Trees House Trees Leaf Sprout Shovel Flower Droplets Scissors Layers Axe TreePine CloudRain TreeDeciduous Trees Mountain Leaf Flower",
  "Forklift Tractor Truck Settings Truck Forklift Forklift Construction Zap Wind Lamp Droplets Cog Scissors Layers Building House Fence",
  "Sparkles Sun Car Shirt CookingPot Wind Snowflake Layers Armchair Gem Layers Umbrella Factory Package Building Bed Dumbbell PaintRoller",
  "Droplets Truck Waves Wrench Droplets Camera Grid2x2 Container CookingPot CloudRain Waves House Cog Route Ruler Pipette Layers Droplets",
  "Recycle Container Layers Settings Zap TreePine Square Package Recycle Route Hammer Layers Leaf House Plug Layers Truck Construction",
  "ShieldCheck House ShieldCheck Container Fuel Mountain Waves Flame Droplets Bird Wind Droplets Shovel Wind Trash2 Bug Mouse Bird",
  "Mountain Shovel Cable Waves Mountain Layers Tractor Layers Layers Ruler Hammer Route Droplets Fence Waves Package Shovel Mountain",
  "Building2 User Mail Cog Lamp Gauge CloudRain House ShieldCheck Trash2 Snowflake Waves TentTree Droplets Phone Lock Car Bike",
  "Factory Repeat Cog Activity Thermometer Settings Gauge Wind Fan Flame ScanLine Droplets Waves ShieldCheck Truck Construction Wrench Factory",
  "Wrench Key Lock Square Settings Zap Droplets Flame Fan House Construction Fence Wrench Car Bath CloudRain Waves Phone",
  "Tractor House Fence Warehouse Warehouse Layers House Waves Route Droplets Leaf Trees Grid2x2 Sprout Waves Mountain Layers Droplets",
  "Landmark Square PenTool House Landmark Layers Sparkles Flower Image Square Landmark Route Building Building Sparkles Lamp House Fence",
  "Signpost Signpost Construction TrafficCone Building Route Footprints Bike House Circle Car Fence TrafficCone Monitor Map Eraser Moon Warehouse",
  "TentTree Armchair Trash2 Droplets Bike Bus Fence TentTree TreePine Mountain TentTree Layers Users Dog Utensils Sprout BookOpen ClipboardCheck",
  "Anvil Footprints Grid2x2 Square Layers Truck Fence Settings Wrench Construction Layers Scissors Droplets PaintRoller Sparkles Building Warehouse Anvil",
  "Armchair House Layers Tv Bed Bed Building CookingPot Square Utensils Armchair Layers DoorOpen Music Sun Footprints PaintRoller Layers",
  "ScanLine ScanLine Camera Map Ruler Mountain Shovel Thermometer Wind Zap House Music Gauge ScanLine Layers Building Calculator FilePen",
] as const;
for (const [i, a] of settoriServizi.entries()) {
  const color = ["#15405b", "#964f2b", "#426448", "#14554d", "#625478"][i % 5];
  const glyphs = segni[i].split(" ");
  if (glyphs.length !== a.items.length + 1) throw Error(a.id);
  for (const [j, m] of [a, ...a.items].entries()) {
    const lines = [""];
    for (const word of m.title.split(" ")) {
      if ((lines.at(-1)! + word).length > 19) lines.push("");
      lines[lines.length - 1] += word + " ";
    }
    const symbol = icons[glyphs[j] as keyof typeof icons] as icons.LucideIcon;
    if (!symbol) throw Error(glyphs[j]);
    const icon = renderToStaticMarkup(
      createElement(symbol, { size: 320, strokeWidth: 1, color: "#f7edcd" }),
    );
    const frame = `<svg width="960" height="1280" xmlns="http://www.w3.org/2000/svg"><rect width="960" height="1280" fill="${color}"/><g transform="rotate(${-23 + j * 2 + i * 0.79} 480 640)" fill="none" stroke="#fff" opacity=".16" stroke-width="2">${Array.from({ length: 13 }, (_, k) => `<rect x="${-220 + k * 30}" y="${-130 + k * 32}" rx="130" width="1300" height="1050"/>`).join("")}</g><g transform="translate(320,270)">${icon}</g>`;
    const label = `<g font-family="Helvetica, sans-serif" fill="#ffffff" text-anchor="middle" font-weight="bold" font-size="63">${lines.map((l, k) => `<text x="480" y="${690 + k * 78}">${l.trim()}</text>`).join("")}</g><path d="M420 990h120" stroke="#f7edcd" stroke-width="6"/>`;
    await sharp(Buffer.from(frame + "</svg>"))
      .jpeg({ quality: 79, mozjpeg: true })
      .toFile(
        "public/pdf-stock/" + (j ? "interventi/" : "settori/") + m.id + ".jpg",
      );
    await sharp(Buffer.from(frame + label + "</svg>"))
      .resize(360, 420)
      .webp({ quality: 77 })
      .toFile(
        "public/quote-picker/" + (j ? a.id + "-" : "area-") + m.id + ".webp",
      );
  }
}
