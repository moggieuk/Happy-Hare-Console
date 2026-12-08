# Happy Hare Console
# Tests: next release version
#
# Copyright (C) 2022-2026  moggieuk#6538 (discord)
#                          moggieuk@hotmail.com
#
# Goal: Tests for the version a release is given: .github/scripts/next-version.sh
#
# (\_/)
# ( *,*)
# (")_(") Happy Hare Ready
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#

import subprocess
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[2] / ".github" / "scripts" / "next-version.sh"


def version(kind, *tags):
    return subprocess.run(["/bin/sh", str(SCRIPT), kind], input="\n".join(tags) + "\n", text=True,
                          capture_output=True, check=True).stdout.strip()


class TestNextVersion(unittest.TestCase):
    def test_a_pre_release_counts_on_from_the_last_of_the_next_patch(self):
        self.assertEqual(version("beta"), "v0.0.1-beta.1")
        self.assertEqual(version("beta", "v1.0.9", "v1.0.10", "v1.0.11-beta.1", "v1.0.11-beta.12", "v1.0.10-beta.40"),
                         "v1.0.11-beta.13")

    def test_a_stable_release_raises_the_part_asked_for(self):
        tags = ("v1.2.3", "v1.2.4-beta.2", "v3-final")
        self.assertEqual([version(kind, *tags) for kind in ("patch", "minor", "major")], ["v1.2.4", "v1.3.0", "v2.0.0"])
        self.assertEqual(version("major"), "v1.0.0")


if __name__ == "__main__":
    unittest.main()
