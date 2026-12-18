# Purity deployment

Purity is a Python browser app (FastAPI + Jinja2), not an Expo or native app. Vercel deploys the root ASGI application in `app.py` and installs its runtime packages from `requirements.txt`; see [Vercel Python Functions](https://vercel.com/docs/functions/runtimes/python).

## Run locally

```sh
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
uvicorn app:app --reload --host 127.0.0.1 --port 8000
```

Then open `http://127.0.0.1:8000` on the computer. For a phone on the same Wi-Fi, use the computer's LAN IP and run Uvicorn with `--host 0.0.0.0`; both devices need to be on the same network. No local database is required. Profile and scan history are stored in the browser's local storage.

## Scanning configuration

Add `OPENAI_API_KEY` to the Vercel project's server-side Environment Variables for Production (and Preview/Development if those deployments should scan). It must belong to an OpenAI-compatible vision provider that accepts image inputs and JSON mode. Optional variables are `OPENAI_BASE_URL` (defaults to `https://api.openai.com/v1`) and `PURITY_VISION_MODEL` (defaults to `gpt-4o-mini`). Never put provider keys in frontend variables or commit them to this repository.

The browser form posts a label image to `POST /scan`; the JSON API is `POST /api/scan` with `imageBase64` and `mimeType`. `GET /api/scan` and `GET /api/health` return a health response. The service accepts JPEG, PNG, and WebP up to 4 MB, checks image signatures, applies a per-instance scan limit, sends the image to the configured model without saving it, and returns structured JSON errors. Profile and history never go to the server. PubMed and openFDA are best-effort lookups, and source status is distinct from image-read status.

A scan cannot be completed until the deployment owner configures `OPENAI_API_KEY`. Health checks and validation/error states do not require that key.

## Validation

```sh
pip install -r requirements-dev.txt
python3 -m unittest discover -s tests -v
python3 -m compileall -q app.py purity_scan.py
```
