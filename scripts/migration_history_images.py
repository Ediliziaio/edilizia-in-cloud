"""Bounded retries for public image downloads; never emit command output."""
import subprocess
import time


def pull_image(image, run, sleep=time.sleep):
    for attempt, delay in enumerate((5, 15, 30, 0)):
        try:
            return run(['docker', 'pull', image], timeout=180)
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
            if attempt == 3:
                raise
            sleep(delay)
