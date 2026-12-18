# Purity product requirements

## User goal
Let someone photograph or upload a packaged-product label, understand the ingredients printed on it, and review relevant current evidence and safety notices in an organized, readable mobile or desktop browser experience.

## Required experience
- Provide mobile camera capture and photo-library upload through the browser file picker, plus desktop file upload.
- Extract the product name, ingredient list, explicit allergen / may-contain statements, and reading uncertainty from the image. Do not silently invent or complete unreadable label text.
- Explain ingredient roles and provide cautious evidence context with direct source attribution.
- Retrieve current/recent peer-reviewed research from PubMed and FDA food-recall enforcement records from openFDA; show dates, links, and explicit empty/unavailable states.
- Offer optional health-history context. Profile fields remain in browser local storage. The Python scan API receives the label image only; it sends the image to the configured vision provider for analysis and does not persist it. Allergy/sensitivity matching is calculated in the browser.
- Show scan history locally without retaining label photos.
- Keep the scan informational: no exact personalized harm/dose prediction, no diagnosis, no safety clearance, and no claim that presence on a label proves a health outcome. Explain that amounts, serving frequency, individual factors, and current advice matter.

## Safety and trust rules
- Flag a possible match against saved allergies/sensitivities and package allergen warnings; tell the user to verify the package and seek qualified advice for allergy/medical decisions.
- When no match is found, state that this is not a guarantee of safety.
- Separate AI-generated label interpretation from external research/recall records and label uncertainty clearly.
- Never describe absence of research or recall records as proof of safety.
- Do not send profile notes or health history to the model or public evidence APIs.
- Explain before scanning that the label photo is sent for AI processing and is not retained by Purity; avoid photographing people or unrelated personal information.

## Platform and scope
- Python 3 + FastAPI + Jinja2 is the complete application runtime. The product is a responsive mobile/desktop browser app, not an Expo or native application.
- Server-render Today, Scan, History, and Profile. Minimal JavaScript is limited to browser-local profile/history, preview, and local match rendering; no TypeScript frontend is shipped.
- Keep the app usable without a saved profile; show recent-source unavailability separately from label extraction failure.
- Configure an OpenAI-compatible vision provider server-side using `OPENAI_API_KEY`; `OPENAI_BASE_URL` and `PURITY_VISION_MODEL` are optional overrides.
