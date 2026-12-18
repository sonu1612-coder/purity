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

ROOT = Path(__file__).resolve().parent
app = FastAPI(title="Purity — Ingredient & Label Reader")
app.mount("/static", StaticFiles(directory=ROOT / "static"), name="static")
templates = Jinja2Templates(directory=ROOT / "templates")


class JsonScanRequest(BaseModel):
    imageBase64: str = Field(min_length=1, max_length=5_600_000)
    mimeType: str = Field(pattern=r"^image/(jpeg|png|webp)$")


def client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    return forwarded or (request.client.host if request.client else "unknown")


def analyze_image(image: bytes, mime_type: str, ip: str, fetch_live_sources: bool = False) -> dict[str, Any]:
    """Analyze image offline by default. Live sources (PubMed/FDA) are optional."""
    if not _rate_limit(ip):
        raise ValueError("Scan limit reached for now. Please try again later.")
    if not image or len(image) > MAX_IMAGE_BYTES:
        raise ValueError("The label photo must be smaller than 4 MB. Choose a smaller image.")
    if not _valid_image(image, mime_type):
        raise ValueError("The selected file is not a valid JPEG, PNG, or WebP image.")
    parsed = _call_vision(image, mime_type)
    sources: list[dict[str, Any]] = []
    source_status = {"pubmed": "unavailable", "fda": "unavailable"}
    
    # Live sources are optional - only fetch if explicitly enabled
    if fetch_live_sources:
        try:
            sources.extend(_pubmed([item["name"] for item in parsed["ingredients"]]))
            source_status["pubmed"] = "available"
        except Exception as exc:
            source_status["pubmed"] = "unavailable"
            print(f"PubMed lookup failed: {type(exc).__name__}")
        try:
            sources.extend(_recalls(parsed["productName"]))
            source_status["fda"] = "available"
        except Exception as exc:
            source_status["fda"] = "unavailable"
            print(f"FDA lookup failed: {type(exc).__name__}")
    
    return {
        **parsed,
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
    fetch_live = request.form.get("fetch_live_sources", "false").lower() == "true"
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
