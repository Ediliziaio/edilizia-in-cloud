#!/usr/bin/env bash
# Registra il runner GitHub Actions dentro la VM preparata da prepara-runner.sh.
#
#   bash scripts/runner/registra-runner.sh
#
# ATTENZIONE: da lanciare SOLO con il repository PRIVATO. Su un repository
# pubblico chiunque può far eseguire codice su questa macchina aprendo una pull
# request da un fork (docs/runner-self-hosted.md §4).
set -euo pipefail

VM=${VM:-eic-ci}
REPO=${REPO:-Ediliziaio/edilizia-in-cloud}
ETICHETTA=${ETICHETTA:-eic-linux}
# La versione del runner la dice GitHub: scritta a mano invecchia e il config.sh si rifiuta.
VERSIONE=${VERSIONE:-$(gh api repos/actions/runner/releases/latest --jq .tag_name | tr -d v)}

visibilita=$(gh api "repos/$REPO" --jq .visibility)
if [ "$visibilita" != "private" ]; then
  echo "Il repository è '$visibilita'. Il runner si registra solo su un repository privato." >&2
  exit 1
fi

token=$(gh api -X POST "repos/$REPO/actions/runners/registration-token" --jq .token)

limactl shell "$VM" -- bash -euo pipefail -c "
  mkdir -p ~/actions-runner && cd ~/actions-runner
  if [ ! -f ./config.sh ]; then
    curl -fsSL -o runner.tar.gz \
      https://github.com/actions/runner/releases/download/v$VERSIONE/actions-runner-linux-arm64-$VERSIONE.tar.gz
    tar xzf runner.tar.gz && rm runner.tar.gz
  fi
  ./config.sh --unattended --replace \
    --url https://github.com/$REPO \
    --token '$token' \
    --name eic-mac-linux \
    --labels $ETICHETTA \
    --work _lavoro
  sudo ./svc.sh install \$USER
  sudo ./svc.sh start
  sudo ./svc.sh status | head -5
"

echo
echo "Registrato con l'etichetta '$ETICHETTA'. Ultimo passo, l'interruttore:"
echo "  gh variable set EIC_RUNNER --body $ETICHETTA --repo $REPO"
echo "Per tornare alle macchine GitHub: gh variable delete EIC_RUNNER --repo $REPO"
