import { areaPoligono } from "../../../../shared/planimetrie/geometria";
import type { PiantaPer3D } from "@/lib/planimetrie/tred";
import type { ScenaCasa } from "@/lib/planimetrie/regiaCasa";

export function superficieStanza(pianta?: PiantaPer3D, id?: string) {
  const stanza = pianta?.locali.find(l => l.id === id);
  if (!stanza || stanza.contorno.length < 3) return;
  const mq = areaPoligono(stanza.contorno) / 10000;
  return Number.isFinite(mq) && mq > 0 ? mq : undefined;
}

/** Rasterizzata una volta per scena. La scheda non entra nei fotogrammi destinati al render. */
export function schedaStanza(s: ScenaCasa, w: number, h: number) {
  const mq = superficieStanza(s.pianta, s.locale);
  if (!mq) return;
  const scala = Math.min(w, h) / 360;
  const tela = document.createElement("canvas");
  tela.width = 288 * scala;
  tela.height = 96 * scala;
  const ctx = tela.getContext("2d");
  if (!ctx) return;
  ctx.scale(scala, scala);
  ctx.shadowColor = "#1a251b40";
  ctx.shadowBlur = 9 * scala;
  ctx.shadowOffsetY = 3 * scala;
  ctx.fillStyle = "rgba(255,255,252,.96)";
  ctx.beginPath();
  ctx.roundRect(12, 10, 264, 72, 12);
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.fillStyle = "#23322d";
  let nome = s.nome;
  ctx.font = "600 15px system-ui";
  if (ctx.measureText(nome).width > 147) ctx.font = "600 13px system-ui";
  const lunga = ctx.measureText(nome).width > 147;
  if (lunga) {
    const parole = nome.split(/\s+/);
    let prima = parole.shift() ?? "";
    while (parole.length && ctx.measureText(prima + " " + parole[0]).width <= 147) prima += " " + parole.shift();
    ctx.fillText(prima, 26, 28, 147);
    nome = parole.join(" ");
    if (ctx.measureText(nome).width > 147) {
      while (nome.length > 1 && ctx.measureText(nome + "…").width > 147) nome = nome.slice(0, -1);
      nome = nome.trimEnd() + "…";
    }
  }
  ctx.fillText(nome, 26, lunga ? 43 : 37);
  ctx.fillStyle = "#276043";
  ctx.font = "bold 22px system-ui";
  ctx.fillText(mq.toLocaleString("it-IT", { maximumFractionDigits: 2 }) + " m²", 26, lunga ? 69 : 64);
  const punti = s.pianta.locali.flatMap(l => l.contorno);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of punti) {
    x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
    y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
  }
  const k = Math.min(78 / (x1 - x0), 54 / (y1 - y0));
  ctx.translate(226, 46);
  ctx.lineJoin = "round";
  for (const l of s.pianta.locali) {
    ctx.beginPath();
    for (const p of l.contorno) ctx.lineTo((p.x - (x1 + x0) / 2) * k, (p.y - (y1 + y0) / 2) * k);
    ctx.closePath();
    ctx.fillStyle = l.id === s.locale ? "#84b18b" : "#e4e9e4";
    ctx.strokeStyle = l.id === s.locale ? "#27583a" : "#9caba3";
    ctx.fill();
    ctx.stroke();
  }
  return tela;
}
