"""Bounded retries for public image downloads; never emit command output.

La stessa immagine sta su tre depositi pubblici. public.ecr.aws conta gli scaricamenti
per indirizzo e i computer di GitHub condividono il loro con tutti: il 24/12/2026 ha
fermato tre ricostruzioni su main con "toomanyrequests: Data limit exceeded".
"""
import json
import re
import subprocess
import time

REGISTRIES = ('public.ecr.aws', 'ghcr.io', 'docker.io')
WAITS = (5, 15, 30)
# Docker 28 scrive "toomanyrequests", Docker 29 a volte solo la frase del deposito.
LIMIT = re.compile(r'too\s*many\s*requests|(?:rate|data) (?:limit|exceed)|retry-after|\b429\b', re.IGNORECASE)


def say(text):
    print(text, flush=True)


def download(image, run, sleep):
    for wait in (*WAITS, None):
        try:
            return run(['docker', 'pull', '--quiet', image], timeout=180)
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
            if wait is None:
                raise
            sleep(wait)


def verified(image, digest, run):
    """False se l'immagine non c'è; se c'è con un'altra impronta il controllo si ferma."""
    try:
        found = run(['docker', 'image', 'inspect', '--format', '{{json .RepoDigests}}', image]).stdout
    except subprocess.CalledProcessError:
        return False
    digests = sorted({reference.rpartition('@')[2] for reference in json.loads(found) or []})
    if digest not in digests:
        raise RuntimeError(f"Immagine {image}: impronta diversa. Attesa {digest}, trovata {', '.join(digests) or 'nessuna'}.")
    return True


def pull_image(image, digest, run, sleep=time.sleep, log=say):
    """Fa trovare `image` su questo computer, da qualunque deposito arrivi, e dice da quale.

    Si cambia deposito solo quando quello prima rifiuta per il limite: ogni altro errore
    emerge come sempre. Si scarica per versione e poi si confronta l'impronta: chi cambia
    una e dimentica l'altra viene fermato, invece di usare l'immagine vecchia col nome nuovo.
    """
    if verified(image, digest, run):
        log(f'Immagine {image}: già su questo computer, impronta verificata.')
        return 'questo computer'
    for registry in REGISTRIES:
        copy = registry + '/' + image.partition('/')[2]
        try:
            download(copy, run, sleep)
        except subprocess.CalledProcessError as error:
            if not LIMIT.search(error.stderr or ''):
                raise
            log(f"{registry} rifiuta l'immagine per il limite di scaricamento, dopo {len(WAITS) + 1} tentativi.")
            continue
        # Chi usa l'immagine la cerca col nome di public.ecr.aws, anche con --pull=never:
        # quel nome lo prende solo una copia già verificata.
        if copy != image and verified(copy, digest, run):
            run(['docker', 'tag', copy, image])
        if not verified(image, digest, run):
            raise RuntimeError(f'Immagine {image}: non si trova dopo lo scaricamento da {registry}.')
        log(f'Immagine {image}: arrivata da {registry}, impronta verificata.')
        return registry
    raise RuntimeError(f"Immagine {image} non scaricata: {', '.join(REGISTRIES)} la rifiutano per il limite di scaricamento.")
