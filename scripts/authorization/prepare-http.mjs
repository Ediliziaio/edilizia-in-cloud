#!/usr/bin/env node
/** Pinned official test binary, verified before extraction; no global install. */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
const assets = {
  "darwin:arm64": [
    "postgrest-v16.6-macos-aarch64.tar.xz",
    "8cde0b4272939cf2f7c8e081068a41e9da4335bfd1d7c94716772a4ee4b324d4",
  ],
  "linux:x64": [
    "postgrest-v16.6-linux-static-x86-64.tar.xz",
    "335ea29f00145705fb569b1268b9c8e53d062f8f6f9188192e92ea3781d2dca1",
  ],
};
// Digests from https://api.github.com/repos/PostgREST/postgrest/releases/tags/v16.6
const asset = assets[process.platform + ":" + process.arch];
if (!asset || !process.argv[2])
  throw new Error("Provide an output directory on macOS ARM64 or Linux x64.");
const [name, digest] = asset;
const directory = resolve(process.argv[2]);
mkdirSync(directory, { recursive: true });
const url =
  "https://github.com/PostgREST/postgrest/releases/download/v16.6/" + name;
const response = await fetch(url, { signal: AbortSignal.timeout(45_000) });
if (!response.ok)
  throw new Error("Official PostgREST download failed: " + response.status);
const bytes = Buffer.from(await response.arrayBuffer());
if (
  bytes.length > 64 * 1024 * 1024 ||
  createHash("sha256").update(bytes).digest("hex") !== digest
)
  throw new Error("PostgREST archive digest mismatch.");
const archive = join(directory, name);
writeFileSync(archive, bytes, { mode: 0o600 });
const entries = execFileSync("tar", ["-tf", archive], { encoding: "utf8" })
  .trim()
  .split("\n");
const members = entries.filter((entry) => /^\.?\/?postgrest$/.test(entry));
if (members.length !== 1)
  throw new Error("Unexpected official binary archive.");
const binary = execFileSync("tar", ["-xOf", archive, members[0]], {
  // The pinned macOS arm64 executable expands to 71 MiB. The archive limit and digest stay unchanged.
  maxBuffer: 96 * 1024 * 1024,
});
writeFileSync(join(directory, "postgrest"), binary, { mode: 0o755 });
process.stdout.write(
  JSON.stringify({
    version: "16.6",
    sha256: digest,
    binary: join(directory, "postgrest"),
    source: url,
  }) + "\n",
);
