import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

import app as purity_app
from purity_scan import _rate_limits


class BrowserAppTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(purity_app.app)

    def setUp(self):
        _rate_limits.clear()

    def test_all_browser_pages_render_with_navigation(self):
        for path, marker in [
            ("/", "Know what’s"),
            ("/scan", "Let’s read the label"),
            ("/history", "Your scan history"),
            ("/profile", "Your personal context"),
        ]:
            with self.subTest(path=path):
                response = self.client.get(path)
                self.assertEqual(response.status_code, 200)
                self.assertIn(marker, response.text)
                self.assertIn('/static/app.css', response.text)
                self.assertIn('mobile-nav', response.text)

    def test_health_and_api_validation_are_json(self):
        health = self.client.get('/api/scan')
        self.assertEqual(health.status_code, 200)
        self.assertEqual(health.json()['runtime'], 'python')
        invalid = self.client.post('/api/scan', json={'imageBase64': 'not-base64', 'mimeType': 'image/jpeg'})
        self.assertEqual(invalid.status_code, 400)
        self.assertEqual(invalid.headers['content-type'].split(';')[0], 'application/json')
        self.assertIn('error', invalid.json())

    def test_invalid_form_image_renders_safe_error(self):
        response = self.client.post('/scan', files={'photo': ('bad.jpg', b'not an image', 'image/jpeg')})
        self.assertEqual(response.status_code, 200)
        self.assertIn('not a valid JPEG', response.text)

    @patch('app._recalls', return_value=[])
    @patch('app._pubmed', return_value=[])
    @patch('app._call_vision', return_value={
        'productName': 'Sample snack',
        'ingredients': [{'name': 'Oats', 'purpose': 'Grain', 'context': 'Common grain ingredient.', 'evidenceSignal': 'limited', 'confidence': 'high'}],
        'allergenStatements': [], 'unreadableNotes': [], 'overallConfidence': 'high',
    })
    def test_valid_scan_renders_results_without_persisting_image(self, _vision, _pubmed, _recalls):
        image = b'\xff\xd8\xff' + b'x' * 40
        response = self.client.post('/scan', files={'photo': ('label.jpg', image, 'image/jpeg')})
        self.assertEqual(response.status_code, 200)
        self.assertIn('Sample snack', response.text)
        self.assertIn('Ingredients', response.text)
        self.assertIn('scan-result-data', response.text)
        self.assertNotIn('label.jpg', response.text)

    @patch('app._recalls', return_value=[])
    @patch('app._pubmed', return_value=[])
    @patch('app._call_vision', return_value={
        'productName': 'API sample',
        'ingredients': [{'name': 'Rice', 'purpose': 'Grain', 'context': 'Common grain.', 'evidenceSignal': 'limited', 'confidence': 'medium'}],
        'allergenStatements': [], 'unreadableNotes': [], 'overallConfidence': 'medium',
    })
    def test_valid_json_api_scan_returns_contract(self, _vision, _pubmed, _recalls):
        import base64
        response = self.client.post('/api/scan', json={'imageBase64': base64.b64encode(b'\xff\xd8\xffimage').decode(), 'mimeType': 'image/jpeg'})
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['productName'], 'API sample')
        self.assertIn('sourceStatus', data)
        self.assertIn('scannedAt', data)


if __name__ == '__main__':
    unittest.main()
