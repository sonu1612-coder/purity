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
    api_key = os.getenv("OPENAI_API_KEY")
    if not api_key:
        raise RuntimeError("AI service is not configured. Add OPENAI_API_KEY in the Vercel project environment variables.")
    base_url = (os.getenv("OPENAI_BASE_URL") or "https://api.openai.com/v1").rstrip("/")
    if not base_url.endswith("/v1"):
        base_url += "/v1"
    model = os.getenv("PURITY_VISION_MODEL", "gpt-4o-mini")
    data_uri = f"data:{mime};base64,{base64.b64encode(image_data).decode('ascii')}"
    payload = {
        "model": model,
        "max_tokens": 2200,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": "Read packaged-food labels carefully. Return only one JSON object with keys productName, ingredients, allergenStatements, unreadableNotes, overallConfidence. ingredients must be an array of objects with name, purpose, context, evidenceSignal, confidence. evidenceSignal must be mixed, emerging, limited, or no-specific-signal; confidence must be low, medium, or high. Transcribe only ingredients you can read; never guess. Explain cautiously, identify uncertainty, and do not claim a product is safe or harmful or give medical advice."},
            {"role": "user", "content": [
                {"type": "text", "text": "Read this packaged-product label. Transcribe the ingredients panel and explicit Contains/May contain allergen warnings. Return the requested JSON only."},
                {"type": "image_url", "image_url": {"url": data_uri, "detail": "high"}},
            ]},
        ],
    }
    request = urllib.request.Request(f"{base_url}/chat/completions", data=json.dumps(payload).encode(), headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(request, timeout=45) as response:
            response_body = json.loads(response.read())
    except urllib.error.HTTPError as exc:
        # Never log the upstream response body: it may contain user or provider data.
        print(f"Vision provider returned HTTP {exc.code}")
        raise RuntimeError("The vision service could not read this label. Check the AI provider key/model configuration and try again.") from exc
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
        raise RuntimeError("The vision service is temporarily unavailable. Please try again later.") from exc
    message = response_body.get("choices", [{}])[0].get("message", {}).get("content", "")
    if not isinstance(message, str) or not message.strip():
        raise RuntimeError("The label reader returned an empty response. Please try again.")
    cleaned = re.sub(r"^\s*```(?:json)?\s*|\s*```\s*$", "", message.strip(), flags=re.IGNORECASE)
    try:
        return _normalize_result(json.loads(cleaned))
    except (json.JSONDecodeError, ValueError) as exc:
        raise RuntimeError("The label reader returned an unreadable result. Please try a sharper photo.") from exc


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
