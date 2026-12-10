#!/usr/bin/env bash
# Prepara la VM Linux che ospita il runner GitHub Actions su un Mac Apple Silicon.
# Non registra niente su GitHub: la registrazione è `registra-runner.sh`, e va
# fatta SOLO quando il repository è privato (vedi docs/runner-self-hosted.md §4).
#
#   bash scripts/runner/prepara-runner.sh
#
# Idempotente: se la VM c'è già la riusa, se i pacchetti ci sono non li reinstalla.
#
# La VM è Ubuntu 24.04 di proposito: è la stessa immagine delle macchine
# GitHub-hosted che il CI usa oggi (`runs-on: ubuntu-24.04`). Una Ubuntu più
# recente porta un altro Python e un altro client PostgreSQL, e un CI che dà
# risultati diversi da GitHub non serve a niente.
set -euo pipefail

VM=${VM:-eic-ci}
CPU=${CPU:-8}
RAM_GB=${RAM_GB:-12}
DISCO_GB=${DISCO_GB:-120}

command -v limactl >/dev/null || { echo "Serve Lima: brew install colima docker"; exit 1; }

if ! limactl list --format '{{.Name}}' | grep -qx "$VM"; then
  echo "▸ Creo la VM $VM (Ubuntu 24.04, $CPU core, $RAM_GB GB, $DISCO_GB GB, arm64 con Rosetta)"
  limactl start --name="$VM" --vm-type=vz --rosetta \
    --cpus="$CPU" --memory="$RAM_GB" --disk="$DISCO_GB" --tty=false \
    template://ubuntu-24.04
elif [ "$(limactl list "$VM" --format '{{.Status}}' 2>/dev/null || true)" != "Running" ]; then
  echo "▸ Avvio la VM $VM"
  limactl start "$VM" --tty=false
fi

echo "▸ Docker e i pacchetti che il CI dà per scontati sull'immagine ubuntu-24.04"
# Node, Bun, Deno e la CLI Supabase li installano le action: non vanno qui.
limactl shell "$VM" -- sudo env DEBIAN_FRONTEND=noninteractive bash -euo pipefail -c '
  apt-get update -qq
  apt-get install -y -qq docker.io git curl ca-certificates jq unzip zip xz-utils \
    python3 python3-venv postgresql-client libxml2-utils build-essential
  systemctl enable --now docker
'
# L'utente della VM non si indovina dal nome della cartella: lo dice la shell.
limactl shell "$VM" -- sudo usermod -aG docker "$(limactl shell "$VM" -- whoami)"


echo "▸ Prove"
limactl shell "$VM" -- bash -euo pipefail -c '
  sudo docker run --rm hello-world >/dev/null && echo "  docker: ok"
  . /etc/os-release && echo "  sistema: $PRETTY_NAME"
  psql --version | sed "s/^/  /"
  python3 --version | sed "s/^/  /"
  xmllint --version 2>&1 | head -1 | sed "s/^/  /"
  echo "  core: $(nproc), RAM: $(free -g | awk "/Mem:/{print \$2}") GB"
'
echo
echo "VM pronta. Il runner NON è registrato: lo fa scripts/runner/registra-runner.sh,"
echo "da lanciare solo dopo che il repository è diventato privato."
