"""Ordering tests using only synthetic migration files in a temporary Git repository."""
from pathlib import Path
import subprocess
import tempfile
import unittest

from migration_history_order import upgrade_order


class UpgradeOrderTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.folder = self.root / "supabase/migrations"
        self.folder.mkdir(parents=True)
        self.base = self.folder / "20291215000000_base.sql"
        self.base.write_text("SELECT 1;")

        def git(*args):
            return subprocess.check_output(["git", *args], cwd=self.root, text=True).strip()

        git("init", "--quiet")
        git("add", "--", str(self.base))
        git("-c", "user.name=Offline", "-c", "user.email=offline@example.test",
            "-c", "commit.gpgsign=false", "commit", "-qm", "Synthetic baseline")
        self.ref = git("rev-parse", "HEAD")
        self.earlier = self.folder / "20290911000000_permissions.sql"
        self.earlier.write_text("SELECT 2;")
        self.later = self.folder / "20291224000000_alignment.sql"
        self.later.write_text("SELECT 3;")

    def order(self):
        return upgrade_order(self.root, list(self.folder.glob("*.sql")), self.ref)

    def test_includes_earlier_and_later_files_once_after_baseline(self):
        self.assertEqual(self.order(), ([self.base, self.earlier, self.later], 1))

    def test_modified_base_is_rejected(self):
        self.base.write_text("SELECT 4;")
        with self.assertRaises(subprocess.CalledProcessError):
            self.order()

    def test_renamed_base_is_rejected(self):
        self.base.rename(self.folder / "renamed.sql")
        with self.assertRaises(ValueError):
            self.order()

    def test_moving_reference_is_rejected(self):
        self.ref = "HEAD"
        with self.assertRaises(ValueError):
            self.order()
