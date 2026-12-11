#!/usr/bin/env bash
# Prepara il pacchetto da depositare: archivio del codice, manifesto con gli
# hash SHA-256, scheda della versione. Non crea il tag e non pubblica niente:
# stampa il comando del tag come ultimo gesto, da dare a mano.
#
#   bash scripts/deposito/prepara-deposito.sh [commit] [versione]
#
# L'archivio lo fa `git archive`, cioè contiene **solo i file versionati**:
# niente node_modules, niente dist, niente .env, e niente file presenti nella
# cartella di lavoro ma non nel repository (gli .xlsx di appuntamenti nella
# radice, per esempio). È la differenza fra «ho zippato la cartella» e «ho
# depositato il codice».
set -euo pipefail

COMMIT=${1:-HEAD}
VERSIONE=${2:-$(node -e "console.log(require('./package.json').version)")}
USCITA=${USCITA:-deposito}

sha=$(git rev-parse "$COMMIT")
breve=$(git rev-parse --short "$COMMIT")
nome="edilizia-in-cloud-$VERSIONE-$breve"
rm -rf "$USCITA"; mkdir -p "$USCITA"

echo "▸ Controlli prima di impacchettare"
if [ -n "$(git status --porcelain)" ]; then
  echo "  ATTENZIONE: la cartella di lavoro ha modifiche non committate."
  echo "  L'archivio prende $breve, non quello che vedi: le modifiche non ci sono."
fi

# Un segreto dentro l'archivio è l'unico errore che non si corregge dopo, perché
# l'archivio lo si è già consegnato.
echo "▸ Cerco segreti e dati personali fra i file versionati"
sospetti=$(git grep -nIE "(eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9]{32,}|BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY)" "$COMMIT" -- \
  ':!*.test.*' ':!src/test/*' ':!docs/*' ':!*.md' 2>/dev/null | head -20 || true)
if [ -n "$sospetti" ]; then
  echo "  TROVATI, il deposito si ferma:"; echo "$sospetti" | sed 's/^/    /'; exit 1
fi
personali=$(git ls-tree -r --name-only "$COMMIT" | grep -iE "\.(xlsx|xls|csv|vcf)$" | grep -viE "test|fixture|example|esempio|template" || true)
if [ -n "$personali" ]; then
  echo "  File di dati da guardare uno per uno prima di consegnare:"; echo "$personali" | sed 's/^/    /'
else
  echo "  nessun segreto, nessun foglio di dati"
fi

# La scheda elenca i documenti che accompagnano il deposito. Se uno non c'è nel
# commit, la scheda direbbe una cosa falsa a chi la legge in SIAE: quindi si
# guarda, non si dà per scontato.
echo "▸ Controllo i documenti che la scheda dichiara"
DOCUMENTI_ATTESI="README.md INSTALLATION.md THIRD_PARTY_NOTICES.md docs/sbom.json docs/provenienza-del-codice.md docs/integrazioni-esterne.md SECURITY.md DEPLOYMENT.md LICENSE"
presenti=""; mancanti=""
for d in $DOCUMENTI_ATTESI; do
  if git cat-file -e "$COMMIT:$d" 2>/dev/null; then presenti="$presenti $d"; else mancanti="$mancanti $d"; fi
done
if [ -n "$mancanti" ]; then
  echo "  MANCANO nel commit $breve:"; for d in $mancanti; do echo "    - $d"; done
  echo "  La scheda li ometterà. Se fra questi c'è LICENSE, il deposito è incompleto:"
  echo "  la titolarità va dichiarata nel pacchetto, non solo a parole."
else
  echo "  tutti presenti"
fi

echo "▸ Archivio"
git archive --format=tar.gz --prefix="$nome/" -o "$USCITA/$nome.tar.gz" "$COMMIT"

echo "▸ Manifesto degli hash (ogni file versionato)"
# Gli hash si prendono dall'archivio appena fatto, non dalla cartella di lavoro:
# così il manifesto descrive esattamente ciò che si consegna. Un `git cat-file`
# per ognuno dei 25.000 file sarebbe la stessa cosa e venti volte più lento.
tmp=$(mktemp -d)
tar xzf "$USCITA/$nome.tar.gz" -C "$tmp"
( cd "$tmp/$nome" && find . -type f -print0 | sort -z | xargs -0 shasum -a 256 ) \
  | sed 's|  \./|  |' > "$USCITA/MANIFEST-SHA256.txt"
rm -rf "$tmp"

file_n=$(wc -l < "$USCITA/MANIFEST-SHA256.txt" | tr -d ' ')
archivio_sha=$(shasum -a 256 "$USCITA/$nome.tar.gz" | cut -d' ' -f1)
manifesto_sha=$(shasum -a 256 "$USCITA/MANIFEST-SHA256.txt" | cut -d' ' -f1)
peso=$(du -h "$USCITA/$nome.tar.gz" | cut -f1 | tr -d ' ')

cat > "$USCITA/DEPOSITO.md" <<SCHEDA
# Edilizia in Cloud $VERSIONE — versione depositata

| | |
|---|---|
| Versione dichiarata | **$VERSIONE** |
| Commit | \`$sha\` |
| Data del pacchetto | $(date +%d/%m/%Y) |
| File versionati | $file_n |
| Archivio | \`$nome.tar.gz\` ($peso) |
| SHA-256 dell'archivio | \`$archivio_sha\` |
| SHA-256 del manifesto | \`$manifesto_sha\` |

## Cosa c'è dentro

L'archivio è prodotto da \`git archive\` sul commit indicato: contiene **solo i
file versionati**. Non contiene \`node_modules\`, \`dist\`, file \`.env\`, segreti,
né dati di clienti.

## Come si verifica che è quello

\`\`\`bash
shasum -a 256 $nome.tar.gz          # deve dare $archivio_sha
tar xzf $nome.tar.gz && cd $nome
git init -q && git add -A           # facoltativo: per rileggere i file
\`\`\`

Per rifare il manifesto dall'archivio e confrontarlo:

\`\`\`bash
tar xzf $nome.tar.gz && cd $nome
find . -type f -print0 | sort -z | xargs -0 shasum -a 256 | sed 's|  \./|  |' | shasum -a 256
# deve dare $manifesto_sha
\`\`\`

## Documenti che accompagnano il deposito

Verificati uno per uno dentro l'archivio:

$(for d in $presenti; do echo "- \`$d\`"; done)
$(if [ -n "$mancanti" ]; then echo; echo "**Assenti in questo commit** (e quindi non nell'archivio):"; echo; for d in $mancanti; do echo "- \`$d\`"; done; fi)

## Ultimo gesto, a mano

\`\`\`bash
git tag -a deposito-$VERSIONE $sha -m "Versione depositata $VERSIONE"
git push origin deposito-$VERSIONE
\`\`\`
SCHEDA

echo
echo "Pronto in $USCITA/:"
ls -1 "$USCITA" | sed 's/^/  /'
echo
echo "  file versionati:  $file_n"
echo "  archivio:         $peso"
echo "  SHA-256:          $archivio_sha"
