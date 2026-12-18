import unittest

from api.scan import _normalize_result, _valid_image


class ScanApiTests(unittest.TestCase):
    def test_valid_image_signatures(self):
        self.assertTrue(_valid_image(b"\xff\xd8\xffsample", "image/jpeg"))
        self.assertTrue(_valid_image(b"\x89PNG\r\n\x1a\nsample", "image/png"))
        self.assertTrue(_valid_image(b"RIFFxxxxWEBPdata", "image/webp"))
        self.assertFalse(_valid_image(b"not an image", "image/jpeg"))

    def test_normalizes_scan_result_and_unknown_enums(self):
        result = _normalize_result({
            "productName": "  Noodle pack  ",
            "ingredients": [{
                "name": "Wheat flour",
                "purpose": "Base",
                "context": "Common ingredient",
                "evidenceSignal": "unsupported",
                "confidence": "certain",
            }],
            "allergenStatements": ["Contains wheat"],
            "unreadableNotes": [],
            "overallConfidence": "high",
        })
        self.assertEqual(result["productName"], "Noodle pack")
        self.assertEqual(result["ingredients"][0]["evidenceSignal"], "limited")
        self.assertEqual(result["ingredients"][0]["confidence"], "low")
        self.assertEqual(result["allergenStatements"], ["Contains wheat"])

    def test_rejects_scan_without_readable_ingredients(self):
        with self.assertRaisesRegex(ValueError, "No readable ingredient list"):
            _normalize_result({"productName": "Snack", "ingredients": []})


if __name__ == "__main__":
    unittest.main()
