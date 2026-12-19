"""
download_off_additives.py -- regenerate off_additives.json

Downloads the Open Food Facts additives taxonomy (free, CC-BY-SA, no API key,
no account) and converts it into a flat JSON file keyed by E-number:

    {
      "E171": {"e_number": "E171", "name": "Titanium dioxide",
                "synonyms": [...], "category": "colour",
                "wikipedia": "https://en.wikipedia.org/wiki/Titanium_dioxide",
                "vegan": "yes", "source": "..."},
      ...
    }

This file holds NAMES, SYNONYMS, and CATEGORIES ONLY -- it deliberately
carries no risk score and no banned/permitted status. Those judgements live
in INGREDIENT_DB (core_algo.py) and india_ingredients.json, which are
curated and sourced by hand. This script's job is only to make sure an
ingredient that core_algo doesn't yet have a risk opinion on can still be
shown under its real name instead of "Unclassified".

Run it from the project root:

    python3 download_off_additives.py

Re-run it any time to refresh the data (Open Food Facts updates this file on
GitHub as additives get re-evaluated). Requires only the standard library --
no pip install needed.

Source taxonomy:
  https://github.com/openfoodfacts/openfoodfacts-server/blob/main/taxonomies/additives.txt
  (also mirrors the EU additives list, Codex Alimentarius references, and
  EFSA re-evaluation links inside the taxonomy's own comments.)
"""

from __future__ import annotations

import json
import re
import urllib.request
from pathlib import Path

SOURCE_URL = "https://raw.githubusercontent.com/openfoodfacts/openfoodfacts-server/main/taxonomies/additives.txt"
OUTPUT_PATH = Path(__file__).resolve().parent / "off_additives.json"


def fetch_taxonomy(url: str = SOURCE_URL, timeout: int = 60) -> str:
    with urllib.request.urlopen(url, timeout=timeout) as response:
        return response.read().decode("utf-8")


def parse_taxonomy(raw_text: str) -> dict[str, dict]:
    blocks = [b for b in re.split(r"\n\s*\n", raw_text) if re.search(r"^en: E\d", b, re.M)]
    out: dict[str, dict] = {}

    for block in blocks:
        en_line = next(line for line in block.split("\n") if line.startswith("en: "))
        names = [n.strip() for n in en_line[4:].split(",") if n.strip()]
        if not names:
            continue

        e_number_match = re.search(r"^e_number:en: (\S+)", block, re.M)
        if e_number_match:
            e_number = "E" + e_number_match.group(1)
        else:
            code_match = re.match(r"^(E\d+[a-z]?)\b", names[0])
            e_number = code_match.group(1) if code_match else names[0]

        # The first alias is often the bare E-code itself (e.g. "E171");
        # prefer the first alias that ISN'T just the code as the display name.
        common_name = next((n for n in names if not re.fullmatch(r"E\d+[a-z]?", n, re.I)), names[0])
        synonyms = [n for n in names if n != common_name][:8]

        category_match = re.search(r"^additives_classes:en: en:(\S+)", block, re.M)
        wikipedia_match = re.search(r"^wikipedia:en: (\S+)", block, re.M)
        vegan_match = re.search(r"^vegan:en: (\S+)", block, re.M)

        out[e_number] = {
            "e_number": e_number,
            "name": common_name,
            "synonyms": synonyms,
            "category": category_match.group(1) if category_match else None,
            "wikipedia": wikipedia_match.group(1) if wikipedia_match else None,
            "vegan": vegan_match.group(1) if vegan_match else None,
            "source": "Open Food Facts additives taxonomy (CC-BY-SA)",
        }

    return out


def main() -> None:
    print(f"Downloading {SOURCE_URL} ...")
    raw_text = fetch_taxonomy()
    additives = parse_taxonomy(raw_text)
    payload = {
        "generated_from": "https://github.com/openfoodfacts/openfoodfacts-server/blob/main/taxonomies/additives.txt",
        "license": "CC-BY-SA (Open Food Facts)",
        "count": len(additives),
        "additives": additives,
    }
    OUTPUT_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"Wrote {len(additives)} additives to {OUTPUT_PATH}")


if __name__ == "__main__":
    main()
