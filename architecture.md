# Purity architecture and design

## Product architecture

Purity is a portrait-first Expo Router / React Native / TypeScript app. The client uses Expo Image Picker for camera capture and photo selection, React Query for the existing OAuth/tRPC flows, a direct JSON request for label scans, and AsyncStorage for the user's optional profile and scan history. Health profile fields and history are stored on-device; they are never included in scan requests. Allergy/sensitivity matches are computed locally from the AI-extracted ingredient text and package warnings. The scan endpoint is a Python FastAPI Vercel Function.

The display brand is Purity. The existing Expo slug, bundle/application ID, OAuth identity, AsyncStorage keys, and private storage prefix keep their `labelens` identifiers to preserve project identity and existing local data; these are internal compatibility names, not user-facing branding.

The Python `/api/scan` endpoint validates image type and size, applies a per-instance IP scan limit, and sends the image directly to an OpenAI-compatible vision model. It does not persist the uploaded image. `OPENAI_API_KEY` is required in Vercel; `OPENAI_BASE_URL` and `PURITY_VISION_MODEL` optionally select a compatible endpoint and model. The service normalizes the returned product name, ingredient list, label allergens, and uncertainty. The same request retrieves recent PubMed citations (NCBI E-utilities, date-limited and sorted by publication date) and FDA food-recall enforcement records (openFDA). Source retrieval failures are reported separately from a successful label read. The app does not estimate an individual dose or claim a medical outcome. The existing OAuth/tRPC handlers remain separate from the scan endpoint.

Ingredient descriptions are cautious AI explanations, not regulatory determinations. Data sources are linked with publisher, date, and record link. A product label provides presence, not concentration or serving-level exposure. The scan reports possible profile matches and evidence context, not a quantified harm score or individualized medical advice.

## Design direction

Three visual approaches considered (tail probabilities): Nordic field-guide editorial — 0.06; clinical laboratory slate — 0.04; bright grocery zine — 0.03. Chosen: Nordic field-guide editorial.

**Design Movement:** Contemporary Nordic field guide meets thoughtful food-label editorial. It feels grounded in a small, trusted reference book rather than a hospital dashboard or a generic wellness tracker.

**Core Principles:** (1) Make the label and its uncertainty legible at a glance. (2) Distinguish extracted facts, research signals, and personal matches. (3) Keep actions thumb-reachable and one-handed. (4) Prefer calm clarity over alarm or false reassurance.

**Color Philosophy:** Warm paper, deep botanical green, and a restrained citrus accent make the experience feel close to food and nature while keeping alerts unmistakable. Coral is reserved for a possible profile conflict; muted sage marks neutral evidence.

**Layout Paradigm:** A narrow editorial column with an offset, oversized scan card, short stacked content sections, and generous breathing room. On wide web preview the mobile canvas remains centered and capped in width, not stretched into a desktop dashboard.

**Signature Elements:** A leaf-and-scan-corner emblem; compact uppercase evidence/source labels; ingredient cards with a colored evidence strip rather than a traffic-light rating.

**Interaction Philosophy:** Make capture the primary action, keep saved profile optional, surface the privacy boundary before scanning, and offer a direct route from an evidence card to its publisher. No hidden risk score.

**Animation:** Subtle 180–240 ms fades/slides for tab changes and result appearance; restrained scan-line shimmer while analysis is pending; no pulsing warning animations or motion that delays access to content. Respect reduced-motion preferences.

**Typography System:** Native system sans (SF Pro / Roboto) for fast, familiar reading. Use a distinctive scale: small tracked labels, compact bold product names, 30–34 pt editorial headlines, 15–16 pt body copy, and 12 pt source metadata. Avoid long all-caps passages.

**Brand Essence:** A careful label-reading companion for people who want context, not fear or false certainty. Personality: clear, steady, curious.

**Brand Voice:** Headlines are direct and human; buttons say what happens; caveats are plain rather than legalistic. Examples: “Know what’s on the label.” “A match is a reason to check—not a diagnosis.”

**Wordmark & Logo:** A custom citrus leaf over a small molecular node, framed by four fine scan corners. The wordmark is “Purity” in a clean, open sans.

**Signature Brand Color:** Botanical ink `#173C33`.

## Evidence-source documentation

The live research retrieval uses NCBI E-utilities (`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi` and `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi`), following the [NLM E-utilities reference](https://www.nlm.nih.gov/dataguide/eutilities/utilities.html) and [NCBI general introduction](https://www.ncbi.nlm.nih.gov/books/NBK25497/). It searches PubMed by ingredient names, limits records to the previous five years, and sorts by publication date.

Food recall records use the [openFDA food enforcement API](https://api.fda.gov/food/enforcement.json), whose [dataset overview](https://open.fda.gov/apis/food/enforcement/) states that its records cover publicly releasable FDA Recall Enterprise System data and are updated weekly. Search fields are checked against the [official searchable fields](https://open.fda.gov/apis/food/enforcement/searchable-fields/). The app treats these as source records, not current product status or medical advice.
