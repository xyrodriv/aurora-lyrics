import unittest
from io import BytesIO
from zipfile import ZipFile
from scripts.prepare_release import release_info, verify_archive, ROOT
import json


class ReleaseTest(unittest.TestCase):
    def setUp(self):
        self.manifest = json.loads((ROOT / "manifest.json").read_bytes())
        self.version = self.manifest["version"]
        self.entry = dict(version=self.version, title="New release", date="2026-12-15",
                          features=["**Stage**\nNew controls"], improvements=[], fixes=["Playback"])

    def test_stable_notes(self):
        tag, notes = release_info(self.manifest, self.entry, "stable", "1")
        self.assertEqual(tag, "v" + self.version)
        self.assertIn("- **Stage**\n  New controls", notes)
        self.assertNotIn("Improvements", notes)
        self.assertIn("Fixes", notes)

    def test_beta_and_summary_only(self):
        entry = dict(self.entry, features=[], fixes=[], summary="Small update")
        tag, notes = release_info(self.manifest, entry, "beta", "2")
        self.assertEqual(tag, f"v{self.version}-beta.2")
        self.assertIn("Small update", notes)
        self.assertIn("Beta build", notes)

    def test_reject_invalid_metadata(self):
        for change in [dict(version="different"), dict(title=" "), dict(date="invalid"),
                       dict(features=[], fixes=[]), dict(fixes=[""]), dict(features="bad")]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                release_info(self.manifest, dict(self.entry, **change), "stable", "1")
        for number in ["0", "-1", "01", "2\nother", "../"]:
            with self.assertRaises(ValueError):
                release_info(self.manifest, self.entry, "beta", number)

    def test_missing_resources(self):
        with ZipFile(BytesIO(), "w") as archive:
            archive.writestr("manifest.json", "{}")
            with self.assertRaisesRegex(ValueError, "Missing packaged resource"):
                verify_archive(archive, self.manifest)
