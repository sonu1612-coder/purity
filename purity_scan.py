"""Reusable Python services for label scans. Uploaded images are never persisted."""
from __future__ import annotations

import base64
import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

# Offline OCR support: Tesseract preferred, Gemini as fallback
HAS_TESSERACT = False
HAS_GEMINI = False

try:
    import pytesseract
    from PIL import Image
    HAS_TESSERACT = True
except ImportError:
    pass

try:
    import openai
    HAS_GEMINI = True
except ImportError:
    pass

MAX_IMAGE_BYTES = 4 * 1024 * 1024
MAX_SCANS_PER_HOUR = 8
_rate_limits: dict[str, tuple[int, float]] = {}


def _rate_limit(ip: str) -> bool:
    now = time.time()
    count, expires = _rate_limits.get(ip, (0, now + 3600))
    if expires <= now:
        count, expires = 0, now + 3600
    if count >= MAX_SCANS_PER_HOUR:
        return False
    _rate_limits[ip] = (count + 1, expires)
    if len(_rate_limits) > 1000:
        for key, (_, expiry) in list(_rate_limits.items()):
            if expiry <= now:
                _rate_limits.pop(key, None)
    return True


def _valid_image(data: bytes, mime: str) -> bool:
    if mime == "image/jpeg":
        return data.startswith(b"\xff\xd8\xff")
    if mime == "image/png":
        return data.startswith(b"\x89PNG\r\n\x1a\n")
    if mime == "image/webp":
        return len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    return False


def _safe_text(value: Any, limit: int, fallback: str = "") -> str:
    return value.strip()[:limit] if isinstance(value, str) and value.strip() else fallback


def _normalize_result(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict):
        raise ValueError("The label reader returned an invalid result.")
    allowed_signals = {"mixed", "emerging", "limited", "no-specific-signal"}
    allowed_confidence = {"low", "medium", "high"}
    ingredients = []
    for item in (raw.get("ingredients") if isinstance(raw.get("ingredients"), list) else [])[:24]:
        if not isinstance(item, dict):
            continue
        name = _safe_text(item.get("name"), 120)
        if not name:
            continue
        signal = _safe_text(item.get("evidenceSignal"), 32, "limited")
        confidence = _safe_text(item.get("confidence"), 16, "low")
        ingredients.append({
            "name": name,
            "purpose": _safe_text(item.get("purpose"), 240, "Purpose not identified from the label."),
            "context": _safe_text(item.get("context"), 360, "Evidence context is limited; verify with linked sources."),
            "evidenceSignal": signal if signal in allowed_signals else "limited",
            "confidence": confidence if confidence in allowed_confidence else "low",
        })
    if not ingredients:
        raise ValueError("No readable ingredient list was found. Try a closer, sharper photo of the ingredients panel.")
    overall = _safe_text(raw.get("overallConfidence"), 16, "low")
    return {
        "productName": _safe_text(raw.get("productName"), 140, "Product label"),
        "ingredients": ingredients,
        "allergenStatements": [_safe_text(x, 120) for x in raw.get("allergenStatements", [])[:12] if isinstance(x, str) and x.strip()] if isinstance(raw.get("allergenStatements"), list) else [],
        "unreadableNotes": [_safe_text(x, 180) for x in raw.get("unreadableNotes", [])[:6] if isinstance(x, str) and x.strip()] if isinstance(raw.get("unreadableNotes"), list) else [],
        "overallConfidence": overall if overall in allowed_confidence else "low",
    }


def _call_vision(image_data: bytes, mime: str) -> dict[str, Any]:
    """Try Tesseract OCR first (offline, no API key needed), then Gemini fallback."""
    
    # Step 1: Try Tesseract OCR (offline, no API key needed)
    if HAS_TESSERACT:
        try:
            import io
            from PIL import Image  # type: ignore
            
            img = Image.open(io.BytesIO(image_data))
            raw_ocr = pytesseract.image_to_string(img)
            cleaned = re.sub(r"\s+", " ", raw_ocr).strip()
            
            # Extract ingredients text from OCR output
            m = re.search(r"ingredients?\s*[:\-]?\s*(.+)", cleaned, flags=re.IGNORECASE)
            ingredients_text = m.group(1) if m else cleaned
            
            # Build result in expected format
            result = {
                "productName": "Scanned product",
                "ingredientsText": ingredients_text,
                "allergenStatements": [],
                "unreadableNotes": [] if ingredients_text else ["No text detected by OCR."],
                "overallConfidence": "medium" if ingredients_text else "low",
            }
            
            # If we got reasonable ingredient text, return success
            if ingredients_text and len(ingredients_text) > 2:
                return result
            # Otherwise fall through to Gemini for better quality
        except Exception:
            pass  # Fall through to Gemini if Tesseract fails
    
    # Step 2: Gemini fallback (requires OPENAI_API_KEY)
    if HAS_GEMINI:
        api_key = os.getenv("OPENAI_API_KEY")
        if not api_key:
            raise RuntimeError("OPENAI_API_KEY not set and Tesseract not available. Install pytesseract for offline mode, or set OPENAI_API_KEY for Gemini vision.")
        
        base_url = (os.getenv("OPENAI_BASE_URL") or "https://api.openai.com/v1").rstrip("/")
        if not base_url.endswith("/v1"):
            base_url += "/v1"
        model = os.getenv("PURITY_VISION_MODEL", "gpt-4o-mini")
        b64 = base64.b64encode(image_data).decode("ascii")
        prompt = (
            "Read this packaged-food label carefully. Return ONLY one JSON object with keys: "
            "productName (string), ingredientsText (string, comma-separated ingredients), "
            "allergenStatements (list of strings), unreadableNotes (list of strings), "
            "overallConfidence ('low'|'medium'|'high')."
        )
        payload = json.dumps(
            {
                "contents": [
                    {
                        "parts": [
                            {"text": prompt},
                            {"inline_data": {"mime_type": mime, "data": b64}},
                        ]
                    }
                ]
            }
        ).encode("utf-8")
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
        req = urllib.request.Request(url, data=payload, headers={"Content-Type": "application/json"}, method="POST")
        with urllib.request.urlopen(req, timeout=30) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        text = (
            data.get("candidates", [{}])[0]
            .get("content", {})
            .get("parts", [{}])[0]
            .get("text", "")
        )
        cleaned = re.sub(r"^\s*```(?:json)?\s*|\s*```\s*$", "", text, flags=re.IGNORECASE).strip()
        start, end = cleaned.find("{"), cleaned.rfind("}")
        if start >= 0 and end > start:
            return json.loads(cleaned[start : end + 1])
        raise RuntimeError("The label reader returned an unreadable result.")
    
    # Step 3: No backend available
    raise RuntimeError(
        "No vision backend available. "
        "Install pytesseract for offline OCR: `pip install pytesseract pillow`, "
        "or set OPENAI_API_KEY for Gemini vision."
    )


def _pubmed(ingredients: list[str]) -> list[dict[str, Any]]:
    terms = " OR ".join(f'"{name[:80]}"[Title/Abstract]' for name in ingredients[:6])
    if not terms:
        return []
    query = f"({terms}) AND (food[Title/Abstract] OR dietary[Title/Abstract] OR additive[Title/Abstract] OR safety[Title/Abstract])"
    params = urllib.parse.urlencode({"db": "pubmed", "term": query, "retmax": 5, "retmode": "json", "sort": "pub+date", "datetype": "pdat", "reldate": 1825, "tool": "Purity"})
    with urllib.request.urlopen(f"https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?{params}", timeout=10) as response:
        ids = json.loads(response.read()).get("esearchresult", {}).get("idlist", [])[:5]
    if not ids:
        return []
    params = urllib.parse.urlencode({"db": "pubmed", "id": ",".join(ids), "retmode": "json", "tool": "Purity"})
    with urllib.request.urlopen(f"https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?{params}", timeout=10) as response:
        entries = json.loads(response.read()).get("result", {})
    records = []
    for pmid in ids:
        entry = entries.get(pmid, {})
        if not entry:
            continue
        authors = ", ".join(a.get("name", "") for a in entry.get("authors", [])[:2] if isinstance(a, dict) and a.get("name"))
        records.append({"id": f"pubmed-{pmid}", "kind": "research", "publisher": entry.get("fulljournalname") or "PubMed", "title": re.sub(r"<[^>]*>", "", entry.get("title", "PubMed article"))[:240], "summary": f"Recent indexed research by {authors}. Review the article for its methods, population, and limitations." if authors else "Recent indexed research. Review the article for its methods, population, and limitations.", "date": entry.get("pubdate", "Date not supplied"), "url": f"https://pubmed.ncbi.nlm.nih.gov/{pmid}/"})
    return records


def _recalls(product_name: str) -> list[dict[str, Any]]:
    clean = re.sub(r"[^\w\s-]", " ", product_name, flags=re.UNICODE).strip()[:100]
    if len(clean) < 3:
        return []
    params = urllib.parse.urlencode({"search": f'product_description:"{clean}"', "sort": "report_date:desc", "limit": 3})
    url = f"https://api.fda.gov/food/enforcement.json?{params}"
    try:
        with urllib.request.urlopen(url, timeout=10) as response:
            results = json.loads(response.read()).get("results", [])
    except urllib.error.HTTPError as exc:
        if exc.code == 404:
            return []
        raise
    records = []
    for index, item in enumerate(results[:3]):
        description = item.get("product_description", "Food product recall")
        firm = item.get("recalling_firm", "FDA enforcement record")
        reason = item.get("reason_for_recall", "Recall reason not supplied")
        number = item.get("recall_number", str(index + 1))
        records.append({"id": f"fda-{number}", "kind": "recall", "publisher": "U.S. FDA · openFDA", "title": f"{firm}: {description}"[:240], "summary": f"{reason[:420]} · {item.get('classification', 'Classification not supplied')}", "date": item.get("report_date", "Date not supplied"), "url": url, "tag": item.get("classification", "")})
    return records
