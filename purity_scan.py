"""Reusable Python services for label scans. Uploaded images are never persisted."""
from __future__ import annotations

import io
import base64
import json
import os
import re
import shutil
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

# Prefer local OCR; use OpenAI vision only as an optional server-side fallback.
HAS_TESSERACT = False


def _has_tesseract_binary() -> bool:
    return shutil.which("tesseract") is not None

try:
    import pytesseract
    from PIL import Image, ImageEnhance, ImageFilter
    HAS_TESSERACT = _has_tesseract_binary()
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


def _call_openai_vision(image_data: bytes, mime: str) -> dict[str, Any]:
    """Transcribe a label with the server-side OpenAI API; never store the image."""
    api_key = os.environ.get("OPENAI_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("AI-assisted label reading is not configured.")
    api_base = os.environ.get("OPENAI_API_BASE", "https://api.openai.com/v1").rstrip("/")
    model = os.environ.get("OPENAI_VISION_MODEL", "gpt-4o-mini").strip() or "gpt-4o-mini"

    prompt = (
        "Transcribe only text visible on this packaged-food label. Return JSON with "
        "productName (string), ingredients (array of objects with exact name strings), "
        "allergenStatements (array of strings), unreadableNotes (array of strings), "
        "and overallConfidence (low, medium, or high). Do not infer or add ingredients. "
        "If part of the list is unclear, transcribe only what is legible and describe "
        "the uncertainty in unreadableNotes."
    )
    body = json.dumps({
        "model": model,
        "temperature": 0,
        "max_tokens": 1200,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": "You accurately transcribe food-package labels. Never guess missing label text."},
            {"role": "user", "content": [
                {"type": "text", "text": prompt},
                {"type": "image_url", "image_url": {
                    "url": f"data:{mime};base64,{base64.b64encode(image_data).decode('ascii')}",
                    "detail": "high",
                }},
            ]},
        ],
    }).encode("utf-8")
    request = urllib.request.Request(
        f"{api_base}/chat/completions",
        data=body,
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=45) as response:
            completion = json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"AI-assisted label reading failed (HTTP {exc.code}).") from exc
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise RuntimeError("AI-assisted label reading is temporarily unavailable.") from exc

    try:
        raw = json.loads(completion["choices"][0]["message"]["content"])
    except (KeyError, IndexError, TypeError, json.JSONDecodeError) as exc:
        raise RuntimeError("AI-assisted label reading returned an unusable result.") from exc
    if not isinstance(raw, dict):
        raise RuntimeError("AI-assisted label reading returned an unusable result.")

    raw_ingredients = raw.get("ingredients")
    ingredients = []
    if isinstance(raw_ingredients, list):
        for item in raw_ingredients[:24]:
            name = _safe_text(item.get("name"), 120) if isinstance(item, dict) else _safe_text(item, 120)
            if name:
                ingredients.append({"name": name})
    return {
        "productName": _safe_text(raw.get("productName"), 140, "Scanned product"),
        "ingredients": ingredients,
        "allergenStatements": [_safe_text(x, 120) for x in raw.get("allergenStatements", [])[:12] if isinstance(x, str) and x.strip()] if isinstance(raw.get("allergenStatements"), list) else [],
        "unreadableNotes": [_safe_text(x, 180) for x in raw.get("unreadableNotes", [])[:6] if isinstance(x, str) and x.strip()] if isinstance(raw.get("unreadableNotes"), list) else [],
        "overallConfidence": _safe_text(raw.get("overallConfidence"), 16, "medium"),
    }


def _call_vision(image_data: bytes, mime: str) -> dict[str, Any]:
    """Prefer local OCR; fall back to OpenAI vision when a server key is set."""
    
    if not HAS_TESSERACT:
        if os.environ.get("OPENAI_API_KEY"):
            return _call_openai_vision(image_data, mime)
        raise RuntimeError("Label reading is unavailable: install the Tesseract OCR executable or configure a server-side vision API key.")
    
    try:
        import io
        
        # Open image and preprocess for better OCR on WhatsApp images
        img = Image.open(io.BytesIO(image_data))
        
        # Convert to RGB if needed
        if img.mode != 'RGB':
            img = img.convert('RGB')
        
        # Preprocessing steps to improve OCR on low-quality WhatsApp images
        # 1. Resize if too small (scale up for better text recognition)
        width, height = img.size
        if width < 800:
            scale = 800 / width
            img = img.resize((int(width * scale), int(height * scale)), Image.LANCZOS)
        
        # 2. Enhance contrast
        enhancer = ImageEnhance.Contrast(img)
        img = enhancer.enhance(1.5)
        
        # 3. Enhance sharpness
        enhancer = ImageEnhance.Sharpness(img)
        img = enhancer.enhance(2.0)
        
        # 4. Convert to grayscale for better text detection
        img = img.convert('L')
        
        # 5. Try multiple OCR configurations for better results
        ocr_configs = [
            '--psm 6',  # Assume a single uniform block of text
            '--psm 11',  # Sparse text
            '--psm 3',   # Fully automatic page segmentation
        ]
        
        best_text = ""
        best_confidence = 0
        
        for config in ocr_configs:
            try:
                raw_ocr = pytesseract.image_to_string(img, config=config)
                text = re.sub(r"\s+", " ", raw_ocr).strip()
                if len(text) > len(best_text):
                    best_text = text
            except Exception:
                continue
        
        cleaned = re.sub(r"\s+", " ", best_text).strip()
        
        # Try to extract ingredients text specifically
        ingredients_text = cleaned
        m = re.search(r"ingredients?\s*[:\-]?\s*(.+)", cleaned, flags=re.IGNORECASE | re.DOTALL)
        if m:
            ingredients_text = m.group(1).strip()
            # Limit to reasonable length
            if len(ingredients_text) > 2000:
                ingredients_text = ingredients_text[:2000]
        
        # Build result in expected format
        has_text = bool(ingredients_text) and len(ingredients_text) > 5
        
        result = {
            "productName": "Scanned product",
            "ingredientsText": ingredients_text,
            "allergenStatements": [],
            "unreadableNotes": [] if has_text else ["No readable text detected. Please upload a clearer photo of the ingredients panel."],
            "overallConfidence": "high" if has_text and len(ingredients_text) > 20 else ("medium" if has_text else "low"),
        }
        
        if has_text:
            return result
        
    except Exception as e:
        if os.environ.get("OPENAI_API_KEY"):
            try:
                return _call_openai_vision(image_data, mime)
            except Exception as fallback_error:
                raise RuntimeError("The label could not be read. Try a closer, sharper photo of the ingredients panel.") from fallback_error
        raise RuntimeError("OCR failed to read the image. Please upload a clearer photo of the ingredients panel.") from e

    if os.environ.get("OPENAI_API_KEY"):
        return _call_openai_vision(image_data, mime)
    return result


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
