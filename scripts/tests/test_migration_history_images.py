import ast
import json
from pathlib import Path
import subprocess
from types import SimpleNamespace
import unittest
from scripts.migration_history_images import pull_image

IMAGE = 'public.ecr.aws/supabase/postgres:17'
GHCR = 'ghcr.io/supabase/postgres:17'
HUB = 'docker.io/supabase/postgres:17'
DIGEST = 'sha256:' + 'a' * 64
OTHER = 'sha256:' + 'b' * 64
LIMIT = 'Error response from daemon: toomanyrequests: Data limit exceeded'
# Come le scrivono Docker 28 (la prima) e Docker 29 (le altre), secondo il deposito e il punto del rifiuto.
LIMITS = [
    LIMIT,
    'error from registry: Data limit exceeded',
    'error from registry: Rate exceeded',
    'error from registry: You have reached your unauthenticated pull rate limit. https://www.docker.com/increase-rate-limit',
    'error from registry: retry-after: 96.526µs, allowed: 44000/minute',
    'unexpected status from HEAD request to https://public.ecr.aws/v2/supabase/postgres/manifests/17: 429 Too Many Requests',
]
FAILURE = 'private-do-not-print'


class FakeDocker:
    """Tre depositi e un magazzino locale. Ogni deposito risponde un'impronta (scaricata) o un errore;
    l'ultima risposta dell'elenco vale anche per i tentativi dopo."""

    def __init__(self, ecr=(DIGEST,), ghcr=(DIGEST,), hub=(DIGEST,), local=None):
        self.replies = {'public.ecr.aws': list(ecr), 'ghcr.io': list(ghcr), 'docker.io': list(hub)}
        self.local = dict(local or {})
        self.pulls, self.sleeps, self.lines = [], [], []

    def run(self, args, timeout=None):
        if args[1:3] == ['image', 'inspect']:
            if args[-1] not in self.local:
                raise subprocess.CalledProcessError(1, args, stderr=FAILURE)
            return SimpleNamespace(stdout=json.dumps(['repository@' + self.local[args[-1]]]))
        if args[1] == 'tag':
            self.local[args[3]] = self.local[args[2]]
            return SimpleNamespace(stdout='')
        assert args[:3] == ['docker', 'pull', '--quiet'] and timeout == 180, args
        self.pulls.append(args[3])
        replies = self.replies[args[3].split('/')[0]]
        reply = replies.pop(0) if len(replies) > 1 else replies[0]
        if isinstance(reply, Exception):
            raise reply
        if not reply.startswith('sha256:'):
            raise subprocess.CalledProcessError(1, args, stderr=reply)
        self.local[args[3]] = reply
        return SimpleNamespace(stdout=args[3])

    def pull(self):
        return pull_image(IMAGE, DIGEST, self.run, self.sleeps.append, self.lines.append)


class PublicImageDownloads(unittest.TestCase):
    def test_first_registry_is_enough(self):
        docker = FakeDocker()
        self.assertEqual(docker.pull(), 'public.ecr.aws')
        self.assertEqual((docker.pulls, docker.sleeps), ([IMAGE], []))
        self.assertEqual(docker.lines, [f'Immagine {IMAGE}: arrivata da public.ecr.aws, impronta verificata.'])

    def test_transient_registry_error_recovers_without_leaking_output(self):
        docker = FakeDocker(ecr=(FAILURE, LIMIT, DIGEST))
        self.assertEqual(docker.pull(), 'public.ecr.aws')
        self.assertEqual((docker.pulls, docker.sleeps), ([IMAGE] * 3, [5, 15]))
        self.assertNotIn(FAILURE, ' '.join(docker.lines))

    def test_other_permanent_failure_is_bounded_and_never_changes_registry(self):
        docker = FakeDocker(ecr=(FAILURE,))
        with self.assertRaises(subprocess.CalledProcessError):
            docker.pull()
        self.assertEqual((docker.pulls, docker.sleeps), ([IMAGE] * 4, [5, 15, 30]))
        self.assertEqual((docker.lines, docker.local), ([], {}))

    def test_timeout_can_recover_but_other_errors_are_not_retried(self):
        docker = FakeDocker(ecr=(subprocess.TimeoutExpired(['docker'], 180), DIGEST))
        self.assertEqual(docker.pull(), 'public.ecr.aws')
        docker = FakeDocker(ecr=(FileNotFoundError('docker unavailable'),))
        with self.assertRaises(FileNotFoundError):
            docker.pull()
        self.assertEqual(docker.pulls, [IMAGE])

    def test_limit_moves_to_the_second_registry_and_keeps_the_original_name(self):
        docker = FakeDocker(ecr=(LIMIT,))
        self.assertEqual(docker.pull(), 'ghcr.io')
        self.assertEqual((docker.pulls, docker.sleeps), ([IMAGE] * 4 + [GHCR], [5, 15, 30]))
        self.assertEqual(docker.local[IMAGE], DIGEST)
        self.assertEqual(docker.lines, [
            "public.ecr.aws rifiuta l'immagine per il limite di scaricamento, dopo 4 tentativi.",
            f'Immagine {IMAGE}: arrivata da ghcr.io, impronta verificata.',
        ])

    def test_every_way_of_writing_the_limit_is_recognized(self):
        for text in LIMITS:
            with self.subTest(text=text):
                self.assertEqual(FakeDocker(ecr=(text,)).pull(), 'ghcr.io')

    def test_two_refusals_reach_the_third_registry(self):
        docker = FakeDocker(ecr=(LIMIT,), ghcr=(LIMIT,))
        self.assertEqual(docker.pull(), 'docker.io')
        self.assertEqual(docker.pulls, [IMAGE] * 4 + [GHCR] * 4 + [HUB])
        self.assertEqual(docker.local[IMAGE], DIGEST)

    def test_all_three_refusals_fail_with_the_reason(self):
        docker = FakeDocker(ecr=(LIMIT,), ghcr=(LIMIT,), hub=(LIMIT,))
        with self.assertRaisesRegex(RuntimeError, 'public.ecr.aws, ghcr.io, docker.io la rifiutano per il limite'):
            docker.pull()
        self.assertEqual((len(docker.pulls), len(docker.lines), docker.local), (12, 3, {}))

    def test_other_failure_of_the_second_registry_stops_there(self):
        docker = FakeDocker(ecr=(LIMIT,), ghcr=(FAILURE,))
        with self.assertRaises(subprocess.CalledProcessError):
            docker.pull()
        self.assertNotIn(HUB, docker.pulls)

    def test_different_digest_stops_wherever_the_image_comes_from(self):
        for docker, pulls in [
            (FakeDocker(local={IMAGE: OTHER}), []),
            (FakeDocker(ecr=(OTHER,)), [IMAGE]),
            (FakeDocker(ecr=(LIMIT,), ghcr=(OTHER,)), [IMAGE] * 4 + [GHCR]),
        ]:
            with self.subTest(pulls=pulls):
                with self.assertRaisesRegex(RuntimeError, f'impronta diversa. Attesa {DIGEST}, trovata {OTHER}'):
                    docker.pull()
                self.assertEqual(docker.pulls, pulls)
                self.assertNotEqual(docker.local.get(IMAGE), DIGEST)
        # Una copia sbagliata non deve mai prendere il nome originale.
        self.assertNotIn(IMAGE, docker.local)

    def test_verified_local_image_is_not_downloaded_again(self):
        docker = FakeDocker(local={IMAGE: DIGEST})
        self.assertEqual(docker.pull(), 'questo computer')
        self.assertEqual(docker.pulls, [])

    def test_replay_downloads_nothing_outside_the_pinned_list(self):
        source = ast.parse((Path(__file__).resolve().parents[1] / 'test-migration-history.py').read_text())
        names = {node.targets[0].id: node.value for node in source.body
                 if isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name)}
        used = {name for name, value in names.items()
                if isinstance(value, ast.Constant) and str(value.value).startswith('public.ecr.aws/')}
        pinned = {key.id: value.value for key, value in zip(names['DIGESTS'].keys, names['DIGESTS'].values)}
        self.assertEqual(set(pinned), used)
        for digest in pinned.values():
            self.assertRegex(digest, r'^sha256:[0-9a-f]{64}$')
