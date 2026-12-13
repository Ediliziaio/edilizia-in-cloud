import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { preparaPbx } from "../../src/lib/centralinoPbx.ts";

test(
  "Asterisk isolated queue and IVR",
  { skip: !process.env.EIC_PBX_LOCAL },
  () => {
    const files = preparaPbx([
      {
        nome: "Uno",
        interni: "201 202",
        squillo: 5,
        attesa: 15,
        modalita: "linear",
      },
      {
        nome: "Due",
        interni: "301 302",
        squillo: 5,
        attesa: 15,
        modalita: "ringall",
      },
      {
        nome: "Tre",
        interni: "401 402",
        squillo: 5,
        attesa: 15,
        modalita: "linear",
      },
      {
        nome: "Quattro",
        interni: "501 502",
        squillo: 5,
        attesa: 15,
        modalita: "linear",
      },
    ]);
    const queues = files["eic-queues.conf"].replace(
      /PJSIP\/(\d+)/g,
      "Local/$1@prova/n",
    );
    const script = `set -eu
mkdir -p /var/lib/asterisk/sounds/custom /var/run/asterisk
dd if=/dev/zero of=/var/lib/asterisk/sounds/custom/eic-menu.sln bs=16000 count=2 2>/dev/null
for sound in pbx-transfer beep pbx-invalid; do dd if=/dev/zero of=/var/lib/asterisk/sounds/$sound.sln bs=1600 count=1 2>/dev/null; done
cd /etc/asterisk
sed -i 's|^directory=moh|directory=/usr/share/asterisk/moh|' musiconhold.conf
cat >queues.conf <<'QUEUES'
[general]
${queues}
QUEUES
cat >features.conf <<'FEATURES'
[featuremap]
blindxfer => #
atxfer => *2
FEATURES
cat >extensions.conf <<'DIAL'
[general]
static=yes
${files["eic-extensions.conf"].replaceAll("PJSIP/402", "Local/402@prova/n").replaceAll("PJSIP/502", "Local/502@prova/n")}
[prova]
exten => 401,1,Answer()
 same => n,Wait(1)
 same => n,SendDTMF(#402)
 same => n,Wait(3)
 same => n,Hangup()
exten => 402,1,NoOp(EIC-TRANSFER-402)
 same => n,Answer()
 same => n,Wait(1)
 same => n,Hangup()
exten => 501,1,Answer()
 same => n,Wait(1)
 same => n,SendDTMF(*2502)
 same => n,Wait(1.5)
 same => n,Hangup()
exten => 502,1,NoOp(EIC-CONSULT-502)
 same => n,Answer()
 same => n,Wait(4)
 same => n,Hangup()
exten => _XXX,1,NoOp(EIC-TEST-${"\${EXTEN}"})
 same => n,Ringing()
 same => n,Wait(1)
 same => n,Hangup()
[cliente]
exten => _X,1,Wait(0.5)
 same => n,SendDTMF(${"\${EXTEN}"})
 same => n,Wait(5)
 same => n,Hangup()
DIAL
echo "noload => res_pjsip.so" >>modules.conf
asterisk -fvvvvv >/tmp/console 2>&1 &
sleep 2
asterisk -rx 'core waitfullybooted'
asterisk -rx 'queue show'
for n in 1 2 3 4 9;do
asterisk -rx "channel originate Local/s@eic-ingresso/n extension $n@cliente"
done
sleep 7
cat /tmp/console
`;
    const r = spawnSync(
      "docker",
      [
        "run",
        "--rm",
        "--network",
        "none",
        "-i",
        "eic-pbx-test:local",
        "sh",
        "-s",
      ],
      { input: script, encoding: "utf8", timeout: 30000 },
    );
    const out = r.stdout.replace(/\x1b\[[0-9;]*m/g, "");
    if (process.env.EIC_PBX_VERBOSE) console.log(out);
    assert.equal(r.status, 0, r.stderr);
    for (const id of [201, 202, 301, 302])
      assert.ok(out.includes("EIC-TEST-" + id), "missing " + id);
    assert.ok(out.includes("Started music on hold"));
    assert.equal(
      (out.match(/Executing \[\d@eic-reparti:1\] Queue/g) || []).length,
      4,
    );
    assert.ok(out.includes("EIC-TRANSFER-402"));
    assert.ok(out.includes("402@eic-interni"));
    assert.ok(out.includes("EIC-CONSULT-502"));
    assert.ok(out.includes("502@eic-interni"));
    const bridges = [
      ...out.matchAll(
        /Channel Local\/(\S+) joined 'simple_bridge' basic-bridge <([^>]+)>/g,
      ),
    ];
    for (const endpoint of ["402@prova", "502@eic-interni"]) {
      assert.ok(
        bridges.some(
          ([, channel, bridge]) =>
            channel.startsWith(endpoint) &&
            bridges.some(
              ([, caller, id]) =>
                caller.startsWith("s@eic-ingresso") && id === bridge,
            ),
        ),
        endpoint + " not bridged to caller",
      );
    }
    assert.ok(out.indexOf("EIC-TEST-201") < out.indexOf("EIC-TEST-202"));
  },
);
