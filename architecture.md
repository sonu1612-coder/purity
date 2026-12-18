# Purity architecture and design

## Product architecture

Purity is a responsive browser application built with Python 3, FastAPI, and Jinja2 server-rendered templates. Its Today, Scan, History, and Profile screens work on mobile and desktop browsers; mobile users can use the browser's camera-capable file picker. There is no native/Expo client or TypeScript application in the serving path. Small browser-side JavaScript handles image preview, local profile/history persistence, and comparison of saved terms against extracted label text.

Profile and scan history are stored in the browser's local storage and are never submitted with a scan. The uploaded image is validated by file signature and size, sent to the configured OpenAI-compatible vision endpoint, and not persisted by Purity. A per-process IP scan limit is applied. Configure `OPENAI_API_KEY` server-side; `OPENAI_BASE_URL` and `PURITY_VISION_MODEL` optionally select a compatible endpoint and model. The service normalizes product name, ingredient list, label allergens, and uncertainty. PubMed citations (NCBI E-utilities, date-limited and sorted by publication date) and FDA food-recall enforcement records (openFDA) are best-effort and their failures are reported separately from label-reading success.

Ingredient descriptions are cautious AI explanations, not regulatory determinations. Data sources are linked with publisher, date, and record link. A product label provides presence, not concentration or serving-level exposure. The scan reports possible profile matches and evidence context, not a quantified harm score or individualized medical advice. A possible match or missing match is not a safety determination.

## Design direction

**Design movement:** Contemporary Nordic field guide meets thoughtful food-label editorial. It feels grounded in a small, trusted reference book rather than a hospital dashboard or a generic wellness tracker.

**Core principles:** Make the label and its uncertainty legible at a glance; distinguish extracted facts, research signals, and personal matches; keep actions thumb-reachable; prefer calm clarity over alarm or false reassurance.

**Color philosophy:** Warm paper, deep botanical green, and a restrained citrus accent make the experience feel close to food and nature while keeping alerts unmistakable. Coral is reserved for a possible profile conflict; muted sage marks neutral evidence.

**Layout paradigm:** On wide screens, an editorial column and two-column content layouts use available space without feeling like a stretched phone mockup. On phones, content becomes a single readable column with fixed bottom navigation and touch-friendly actions.

**Signature elements:** Leaf-and-scan-corner emblem; compact uppercase evidence/source labels; ingredient cards with a colored evidence strip rather than a traffic-light rating.

**Interaction philosophy:** Make capture the primary action, keep saved profile optional, surface the privacy boundary before scanning, and offer a direct route from an evidence card to its publisher. No hidden risk score. Respect reduced-motion preferences.

**Typography system:** System-friendly sans for familiar reading, paired with an editorial serif for major headings. Keep source metadata compact and body copy comfortably readable.

**Brand essence:** A careful label-reading companion for people who want context, not fear or false certainty. Personality: clear, steady, curious.

## Evidence-source documentation

The live research retrieval uses NCBI E-utilities (`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi` and `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi`), following the [NLM E-utilities reference](https://www.nlm.nih.gov/dataguide/eutilities/utilities.html) and [NCBI general introduction](https://www.ncbi.nlm.nih.gov/books/NBK25497/). It searches PubMed by ingredient names, limits records to the previous five years, and sorts by publication date.

Food recall records use the [openFDA food enforcement API](https://api.fda.gov/food/enforcement.json), whose [dataset overview](https://open.fda.gov/apis/food/enforcement/) states that its records cover publicly releasable FDA Recall Enterprise System data and are updated weekly. Search fields are checked against the [official searchable fields](https://open.fda.gov/apis/food/enforcement/searchable-fields/). The app treats these as source records, not current product status or medical advice.

## Hosting

Vercel deploys the root FastAPI ASGI app in `app.py` and installs the runtime dependencies from `requirements.txt`. See [Vercel Python Functions documentation](https://vercel.com/docs/functions/runtimes/python). Run locally with `uvicorn app:app --reload`; local AI scans also require a server-side `OPENAI_API_KEY`.
