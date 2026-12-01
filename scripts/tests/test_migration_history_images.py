import subprocess
import unittest
from unittest.mock import Mock
from scripts.migration_history_images import pull_image


class PublicImageDownloads(unittest.TestCase):
    def test_transient_registry_error_recovers_without_leaking_output(self):
        fail = subprocess.CalledProcessError(1, ['docker'], stderr='private-do-not-print')
        run, sleep = Mock(side_effect=[fail, fail, 'image-ready']), Mock()
        self.assertEqual(pull_image('official-image', run, sleep), 'image-ready')
        self.assertEqual(run.call_count, 3)
        self.assertEqual([c.args[0] for c in sleep.call_args_list], [5, 15])

    def test_permanent_failure_is_bounded_and_still_fails_the_gate(self):
        fail = subprocess.CalledProcessError(1, ['docker'], stderr='private-do-not-print')
        run, sleep = Mock(side_effect=fail), Mock()
        with self.assertRaises(subprocess.CalledProcessError):
            pull_image('official-image', run, sleep)
        self.assertEqual(run.call_count, 4)
        self.assertEqual(sleep.call_count, 3)
        for call in run.call_args_list:
            self.assertEqual(call.args, (['docker', 'pull', 'official-image'],))
            self.assertEqual(call.kwargs['timeout'], 180)

    def test_timeout_can_recover_but_other_errors_are_not_retried(self):
        run, sleep = Mock(side_effect=[subprocess.TimeoutExpired(['docker'], 180), 'ready']), Mock()
        self.assertEqual(pull_image('official-image', run, sleep), 'ready')
        run = Mock(side_effect=FileNotFoundError('docker unavailable'))
        with self.assertRaises(FileNotFoundError):
            pull_image('official-image', run, sleep)
        self.assertEqual(run.call_count, 1)
