# Purity product requirements

## User goal
Let someone photograph or upload a packaged-product label, understand the ingredients printed on it, and review relevant current evidence and safety notices in an organized, readable mobile experience.

## Required experience
- Offer camera capture and photo-library upload for product labels.
- Extract the product name, ingredient list, explicit allergen / may-contain statements, and reading uncertainty from the image. Do not silently invent or complete unreadable label text.
- Explain ingredient roles and provide cautious evidence context with direct source attribution.
- Retrieve current/recent peer-reviewed research from PubMed and FDA food-recall enforcement records from openFDA; show dates, links, and an explicit empty/unavailable state.
- Allow optional health-history context. Profile fields remain on the device. The server receives the label image only; allergy/sensitivity matching is calculated on the client.
- Show scan history locally without retaining the label photo in app history.
- Keep the scan informational: no exact personalized harm/dose prediction, no diagnosis, no safety clearance, and no claim that presence on a label proves a health outcome. Explain that amounts, serving frequency, individual factors, and current advice matter.

## Safety and trust rules
- Flag an explicit possible match against saved allergies/sensitivities and package allergen warnings; tell the user to verify the package and seek qualified advice for allergy/medical decisions.
- When no match is found, state that this is not a guarantee of safety.
- Separate AI-generated label interpretation from external research/recall records and label uncertainty clearly.
- Never describe absence of research or recall records as proof of safety.
- Do not send profile notes or health history to the model or public evidence APIs.
- Explain before scanning that the label photo is sent for AI processing; avoid photographing people or unrelated personal information.

## Platform and scope
- Fixed managed Expo / React Native / TypeScript mobile starter and existing Express/tRPC backend.
- Portrait, one-handed mobile navigation: Today, Scan, History, Profile.
- Maintain accessible tap targets, readable contrast, loading, empty, error, and retry states.
- Keep the app usable without a saved profile; show recent-source unavailability separately from label extraction failure.
