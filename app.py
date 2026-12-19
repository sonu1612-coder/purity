from __future__ import annotations

import base64
import binascii
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from pydantic import BaseModel, Field

from purity_scan import MAX_IMAGE_BYTES, _call_vision, _pubmed, _rate_limit, _recalls, _valid_image
from core_algo import analyze_text_and_report

ROOT = Path(__file__).resolve().parent
app = FastAPI(title="Purity — Ingredient & Label Reader")
app.mount("/static", StaticFiles(directory=ROOT / "static"), name="static")
templates = Jinja2Templates(directory=ROOT / "templates")


class JsonScanRequest(BaseModel):
    imageBase64: str = Field(min_length=1, max_length=5_600_000)
    mimeType: str = Field(pattern=r"^image/(jpeg|png|webp)$")


class JsonTextScanRequest(BaseModel):
    ingredientsText: str = Field(min_length=1, max_length=10_000)
    productName: str | None = Field(default=None, max_length=140)
    allergenStatements: list[str] = Field(default_factory=list, max_length=12)
    fetch_live_sources: bool = False


def client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    return forwarded or (request.client.host if request.client else "unknown")


def _extract_ingredients_text(parsed: dict[str, Any]) -> str:
    """Support both the offline-OCR contract (flat ``ingredientsText``) and the
    legacy/vision-model contract (a list of per-ingredient dicts), so whichever
    backend ``_call_vision`` is using, the risk-scoring engine always gets text."""
    text = str(parsed.get("ingredientsText") or "").strip()
    if text:
        return text
    items = parsed.get("ingredients")
    if isinstance(items, list):
        return ", ".join(
            str(item.get("name", item)) if isinstance(item, dict) else str(item)
            for item in items
        )
    return ""


def _ingredient_cards(report: Any) -> list[dict[str, Any]]:
    """Reshape core_algo's rich AnalyzedIngredient objects into the
    name/purpose/context/evidenceSignal/confidence cards the current templates
    render, while the full fields stay available under matchedIngredients /
    unknownIngredients below for the richer India-ban-first, scored UI."""
    cards = []
    for item in [*report.matched_ingredients, *report.unknown_ingredients]:
        banned_note = f" Banned/restricted status: {item.banned}" if item.banned else ""
        cards.append({
            "name": item.name,
            "purpose": item.meaning,
            "context": f"{item.safety}{banned_note}".strip(),
            "evidenceSignal": item.evidence_signal,
            "confidence": item.confidence,
            "tier": item.tier,
            "badgeText": item.badge_text,
            "eNumber": item.e_number,
            "banned": item.banned,
            "history": item.history,
        })
    return cards


def analyze_image(image: bytes, mime_type: str, ip: str, fetch_live_sources: bool = False) -> dict[str, Any]:
    """Analyze image offline by default. Live sources (PubMed/FDA) are optional."""
    if not _rate_limit(ip):
        raise ValueError("Scan limit reached for now. Please try again later.")
    if not image or len(image) > MAX_IMAGE_BYTES:
        raise ValueError("The label photo must be smaller than 4 MB. Choose a smaller image.")
    if not _valid_image(image, mime_type):
        raise ValueError("The selected file is not a valid JPEG, PNG, or WebP image.")

    parsed = _call_vision(image, mime_type)
    ingredients_text = _extract_ingredients_text(parsed)
    if not ingredients_text:
        raise ValueError("No readable ingredient list was found. Try a closer, sharper photo of the ingredients panel.")

    # Offline risk-scoring engine: matches OCR'd text against INGREDIENT_DB +
    # the India dataset (COMBINED_INGREDIENT_DB), computing the 0-100
    # healthy->poor score plus per-ingredient tier/history/banned-status.
    # fetch_live_sources=False here -- PubMed/FDA are handled below instead,
    # so they are only ever requested once per scan.
    report = analyze_text_and_report(
        ingredients_text=ingredients_text,
        product_name=str(parsed.get("productName") or "Scanned product"),
        allergen_statements=[str(x) for x in (parsed.get("allergenStatements") or [])],
        unreadable_notes=[str(x) for x in (parsed.get("unreadableNotes") or [])],
        overall_confidence=str(parsed.get("overallConfidence") or "medium"),
        fetch_live_sources=False,
    )

    return _report_response(report, ingredient_cards=None, fetch_live_sources=fetch_live_sources)


def analyze_ingredients_text(ingredients_text: str, product_name: str | None, allergen_statements: list[str], ip: str, fetch_live_sources: bool = False) -> dict[str, Any]:
    """Analyze caller-provided ingredient text without OCR or network by default."""
    if not _rate_limit(ip):
        raise ValueError("Scan limit reached for now. Please try again later.")
    text = ingredients_text.strip()
    if not text:
        raise ValueError("Ingredient text is required.")
    if len(text) > 10_000:
        raise ValueError("Ingredient text must be 10,000 characters or fewer.")
    report = analyze_text_and_report(
        ingredients_text=text,
        product_name=(product_name or "Analyzed product").strip() or "Analyzed product",
        allergen_statements=allergen_statements,
        unreadable_notes=[],
        overall_confidence="high",
        fetch_live_sources=False,
    )
    return _report_response(report, fetch_live_sources=fetch_live_sources)


def _report_response(report: Any, ingredient_cards: list[dict[str, Any]] | None = None, fetch_live_sources: bool = False) -> dict[str, Any]:
    ingredient_cards = ingredient_cards if ingredient_cards is not None else _ingredient_cards(report)
    if not ingredient_cards:
        raise ValueError("No readable ingredient list was found. Provide a comma-separated ingredient list.")

    sources: list[dict[str, Any]] = [s.__dict__ for s in report.sources]
    source_status = dict(report.source_status)

    # Live sources (PubMed/FDA) are optional and additive on top of the
    # always-on offline regulatory reference list above.
    if fetch_live_sources:
        try:
            sources.extend(_pubmed([item["name"] for item in ingredient_cards]))
            source_status["pubmed"] = "available"
        except Exception as exc:
            source_status["pubmed"] = "unavailable"
            print(f"PubMed lookup failed: {type(exc).__name__}")
        try:
            sources.extend(_recalls(report.product_name))
            source_status["fda"] = "available"
        except Exception as exc:
            source_status["fda"] = "unavailable"
            print(f"FDA lookup failed: {type(exc).__name__}")
    else:
        source_status["pubmed"] = "skipped"
        source_status["fda"] = "skipped"

    return {
        "productName": report.product_name,
        "ingredients": ingredient_cards,
        "allergenStatements": report.allergen_statements,
        "unreadableNotes": report.unreadable_notes,
        "overallConfidence": report.overall_confidence,
        # New fields for the healthy->poor scale / India-ban-first / full
        # ingredient history feature -- not yet rendered by the templates.
        "score": report.score,
        "scaleLabel": report.scale_label,
        "scaleTone": report.scale_tone,
        "summary": report.summary,
        "biggestConcerns": report.biggest_concerns,
        "matchedIngredients": [i.__dict__ for i in report.matched_ingredients],
        "unknownIngredients": [i.__dict__ for i in report.unknown_ingredients],
        "sources": sources,
        "sourceStatus": source_status,
        "scannedAt": datetime.now(timezone.utc).isoformat(),
    }


def render(request: Request, page: str, **context: Any) -> HTMLResponse:
    return templates.TemplateResponse(
        request=request,
        name=page,
        context={"active": page, **context},
    )


def json_error(status: int, message: str) -> JSONResponse:
    return JSONResponse(status_code=status, content={"error": {"message": message}})


@app.exception_handler(RequestValidationError)
async def validation_error_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    return json_error(400, "The scan request is invalid. Choose a JPEG, PNG, or WebP image smaller than 4 MB.")


@app.get("/", response_class=HTMLResponse)
def home(request: Request) -> HTMLResponse:
    return render(request, "home.html", title="Today")


@app.get("/scan", response_class=HTMLResponse)
def scan_page(request: Request) -> HTMLResponse:
    return render(request, "scan.html", title="Scan a label")


@app.post("/scan", response_class=HTMLResponse)
async def scan_form(request: Request, photo: UploadFile = File(...)) -> HTMLResponse:
    if int(request.headers.get("content-length", "0") or 0) > MAX_IMAGE_BYTES + 256_000:
        return render(request, "scan.html", title="Scan a label", error="The upload is too large. Choose an image smaller than 4 MB.")
    data = await photo.read(MAX_IMAGE_BYTES + 1)
    mime = photo.content_type or ""
    if mime not in {"image/jpeg", "image/png", "image/webp"}:
        ext = (photo.filename or "").lower().rsplit(".", 1)[-1]
        mime = {"jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "webp": "image/webp"}.get(ext, "")
    form = await request.form()
    fetch_live = str(form.get("fetch_live_sources", "false")).lower() == "true"
    try:
        result = analyze_image(data, mime, client_ip(request), fetch_live_sources=fetch_live)
        return render(request, "scan.html", title="Your label results", result=result)
    except ValueError as exc:
        return render(request, "scan.html", title="Scan a label", error=str(exc))
    except RuntimeError as exc:
        message = str(exc)
        return render(request, "scan.html", title="Scan a label", error=message)
    except Exception as exc:
        print(f"Scan failed: {type(exc).__name__}")
        return render(request, "scan.html", title="Scan a label", error="The scan service had a problem. Please try again later.")
    finally:
        await photo.close()


@app.get("/history", response_class=HTMLResponse)
def history_page(request: Request) -> HTMLResponse:
    return render(request, "history.html", title="Scan history")


@app.get("/profile", response_class=HTMLResponse)
def profile_page(request: Request) -> HTMLResponse:
    return render(request, "profile.html", title="Your profile")


@app.get("/api/scan")
@app.get("/api/health")
def api_health() -> dict[str, Any]:
    return {"ok": True, "runtime": "python", "app": "Purity"}


class JsonScanRequestExtended(BaseModel):
    imageBase64: str = Field(min_length=1, max_length=5_600_000)
    mimeType: str = Field(pattern=r"^image/(jpeg|png|webp)$")
    fetch_live_sources: bool = False


@app.post("/api/scan-text")
def api_scan_text(payload: JsonTextScanRequest, request: Request) -> JSONResponse:
    if any(not isinstance(value, str) or len(value) > 120 for value in payload.allergenStatements):
        return json_error(400, "Allergen statements must be strings of 120 characters or fewer.")
    try:
        result = analyze_ingredients_text(payload.ingredientsText, payload.productName, payload.allergenStatements, client_ip(request), payload.fetch_live_sources)
        return JSONResponse(content=result)
    except ValueError as exc:
        return json_error(429 if "limit" in str(exc).lower() else 400, str(exc))
    except Exception as exc:
        print(f"Text scan failed: {type(exc).__name__}")
        return json_error(500, "The scan service had a problem. Please try again later.")


@app.post("/api/scan")
def api_scan(payload: JsonScanRequestExtended, request: Request) -> JSONResponse:
    try:
        image = base64.b64decode(payload.imageBase64, validate=True)
    except (ValueError, binascii.Error):
        return json_error(400, "The image data is invalid.")
    try:
        return JSONResponse(content=analyze_image(image, payload.mimeType, client_ip(request), fetch_live_sources=payload.fetch_live_sources))
    except ValueError as exc:
        return json_error(429 if "limit" in str(exc).lower() else 400, str(exc))
    except RuntimeError as exc:
        message = str(exc)
        return json_error(502, message)
    except Exception as exc:
        print(f"API scan failed: {type(exc).__name__}")
        return json_error(500, "The scan service had a problem. Please try again later.")


@app.get("/favicon.ico")
def favicon() -> RedirectResponse:
    return RedirectResponse(url="/static/favicon.svg", status_code=307)
