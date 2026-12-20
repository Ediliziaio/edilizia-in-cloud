// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { smtpSend } from "../../../supabase/functions/_shared/imapSmtpClient";

const cfg = {
  host: "smtp.example.invalid",
  port: 465,
  secure: true,
  username: "test",
  password: "fixture",
};
const file = Buffer.alloc(213891, 17).toString("base64");
const msg = {
  from: "a@example.invalid",
  to: ["b@example.invalid"],
  subject: "Ordine",
  bodyHtml: "<p>È pronto</p>".repeat(600),
  attachments: [{ filename: "ordine.pdf", mimeType: "application/pdf", contentBase64: file }],
};

function server(max: number, finale = "250 OK", quit = false) {
  const risposte = ["220 OK", "250 OK", "334 user", "334 pass", "235 OK", "250 OK", "250 OK", "354 OK"];
  const chunks: Buffer[] = [];
  const close = vi.fn();
  const ricevuto = () => Buffer.concat(chunks).toString();
  vi.stubGlobal("Deno", {
    connectTls: async () => ({
      close,
      async write(bytes: Uint8Array) {
        if (quit && Buffer.from(bytes).toString().startsWith("QUIT")) throw Error("closed");
        const n = Math.min(max, bytes.length);
        chunks.push(Buffer.from(bytes.subarray(0, n)));
        return n;
      },
      async read(buf: Uint8Array) {
        const line = risposte.shift() ?? (ricevuto().endsWith("\r\n.\r\n") ? finale : null);
        if (!line) throw Error("smtp_timeout");
        const b = Buffer.from(line + "\r\n");
        buf.set(b);
        return b.length;
      },
    }),
  });
  return { close, ricevuto };
}
afterEach(() => vi.unstubAllGlobals());
it.each([17, 4096, 16384, 500000])(
  "invia il PDF completo anche con scritture da %i byte",
  async (max) => {
    const s = server(max);
    await smtpSend(cfg, msg);
    const wire = s.ricevuto();
    expect(wire.replace(/\r\n/g, "")).toContain(file);
    expect(wire.match(/\r\n\.\r\n/g)).toHaveLength(1);
    expect(s.close).toHaveBeenCalledOnce();
  },
);
it("non riprova dopo la conferma se il server chiude prima di QUIT", async () => {
  server(16384, "250 OK", true);
  await expect(smtpSend(cfg, msg)).resolves.toHaveProperty("messageId");
});
it("interrompe una scrittura senza progresso", async () => {
  const s = server(0);
  await expect(smtpSend(cfg, msg)).rejects.toThrow("mail_write_stalled");
  expect(s.close).toHaveBeenCalledOnce();
});
it("distingue la conferma mancante dal rifiuto esplicito", async () => {
  server(16384, "");
  await expect(smtpSend(cfg, msg)).rejects.toThrow("smtp_acceptance_unknown");
  server(16384, "550 rejected");
  await expect(smtpSend(cfg, msg)).rejects.toThrow("smtp_unexpected");
});

import { buildRFC822, smtpTestConnection } from "../../../supabase/functions/_shared/imapSmtpClient";
import { sendViaProvider } from "../../../supabase/functions/_shared/emailProvider";
vi.mock(
  "../../../supabase/functions/_shared/getPlatformSetting.ts",
  () => ({ getPlatformSetting: vi.fn() }),
);

it("la busta Gmail contiene la copia nascosta, il MIME SMTP no", () => {
  const opts = {
    ...msg,
    attachments: [] as typeof msg.attachments,
    bcc: ["c@example.invalid"],
    messageId: "<test@example.invalid>",
    headers: { Bcc: "segreto@example.invalid" },
  };
  expect(buildRFC822(opts)).not.toContain("Bcc:");
  expect(buildRFC822({ ...opts, gmailApi: true })).toContain("Bcc: c@example.invalid\r\n");
  expect(buildRFC822({ ...opts, gmailApi: true })).not.toContain("segreto");
});
it("SMTP per casella conserva PDF e indirizzo di risposta", async () => {
  const s = server(4096);
  const res = await sendViaProvider("smtp", "", {
    from: msg.from,
    to: msg.to,
    subject: msg.subject,
    html: "ok",
    replyTo: "a@example.invalid",
    attachments: [{ filename: "doc.pdf", type: "application/pdf", content: file }],
  }, { smtp: cfg });
  expect(res.ok).toBe(true);
  expect(s.ricevuto()).toContain("Reply-To: a@example.invalid");
  expect(s.ricevuto().replace(/\r\n/g, "")).toContain(file);
});
it("non ripete lo stesso destinatario tra A e CC", async () => {
  const s = server(4096);
  await smtpSend(cfg, { ...msg, cc: msg.to });
  expect(s.ricevuto().match(/RCPT TO/g)).toHaveLength(1);
});
it("rifiuta indirizzi multilinea prima della connessione", async () => {
  await expect(smtpSend(cfg, { ...msg, to: ["a@example.invalid\r\n"] })).rejects.toThrow(
    "smtp_invalid_address",
  );
});
function handshake(lines: string[]) {
  const writes: string[] = [];
  const conn = {
    close: vi.fn(),
    write: async (b: Uint8Array) => {
      writes.push(Buffer.from(b).toString().trim());
      return b.length;
    },
    read: async (b: Uint8Array) => {
      const line = lines.shift();
      if (!line) return null;
      return Buffer.from(line).copy(b);
    },
  };
  vi.stubGlobal("Deno", { connect: async () => conn, startTls: async () => conn });
  return writes;
}
it("non trasmette le credenziali in chiaro se manca STARTTLS", async () => {
  const cmds = handshake(["220 OK\r\n", "250 OK\r\n"]);
  expect(await smtpTestConnection({ ...cfg, secure: false })).toEqual({
    ok: false,
    error: "smtp_starttls_required",
  });
  expect(cmds).toHaveLength(1);
});
it("il test casella gestisce EHLO frammentato e non invia email", async () => {
  const cmds = handshake([
    "220 OK\r\n",
    "250-server\r\n250-STAR",
    "TTLS\r\n250 OK\r\n",
    "220 OK\r\n",
    "250 AUTH LOGIN\r\n",
    "334 user\r\n",
    "334 pass\r\n",
    "235 OK\r\n",
  ]);
  expect(await smtpTestConnection({ ...cfg, secure: false })).toEqual({ ok: true });
  expect(cmds).toContain("STARTTLS");
  expect(cmds).not.toContain("DATA");
});
