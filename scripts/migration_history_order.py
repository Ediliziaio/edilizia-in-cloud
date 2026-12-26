"""Offline upgrade order. Preserve all migrations and every final contract."""
import re
import subprocess


def upgrade_order(root, migrations, revision):
    """Apply the exact baseline first, then any additional files in version order."""
    if not re.fullmatch(r"[a-f0-9]{10,40}", revision):
        raise ValueError("Expected a pinned Git commit")
    folder = "supabase/migrations"
    baseline = set(subprocess.check_output(
        ["git", "ls-tree", "-r", "--name-only", revision, "--", folder],
        cwd=root, text=True,
    ).splitlines())
    baseline = {path for path in baseline if path.endswith(".sql")}
    current = {p.relative_to(root).as_posix() for p in migrations}
    if not baseline or not baseline.issubset(current):
        raise ValueError("Missing baseline migrations")
    # Added files are expected. Edits, deletions and renames invalidate the baseline.
    subprocess.run(
        ["git", "diff", "--quiet", "--no-renames", "--diff-filter=MDTUXB",
         revision, "--", folder], cwd=root, check=True,
    )
    ordered = sorted(migrations, key=lambda p: (p.relative_to(root).as_posix() not in baseline, p.name))
    return ordered, len(baseline)
