"""Offline preview checks. Run with python3 -B mobile/android/tests/privacy_test.py."""
import re
import unittest
from pathlib import Path
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parents[1]
ANDROID = "{http://schemas.android.com/apk/res/android}"
DOMAINS = {
    "root", "file", "database", "sharedpref", "external",
    "device_root", "device_file", "device_database", "device_sharedpref",
}


class AndroidPrivacyTest(unittest.TestCase):
    def setUp(self):
        self.manifest = ElementTree.parse(ROOT / "AndroidManifest.xml").getroot()
        self.app = self.manifest.find("application")

    def test_offline_preview_and_launcher(self):
        self.assertEqual(self.manifest.get("package"), "kr.moa.preview")
        sdk = self.manifest.find("uses-sdk")
        self.assertEqual(sdk.get(ANDROID + "minSdkVersion"), "28")
        self.assertGreaterEqual(int(sdk.get(ANDROID + "targetSdkVersion")), 36)
        permissions = [e.get(ANDROID + "name") for e in self.manifest
                       if e.tag.startswith("uses-permission")]
        self.assertEqual(permissions, [])
        self.assertEqual(self.app.get(ANDROID + "usesCleartextTraffic"), "false")
        self.assertEqual(self.app.get(ANDROID + "debuggable", "false"), "false")
        exported = [(e.tag, e.get(ANDROID + "name")) for e in self.app
                    if e.get(ANDROID + "exported") == "true"]
        self.assertEqual(exported, [("activity", ".MainActivity")])

    def test_only_local_webview_features_are_exposed(self):
        package = self.manifest.get("package").replace(".", "/")
        source = (ROOT / "src" / package / "MainActivity.java").read_text(encoding="utf-8")
        exposed = re.findall(r"@JavascriptInterface\s+public\s+\w+\s+(\w+)\(", source)
        self.assertCountEqual(exposed, ["hasLocalModel", "exportVault", "copyText"])
        self.assertIn("settings.setBlockNetworkLoads(true)", source)
        self.assertIn("settings.setAllowFileAccess(false)", source)
        self.assertIn("settings.setAllowContentAccess(false)", source)
        self.assertIn("Intent.EXTRA_LOCAL_ONLY, true", source)

    def test_private_storage_excluded_from_backup_and_migration(self):
        self.assertEqual(self.app.get(ANDROID + "allowBackup"), "false")
        self.assertEqual(self.app.get(ANDROID + "fullBackupContent"), "false")
        self.assertEqual(self.app.get(ANDROID + "dataExtractionRules"), "@xml/data_extraction_rules")
        policy = ElementTree.parse(ROOT / "res/xml/data_extraction_rules.xml").getroot()
        self.assertEqual(policy.tag, "data-extraction-rules")
        for mode in ("cloud-backup", "device-transfer", "cross-platform-transfer"):
            with self.subTest(mode=mode):
                sections = policy.findall(mode)
                self.assertEqual(len(sections), 1)
                section = sections[0]
                if mode == "cross-platform-transfer":
                    self.assertEqual(section.get("platform"), "ios")
                self.assertEqual(section.findall("include"), [])
                self.assertEqual({e.get("domain") for e in section.findall("exclude")
                                  if e.get("path") == "."}, DOMAINS)


if __name__ == "__main__":
    unittest.main()
