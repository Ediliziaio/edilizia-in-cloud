import { preparaJpeg } from "../../supabase/functions/_shared/scannerJpeg.ts";
const data = new Uint8Array(
  await new Response(Deno.stdin.readable).arrayBuffer(),
);
const out = await preparaJpeg(data);
for (let pos = 0; pos < out.length;)
  pos += await Deno.stdout.write(out.subarray(pos));
