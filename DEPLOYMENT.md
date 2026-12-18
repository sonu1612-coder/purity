# Purity deployment notes

Purity keeps its Expo / React Native / TypeScript client and runs image-label scans through a Python FastAPI Vercel Function at `api/scan.py`.

## Scan API configuration

Add `OPENAI_API_KEY` to the Vercel project's Environment Variables for Production (and Preview/Development if those deployments should scan). The key must belong to an OpenAI-compatible vision provider that accepts image inputs and JSON mode. Optional variables are `OPENAI_BASE_URL` (defaults to `https://api.openai.com/v1`) and `PURITY_VISION_MODEL` (defaults to `gpt-4o-mini`). Do not put provider keys in frontend variables such as `EXPO_PUBLIC_*` or commit them to this repository.

The Python function serves `POST /api/scan`. It validates image data, sends the label to the configured model without persisting the image, and returns JSON matching the existing Expo scan-result contract. PubMed and openFDA lookups are best-effort; failures are reported independently from label-reading success. `GET /api/scan` returns a basic health check.

After pushing to the connected GitHub repository, Vercel can deploy from its configured branch. If a production deployment does not start automatically, redeploy the latest commit from the Vercel dashboard. Check the function logs for provider configuration or model errors if a scan fails.

## Local checks

```sh
pnpm install --prefer-offline
pnpm check
pnpm test
python -m unittest tests.test_scan_api
```
