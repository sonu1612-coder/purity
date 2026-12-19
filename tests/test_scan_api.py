import unittest
import json
from unittest.mock import MagicMock, patch

from purity_scan import _call_openai_vision, _call_vision, _has_tesseract_binary, _normalize_result, _valid_image


class ScanServiceTests(unittest.TestCase):
    def test_valid_image_signatures(self):
        self.assertTrue(_valid_image(b"\xff\xd8\xffsample", "image/jpeg"))
        self.assertTrue(_valid_image(b"\x89PNG\r\n\x1a\nsample", "image/png"))
        self.assertTrue(_valid_image(b"RIFFxxxxWEBPdata", "image/webp"))
        self.assertFalse(_valid_image(b"not an image", "image/jpeg"))
        self.assertFalse(_valid_image(b"sample", "image/gif"))

    def test_normalizes_scan_result_and_unknown_enums(self):
        result = _normalize_result({
            "productName": "  Noodle pack  ",
            "ingredients": [{"name": "Wheat flour", "purpose": "Base", "context": "Common ingredient", "evidenceSignal": "unsupported", "confidence": "certain"}],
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

    def test_openai_vision_parses_exact_label_fields(self):
        content = json.dumps({
            "choices": [{"message": {"content": json.dumps({
                "productName": "Chana Masala",
                "ingredients": [{"name": "Chickpeas"}, {"name": "Tomato"}],
                "allergenStatements": ["Contains soy"],
                "unreadableNotes": [],
                "overallConfidence": "high",
            })}}]
        }).encode()
        response = MagicMock()
        response.__enter__.return_value.read.return_value = content
        with patch.dict("os.environ", {"OPENAI_API_KEY": "test-key"}), patch("purity_scan.urllib.request.urlopen", return_value=response):
            result = _call_openai_vision(b"\xff\xd8\xfftest", "image/jpeg")
        self.assertEqual(result["productName"], "Chana Masala")
        self.assertEqual([item["name"] for item in result["ingredients"]], ["Chickpeas", "Tomato"])
        self.assertEqual(result["allergenStatements"], ["Contains soy"])

    def test_uses_server_vision_when_tesseract_is_unavailable(self):
        expected = {"ingredients": [{"name": "Chickpeas"}]}
        with patch("purity_scan.HAS_TESSERACT", False), patch.dict("os.environ", {"OPENAI_API_KEY": "test-key"}), patch("purity_scan._call_openai_vision", return_value=expected) as fallback:
            result = _call_vision(b"image bytes", "image/jpeg")
        self.assertEqual(result, expected)
        fallback.assert_called_once_with(b"image bytes", "image/jpeg")

    def test_tesseract_detection_uses_external_executable_lookup(self):
        with patch('purity_scan.shutil.which', return_value=None) as which:
            self.assertFalse(_has_tesseract_binary())
        which.assert_called_once_with('tesseract')
        with patch('purity_scan.shutil.which', return_value='/usr/bin/tesseract'):
            self.assertTrue(_has_tesseract_binary())

    def test_no_tesseract_or_server_key_raises_setup_error(self):
        with patch('purity_scan.HAS_TESSERACT', False), patch.dict('os.environ', {}, clear=True):
            with self.assertRaisesRegex(RuntimeError, 'install the Tesseract OCR executable'):
                _call_vision(b'image bytes', 'image/jpeg')


if __name__ == "__main__":
    unittest.main()
