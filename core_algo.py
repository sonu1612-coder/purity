"""
core_algo.py — Unified Purity (Labelens) Photo/Label Analysis & Reporting Engine

Everything needed to validate a label photo, extract ingredients (via a pluggable
vision/OCR callback, Gemini/OpenAI-compatible REST API, or local Tesseract),
run the ML fuzzy matching + risk-scoring algorithm, check local allergies &
sensitivities, enrich with PubMed + U.S. FDA recall records, and emit one
structured report.

Zero required third-party dependencies (uses Python 3.11+ standard library).
"""

from __future__ import annotations

import argparse
import base64
import json
import os
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
import math
import re
from pathlib import Path
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Callable, Iterable, Optional


# =============================================================================
# 1. DATA MODELS
# =============================================================================

# Indian ingredient banned dataset (loaded from local JSON for offline mode)
def _load_indian_dataset(path: str = "india_ingredients.json") -> dict:
    """Load India banned ingredient list from local JSON file for offline mode."""
    try:
        with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), path), "r", encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return {"ingredients": []}
    except json.JSONDecodeError as e:
        print(f"Warning: Invalid JSON in {path}: {e}")
        return {"ingredients": []}

# Load at module level so it's available throughout
INDIA_INGREDIENT_DATA = _load_indian_dataset()


def _lookup_ingredient_in_databases(name: str) -> Optional[IngredientKnowledgeEntry]:
    """Check main INGREDIENT_DB first, then Indian dataset for offline capability."""
    import copy

    # Check main INGREDIENT_DB (existing logic)
    for entry in INGREDIENT_DB:
        if any(alias.lower() in name.lower() for alias in entry.aliases):
            return entry

    # Check Indian dataset (offline fallback)
    for item in INDIA_INGREDIENT_DATA.get("ingredients", []):
        if item["name"].lower() in name.lower():
            # Convert to IngredientKnowledgeEntry format
            return IngredientKnowledgeEntry(
                aliases=tuple([item["name"]] if not item.get("aliases") else item.get("aliases", [item["name"]])),
                e_number=item.get("e_number", "—"),
                category=item.get("category", "Unclassified"),
                risk=item.get("risk", 5),
                typical_pct=item.get("typical_pct", "Unknown in local database"),
                meaning=item.get("meaning", "No local entry - verify with FSSAI guidelines."),
                safety=item.get("safety", "Verify with FSSAI guidelines or local regulatory body."),
                history=item.get("history", "No local history entry available."),
                banned=item.get("banned_in_india", "Check local regulatory guidance."),
            )

    return None


# =============================================================================

MAX_IMAGE_BYTES = 4 * 1024 * 1024  # 4 MB


@dataclass(frozen=True)
class IngredientKnowledgeEntry:
    aliases: tuple[str, ...]
    e_number: str
    category: str
    risk: int  # 0 (harmless) to 10 (dangerous)
    typical_pct: str
    meaning: str
    safety: str
    history: str
    banned: str


@dataclass
class AnalyzedIngredient:
    id: str
    name: str
    matched_alias: Optional[str]
    e_number: str
    category: str
    risk: Optional[int]
    tier: str  # "safe" | "caution" | "avoid" | "danger" | "unknown"
    badge_text: str
    label_pct: Optional[str]
    typical_pct: str
    meaning: str
    safety: str
    history: str
    banned: str
    similarity: float
    evidence_signal: str  # "mixed" | "emerging" | "limited" | "no-specific-signal"
    confidence: str  # "low" | "medium" | "high"


@dataclass
class SourceRecord:
    id: str
    kind: str  # "research" | "recall"
    publisher: str
    title: str
    summary: str
    date: str
    url: str
    tag: Optional[str] = None


@dataclass
class LocalProfile:
    allergies: list[str] = field(default_factory=list)
    sensitivities: list[str] = field(default_factory=list)
    health_notes: str = ""
    frequency: str = "occasional"  # "occasional" | "weekly" | "daily"


@dataclass
class ProfileAssessment:
    possible_matches: list[str]
    summary: str
    frequency_note: Optional[str]
    needs_profile: bool


@dataclass
class LabelReport:
    product_name: str
    raw_text: str
    score: int
    scale_label: str
    scale_tone: str  # "healthy" | "ok" | "moderate" | "unhealthy" | "danger"
    summary: str
    biggest_concerns: list[str]
    matched_ingredients: list[AnalyzedIngredient]
    unknown_ingredients: list[AnalyzedIngredient]
    allergen_statements: list[str]
    unreadable_notes: list[str]
    overall_confidence: str
    profile_assessment: ProfileAssessment
    sources: list[SourceRecord]
    source_status: dict[str, str]
    scanned_at: str

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    def to_json(self, indent: int = 2) -> str:
        return json.dumps(self.to_dict(), indent=indent, ensure_ascii=False)


# =============================================================================
# 2. INGREDIENT SAFETY KNOWLEDGE BASE (EFSA, FDA, FSSAI, WHO / IARC)
# =============================================================================

INGREDIENT_DB: tuple[IngredientKnowledgeEntry, ...] = (
    IngredientKnowledgeEntry(
        aliases=("sugar", "sucrose", "added sugar"),
        e_number="—",
        category="Sweetener",
        risk=6,
        typical_pct="Often 10–60% in snacks/drinks",
        meaning="Refined sweetener. Gives taste and calories, no nutrients.",
        safety="Not toxic, but excess causes obesity, diabetes, tooth decay. WHO: keep free sugar below 10% of daily calories.",
        history="Refined from sugarcane/beet since the 1800s; consumption exploded with soft drinks and packaged snacks.",
        banned="Not banned anywhere. Sugar taxes exist in UK, Mexico, Saudi Arabia and 50+ countries.",
    ),
    IngredientKnowledgeEntry(
        aliases=("salt", "sodium chloride", "iodised salt", "iodized salt"),
        e_number="—",
        category="Seasoning",
        risk=4,
        typical_pct="0.5–3% typical",
        meaning="Sodium chloride. Taste, preservation, texture.",
        safety="Essential in small amounts; excess raises blood pressure. WHO limit: under 5 g/day.",
        history="Used for thousands of years; iodisation added in the 1900s to prevent goitre.",
        banned="Not banned. High-salt warning labels mandatory in Chile, Mexico and others.",
    ),
    IngredientKnowledgeEntry(
        aliases=("palm oil", "palmolein", "palm fat"),
        e_number="—",
        category="Fat",
        risk=6,
        typical_pct="Often the main fat, 10–35%",
        meaning="Cheap vegetable oil from palm fruit. High in saturated fat (~50%).",
        safety="Raises LDL cholesterol when eaten often. Linked to deforestation.",
        history="Became the world's most used vegetable oil after 2000 because it is cheap and stable.",
        banned="Not banned for health. EU phasing it out of biofuel; some brands/retailers removed it.",
    ),
    IngredientKnowledgeEntry(
        aliases=("hydrogenated vegetable oil", "hydrogenated oil", "vanaspati", "trans fat", "partially hydrogenated"),
        e_number="—",
        category="Fat",
        risk=10,
        typical_pct="Was 10–40% in old snacks/bakery",
        meaning="Oil hardened with hydrogen. Partial hydrogenation creates artificial trans fat.",
        safety="Trans fat is the worst fat: raises bad cholesterol, lowers good, strongly linked to heart disease. WHO wants it eliminated.",
        history="Invented 1901; Crisco/vanaspati spread worldwide, then science proved harm in the 1990s–2000s.",
        banned="Partially hydrogenated oils banned in USA (2018) and EU limit 2%. India (FSSAI): trans fat max 2% of fat since 2022.",
    ),
    IngredientKnowledgeEntry(
        aliases=("refined wheat flour", "maida", "refined flour"),
        e_number="—",
        category="Carbohydrate",
        risk=5,
        typical_pct="Main ingredient in noodles/biscuits, 50–80%",
        meaning="Wheat flour with fibre and nutrients removed. Fast-digesting starch.",
        safety="Spikes blood sugar, low fibre. Fine occasionally, poor as daily staple.",
        history="Roller milling in the 1870s made white flour cheap and popular worldwide.",
        banned="Not banned anywhere.",
    ),
    IngredientKnowledgeEntry(
        aliases=("glucose syrup", "corn syrup", "high fructose corn syrup", "hfcs", "liquid glucose"),
        e_number="—",
        category="Sweetener",
        risk=7,
        typical_pct="5–30% in drinks/candies",
        meaning="Syrup made from corn starch, very sweet, cheap.",
        safety="Linked to obesity, fatty liver and diabetes when consumed in excess.",
        history="HFCS spread in the USA in the 1970s when sugar became expensive.",
        banned="Not banned. EU limits HFCS production; several brands removed it under consumer pressure.",
    ),
    IngredientKnowledgeEntry(
        aliases=("maltodextrin",),
        e_number="—",
        category="Carbohydrate",
        risk=4,
        typical_pct="1–20% as filler/bulking agent",
        meaning="Processed starch powder used as filler, thickener and carrier.",
        safety="Very high glycemic index (higher than sugar). Can disturb gut bacteria in excess.",
        history="Developed mid-1900s for processed foods and sports drinks.",
        banned="Not banned anywhere.",
    ),
    IngredientKnowledgeEntry(
        aliases=("monosodium glutamate", "msg", "e621", "ins 621", "flavour enhancer 621"),
        e_number="E621",
        category="Flavour enhancer",
        risk=3,
        typical_pct="0.1–0.8%",
        meaning="Umami taste enhancer, the savoury 'Chinese salt'.",
        safety="FDA and EFSA rate it safe at normal levels. Headache claims not proven in blind studies. High sodium though.",
        history="Isolated in Japan in 1908 by Kikunae Ikeda; 'Chinese restaurant syndrome' scare began 1968.",
        banned="Not banned anywhere. India requires declaration on label; banned in baby food in many countries.",
    ),
    IngredientKnowledgeEntry(
        aliases=("sodium benzoate", "e211", "ins 211"),
        e_number="E211",
        category="Preservative",
        risk=5,
        typical_pct="0.02–0.1%",
        meaning="Stops mould and bacteria in acidic drinks and sauces.",
        safety="Generally safe, but with vitamin C (ascorbic acid) it can form benzene, a carcinogen — found in some soft drinks in 2006.",
        history="Used since the early 1900s; benzene scare led to reformulation by major cola brands.",
        banned="Not banned; strict limits in EU, USA, India. Not allowed in some children's products.",
    ),
    IngredientKnowledgeEntry(
        aliases=("potassium sorbate", "e202", "ins 202"),
        e_number="E202",
        category="Preservative",
        risk=2,
        typical_pct="0.02–0.2%",
        meaning="Prevents mould/yeast in cheese, sauces, drinks.",
        safety="One of the safer preservatives; body breaks it down like a fatty acid.",
        history="Discovered from rowan berries in the 1850s, industrial use from 1940s.",
        banned="Not banned anywhere; limits apply.",
    ),
    IngredientKnowledgeEntry(
        aliases=("tartrazine", "e102", "ins 102"),
        e_number="E102",
        category="Colour (yellow)",
        risk=6,
        typical_pct="0.001–0.01%",
        meaning="Synthetic lemon-yellow dye in drinks, candies, namkeen.",
        safety="Can trigger hyperactivity in some children and allergy in aspirin-sensitive people.",
        history="Coal-tar dye from 1884. Southampton study (2007) linked azo dyes to child hyperactivity.",
        banned="EU: mandatory warning label 'may affect activity and attention in children'. Restricted in Norway and Austria; allowed in India/USA with limits.",
    ),
    IngredientKnowledgeEntry(
        aliases=("sunset yellow", "e110", "ins 110"),
        e_number="E110",
        category="Colour (orange)",
        risk=6,
        typical_pct="0.001–0.01%",
        meaning="Synthetic orange dye in drinks, jellies, snacks.",
        safety="Same hyperactivity concern as other azo dyes; possible allergy.",
        history="Introduced 1929; part of the 'Southampton Six' dyes studied in 2007.",
        banned="EU warning label required. Banned in Norway/Finland earlier; allowed India/USA with limits.",
    ),
    IngredientKnowledgeEntry(
        aliases=("carmoisine", "azorubine", "e122", "ins 122"),
        e_number="E122",
        category="Colour (red)",
        risk=6,
        typical_pct="0.001–0.01%",
        meaning="Synthetic red dye in jams, drinks, sweets.",
        safety="Azo dye — hyperactivity warning in EU; allergy possible.",
        history="Developed in the 1930s from coal tar chemistry.",
        banned="Banned in USA, Japan, Norway, Sweden. EU warning label. Allowed in India with limits.",
    ),
    IngredientKnowledgeEntry(
        aliases=("ponceau 4r", "e124", "ins 124"),
        e_number="E124",
        category="Colour (red)",
        risk=7,
        typical_pct="0.001–0.01%",
        meaning="Synthetic red dye in drinks and desserts.",
        safety="Azo dye with hyperactivity warning; animal studies raised cancer questions at high doses.",
        history="Used since early 1900s; repeatedly reviewed by EFSA.",
        banned="Banned in USA and Norway. EU warning label + strict limits. Allowed in India with limits.",
    ),
    IngredientKnowledgeEntry(
        aliases=("allura red", "e129", "ins 129", "red 40"),
        e_number="E129",
        category="Colour (red)",
        risk=5,
        typical_pct="0.001–0.01%",
        meaning="Synthetic red dye, common in drinks/candies (Red 40 in USA).",
        safety="EU hyperactivity warning; generally considered safe at limits by FDA/EFSA.",
        history="Approved in USA in 1971 after other red dyes were banned.",
        banned="EU warning label required. Allowed USA/India.",
    ),
    IngredientKnowledgeEntry(
        aliases=("brilliant blue", "e133", "ins 133", "blue 1"),
        e_number="E133",
        category="Colour (blue)",
        risk=4,
        typical_pct="0.001–0.01%",
        meaning="Synthetic blue dye in drinks, candies, ice cream.",
        safety="Poorly absorbed by body; allergy rare. Safer than azo dyes.",
        history="Blue No. 1, approved in USA in 1969.",
        banned="Was banned in several EU countries earlier; now allowed with limits. Allowed India/USA.",
    ),
    IngredientKnowledgeEntry(
        aliases=("titanium dioxide", "e171", "ins 171"),
        e_number="E171",
        category="Colour (white)",
        risk=8,
        typical_pct="0.1–1%",
        meaning="White pigment making candies, gum and sauces look bright white.",
        safety="EFSA (2021): cannot rule out DNA damage from nanoparticles — no longer considered safe in food.",
        history="Used since 1920s in paint, then food. France banned it in food in 2020, EU followed.",
        banned="BANNED in EU since 2022. Still allowed in USA and India (under review).",
    ),
    IngredientKnowledgeEntry(
        aliases=("aspartame", "e951", "ins 951"),
        e_number="E951",
        category="Sweetener",
        risk=6,
        typical_pct="0.02–0.06% (200× sweeter than sugar)",
        meaning="Artificial sweetener in diet drinks and sugar-free gum.",
        safety="WHO/IARC (2023): 'possibly carcinogenic' Group 2B, but JECFA kept safe limit (40 mg/kg/day). Dangerous for people with PKU disorder.",
        history="Discovered 1965; approved 1981 after long controversy.",
        banned="Not banned. Mandatory PKU warning in EU/USA/India.",
    ),
    IngredientKnowledgeEntry(
        aliases=("sucralose", "e955", "ins 955"),
        e_number="E955",
        category="Sweetener",
        risk=4,
        typical_pct="0.01–0.05% (600× sweeter than sugar)",
        meaning="Chlorinated sugar sweetener, heat-stable, used in drinks/baking.",
        safety="Approved by FDA/EFSA. Some studies link heavy use to gut microbiome changes.",
        history="Discovered 1976 in London; approved from 1991 onwards.",
        banned="Not banned anywhere.",
    ),
    IngredientKnowledgeEntry(
        aliases=("acesulfame k", "acesulfame potassium", "e950", "ins 950"),
        e_number="E950",
        category="Sweetener",
        risk=4,
        typical_pct="0.01–0.05%",
        meaning="Artificial sweetener often mixed with aspartame/sucralose.",
        safety="Approved by FDA/EFSA at limits; long-term data debated.",
        history="Discovered 1967 in Germany.",
        banned="Not banned anywhere.",
    ),
    IngredientKnowledgeEntry(
        aliases=("saccharin", "e954", "ins 954"),
        e_number="E954",
        category="Sweetener",
        risk=4,
        typical_pct="0.005–0.03% (300× sweeter than sugar)",
        meaning="Oldest artificial sweetener, slight bitter aftertaste.",
        safety="Once feared carcinogenic; delisted in 2000 after human evidence failed. Safe at limits.",
        history="Discovered 1879; US tried to ban it in 1977, public protest stopped it.",
        banned="Not banned; limits in EU/USA/India.",
    ),
    IngredientKnowledgeEntry(
        aliases=("cyclamate", "e952", "ins 952"),
        e_number="E952",
        category="Sweetener",
        risk=6,
        typical_pct="0.02–0.1%",
        meaning="Artificial sweetener, often mixed with saccharin.",
        safety="Rat bladder cancer findings (1969) led to bans; later reviews in EU found it safe at limits.",
        history="Discovered 1937; banned in USA in 1969 and never re-approved.",
        banned="BANNED in USA. Allowed in EU and 50+ countries. Not permitted in India.",
    ),
    IngredientKnowledgeEntry(
        aliases=("stevia", "steviol glycosides", "e960", "ins 960"),
        e_number="E960",
        category="Sweetener",
        risk=1,
        typical_pct="0.01–0.04% (250× sweeter than sugar)",
        meaning="Sweet extract from stevia plant leaves, zero calories.",
        safety="Considered safe by EFSA/FDA; may slightly lower blood pressure.",
        history="Used in Paraguay for centuries; approved in EU 2011, India 2015.",
        banned="Not banned anywhere.",
    ),
    IngredientKnowledgeEntry(
        aliases=("bha", "butylated hydroxyanisole", "e320", "ins 320"),
        e_number="E320",
        category="Antioxidant",
        risk=7,
        typical_pct="0.005–0.02% of fat",
        meaning="Stops fats/oils from going rancid in snacks, cereals, gum.",
        safety="IARC Group 2B (possibly carcinogenic). California lists it as carcinogen.",
        history="Introduced 1947; animal tumour findings raised alarms from the 1980s.",
        banned="Restricted in Japan and EU (low limits). Allowed USA/India with limits.",
    ),
    IngredientKnowledgeEntry(
        aliases=("bht", "butylated hydroxytoluene", "e321", "ins 321"),
        e_number="E321",
        category="Antioxidant",
        risk=6,
        typical_pct="0.005–0.02% of fat",
        meaning="Preserves fats in cereals, snacks, chewing gum.",
        safety="Mixed evidence: possible hormone/liver effects at high doses.",
        history="Developed 1940s alongside BHA for packaged food shelf life.",
        banned="Restricted in Japan/EU; allowed USA/India with limits.",
    ),
    IngredientKnowledgeEntry(
        aliases=("tbhq", "tert-butylhydroquinone", "e319", "ins 319"),
        e_number="E319",
        category="Antioxidant",
        risk=6,
        typical_pct="0.005–0.02% of fat",
        meaning="Keeps fried snacks and oils from oxidising; common in instant noodles.",
        safety="Safe at legal limits; high doses caused tumours in animal studies.",
        history="Approved in USA 1972; widely used in Asian instant noodles.",
        banned="Not approved in Japan. EU/USA/India allow with strict limits.",
    ),
    IngredientKnowledgeEntry(
        aliases=("sodium nitrite", "e250", "ins 250"),
        e_number="E250",
        category="Preservative",
        risk=8,
        typical_pct="0.005–0.02%",
        meaning="Cures processed meat (sausage, salami, ham) — pink colour, stops botulism.",
        safety="Forms nitrosamines, linked to bowel cancer. WHO: processed meat is Group 1 carcinogen.",
        history="Used in meat curing since early 1900s; cancer link confirmed by WHO in 2015.",
        banned="Not banned, but tightly limited in EU/USA/India. Denmark has extra-strict limits.",
    ),
    IngredientKnowledgeEntry(
        aliases=("potassium bromate", "e924"),
        e_number="E924",
        category="Flour improver",
        risk=9,
        typical_pct="0.001–0.005% in bread flour",
        meaning="Makes bread dough stronger and loaf bigger.",
        safety="IARC Group 2B carcinogen; kidney damage in animals.",
        history="Used since 1914. CSE India found it in bread in 2016, causing national controversy.",
        banned="BANNED in EU, Canada, China, Brazil and INDIA (FSSAI, 2016). Still allowed in USA (California warning).",
    ),
    IngredientKnowledgeEntry(
        aliases=("carrageenan", "e407", "ins 407"),
        e_number="E407",
        category="Thickener",
        risk=5,
        typical_pct="0.1–1%",
        meaning="Seaweed extract thickening ice cream, chocolate milk, desserts.",
        safety="Food-grade form approved, but gut inflammation concerns; degraded form (poligeenan) is harmful.",
        history="Used in Ireland for centuries; industrial use from 1930s.",
        banned="Banned in EU infant formula. Allowed elsewhere with limits.",
    ),
    IngredientKnowledgeEntry(
        aliases=("xanthan gum", "e415", "ins 415"),
        e_number="E415",
        category="Thickener",
        risk=1,
        typical_pct="0.05–0.5%",
        meaning="Fermentation-made gum giving sauces smooth thickness.",
        safety="Considered safe; large amounts can cause bloating.",
        history="Discovered 1960s in US agriculture labs.",
        banned="Not banned anywhere.",
    ),
    IngredientKnowledgeEntry(
        aliases=("guar gum", "e412", "ins 412"),
        e_number="E412",
        category="Thickener",
        risk=1,
        typical_pct="0.1–1%",
        meaning="Guar bean powder, thickens ice cream and sauces. India is top producer.",
        safety="Safe; a soluble fibre. Excess may cause gas.",
        history="Traditional Indian crop; global food use from 1950s.",
        banned="Not banned anywhere.",
    ),
    IngredientKnowledgeEntry(
        aliases=("lecithin", "soya lecithin", "soy lecithin", "e322", "ins 322"),
        e_number="E322",
        category="Emulsifier",
        risk=1,
        typical_pct="0.1–0.5%",
        meaning="Helps oil and water mix; keeps chocolate smooth.",
        safety="Safe; also a nutrient (choline source).",
        history="Isolated from egg yolk in 1845; now mostly from soy/sunflower.",
        banned="Not banned anywhere.",
    ),
    IngredientKnowledgeEntry(
        aliases=("citric acid", "e330", "ins 330"),
        e_number="E330",
        category="Acidity regulator",
        risk=1,
        typical_pct="0.1–1%",
        meaning="Sour taste + preservation, same acid as in lemons.",
        safety="Safe; excess may erode tooth enamel in fizzy drinks.",
        history="Isolated from lemons in 1784; now made by fermentation.",
        banned="Not banned anywhere.",
    ),
    IngredientKnowledgeEntry(
        aliases=("phosphoric acid", "e338", "ins 338"),
        e_number="E338",
        category="Acidity regulator",
        risk=5,
        typical_pct="0.05–0.1% in colas",
        meaning="Sharp tangy acid in cola drinks; stops mould.",
        safety="Linked to lower bone density and tooth erosion with heavy cola intake.",
        history="Used in Coca-Cola since the 1900s.",
        banned="Not banned; limits apply.",
    ),
    IngredientKnowledgeEntry(
        aliases=("caffeine",),
        e_number="—",
        category="Stimulant",
        risk=4,
        typical_pct="30–80 mg per energy drink can",
        meaning="Stimulant in coffee, tea, cola, energy drinks.",
        safety="Safe up to ~400 mg/day for adults. Not recommended for children/pregnancy in excess.",
        history="Coffee/tea use for 1000+ years; isolated chemically in 1819.",
        banned="Not banned. EU requires 'high caffeine content' warning above 150 mg/L.",
    ),
    IngredientKnowledgeEntry(
        aliases=("taurine",),
        e_number="—",
        category="Amino acid",
        risk=2,
        typical_pct="0.1–0.4% in energy drinks",
        meaning="Amino acid added to energy drinks for marketing/performance claims.",
        safety="EFSA found no safety concern at energy-drink levels.",
        history="First isolated from ox bile in 1827; energy drink use from 1987 (Red Bull).",
        banned="Was restricted in France/Denmark earlier; now allowed in EU. Allowed India.",
    ),
    IngredientKnowledgeEntry(
        aliases=("caramel colour", "caramel color", "e150d", "ins 150d", "e150", "ins 150"),
        e_number="E150d",
        category="Colour (brown)",
        risk=4,
        typical_pct="0.05–0.5%",
        meaning="Brown colour in colas, sauces, baked goods. E150d is ammonia-processed.",
        safety="E150d can contain 4-MEI, a possible carcinogen; levels regulated.",
        history="One of the oldest food colours; 4-MEI scare in colas in 2011–2014.",
        banned="Not banned; 4-MEI limits in California (Prop 65) and EU.",
    ),
    IngredientKnowledgeEntry(
        aliases=("annatto", "e160b", "ins 160b"),
        e_number="E160b",
        category="Colour (natural)",
        risk=1,
        typical_pct="0.001–0.05%",
        meaning="Natural orange-yellow colour from achiote seeds.",
        safety="Generally safe; rare allergy.",
        history="Used by indigenous peoples of the Americas for centuries.",
        banned="Not banned anywhere.",
    ),
    IngredientKnowledgeEntry(
        aliases=("mono and diglycerides", "monoglycerides", "e471", "ins 471", "emulsifier 471"),
        e_number="E471",
        category="Emulsifier",
        risk=3,
        typical_pct="0.1–0.5%",
        meaning="Keeps bread soft, ice cream creamy, prevents oil separation.",
        safety="Approved safe; a 2023 study linked high emulsifier intake to heart disease risk.",
        history="Industrial use from 1930s in margarine and bakery.",
        banned="Not banned anywhere.",
    ),
    IngredientKnowledgeEntry(
        aliases=("silicon dioxide", "e551", "ins 551", "anticaking agent 551"),
        e_number="E551",
        category="Anti-caking",
        risk=3,
        typical_pct="0.1–2% in spice/powder mixes",
        meaning="Stops powders (spices, coffee, masala) from clumping.",
        safety="EFSA asked for more nanoparticle data; currently allowed.",
        history="Sand-derived; food use expanded with instant mixes.",
        banned="Not banned; under review in EU.",
    ),
    IngredientKnowledgeEntry(
        aliases=(
            "disodium guanylate",
            "e627",
            "ins 627",
            "disodium inosinate",
            "e631",
            "ins 631",
            "flavour enhancer 627",
            "flavour enhancer 631",
        ),
        e_number="E627/E631",
        category="Flavour enhancer",
        risk=3,
        typical_pct="0.01–0.05%",
        meaning="Umami boosters used with MSG in noodles, soups, chips.",
        safety="Safe at limits; avoid for gout patients (purines). Not for babies.",
        history="Derived from yeast/meat extracts research in Japan, 1900s.",
        banned="Not banned; banned in baby food in many countries.",
    ),
    IngredientKnowledgeEntry(
        aliases=("sodium bicarbonate", "baking soda", "e500", "ins 500"),
        e_number="E500",
        category="Raising agent",
        risk=1,
        typical_pct="0.1–1%",
        meaning="Makes biscuits/cakes rise; also antacid.",
        safety="Safe; adds sodium.",
        history="Used since 1840s in home and industrial baking.",
        banned="Not banned anywhere.",
    ),
    IngredientKnowledgeEntry(
        aliases=("whey", "whey powder", "milk solids", "skimmed milk powder"),
        e_number="—",
        category="Dairy",
        risk=1,
        typical_pct="1–20%",
        meaning="Milk protein/solids for nutrition, taste and texture.",
        safety="Nutritious; issue only for milk allergy/lactose intolerance.",
        history="Cheese by-product turned protein supplement industry after 1970s.",
        banned="Not banned anywhere.",
    ),
    IngredientKnowledgeEntry(
        aliases=("cocoa", "cocoa powder", "cocoa butter"),
        e_number="—",
        category="Natural",
        risk=1,
        typical_pct="1–30% in chocolate",
        meaning="From cacao beans; flavour, colour, antioxidants.",
        safety="Safe; contains small caffeine/theobromine. Watch added sugar in chocolate.",
        history="Used by Maya/Aztec civilisations 3000+ years ago.",
        banned="Not banned anywhere.",
    ),
    IngredientKnowledgeEntry(
        aliases=("erythritol", "e968", "ins 968"),
        e_number="E968",
        category="Sweetener",
        risk=3,
        typical_pct="1–10% in sugar-free products",
        meaning="Sugar alcohol sweetener, near-zero calories.",
        safety="Approved safe; a 2023 study linked high blood levels to clot risk — research ongoing.",
        history="Discovered 1848; commercial use from 1990s.",
        banned="Not banned anywhere.",
    ),
    IngredientKnowledgeEntry(
        aliases=("sorbitol", "e420", "ins 420"),
        e_number="E420",
        category="Sweetener",
        risk=2,
        typical_pct="1–15% in sugar-free gum/candy",
        meaning="Sugar alcohol sweetener and humectant.",
        safety="Safe; excess causes laxative effect (label warning required).",
        history="Found in rowan berries 1872; industrial sweetener from 1900s.",
        banned="Not banned anywhere.",
    ),
    IngredientKnowledgeEntry(
        aliases=("propylene glycol", "e1520", "ins 1520"),
        e_number="E1520",
        category="Humectant",
        risk=4,
        typical_pct="0.1–1%",
        meaning="Keeps food moist; carries flavours/colours.",
        safety="Approved at limits; also used in antifreeze/vape liquid, which worries consumers.",
        history="Industrial chemical adopted into food in mid-1900s.",
        banned="Banned in cat food (EU/USA); allowed in human food with limits.",
    ),
    IngredientKnowledgeEntry(
        aliases=("sudan dye", "sudan i", "sudan red"),
        e_number="—",
        category="Illegal dye",
        risk=10,
        typical_pct="Illegal — should be 0%",
        meaning="Industrial red dye sometimes illegally added to chilli powder/palm oil.",
        safety="Carcinogenic. Never safe in food.",
        history="2003–2005 Sudan dye scandals forced EU-wide testing of spices.",
        banned="BANNED in food everywhere, including India and EU.",
    ),
    IngredientKnowledgeEntry(
        aliases=("rhodamine b",),
        e_number="—",
        category="Illegal dye",
        risk=10,
        typical_pct="Illegal — should be 0%",
        meaning="Bright pink industrial dye illegally used in sweets/cotton candy.",
        safety="Toxic, possible carcinogen. Never safe in food.",
        history="Repeated FSSAI crackdowns in India on coloured sweets and cotton candy.",
        banned="BANNED in food in India and most countries.",
    ),
    IngredientKnowledgeEntry(
        aliases=("mineral oil", "liquid paraffin"),
        e_number="—",
        category="Glazing agent",
        risk=6,
        typical_pct="Trace–0.5%",
        meaning="Shine/coating on candies, dried fruit; also packaging contamination.",
        safety="MOSH/MOAH fractions can accumulate in body; MOAH possibly carcinogenic.",
        history="EU monitoring since 2017 after contamination found in cereals/chocolate.",
        banned="Not fully banned; EU limits and monitoring; FSSAI restricts use.",
    ),
    IngredientKnowledgeEntry(
        aliases=("refined soybean oil", "soybean oil", "sunflower oil", "rice bran oil", "vegetable oil", "edible vegetable oil"),
        e_number="—",
        category="Fat",
        risk=3,
        typical_pct="Often 10–35% in fried snacks",
        meaning="Common cooking/frying oils.",
        safety="Better than palm/trans fat; problem is quantity and repeated frying (oxidised oil).",
        history="Refined seed oils became dominant after 1950s.",
        banned="Not banned anywhere.",
    ),
    IngredientKnowledgeEntry(
        aliases=("dextrose", "glucose"),
        e_number="—",
        category="Sweetener",
        risk=5,
        typical_pct="1–20%",
        meaning="Pure glucose sugar, fast energy, browning.",
        safety="Same issues as sugar: spikes blood glucose.",
        history="Industrial starch hydrolysis product since 1800s.",
        banned="Not banned anywhere.",
    ),
    IngredientKnowledgeEntry(
        aliases=("fructose",),
        e_number="—",
        category="Sweetener",
        risk=6,
        typical_pct="1–20%",
        meaning="Fruit sugar, very sweet; added form stresses the liver.",
        safety="Excess linked to fatty liver and gout. Whole fruit fructose is fine (with fibre).",
        history="Crystalline fructose marketed as 'healthy sugar' in 1970s — later debunked.",
        banned="Not banned anywhere.",
    ),
)

REGULATORY_SOURCES: tuple[SourceRecord, ...] = (
    SourceRecord(
        id="src-off",
        kind="research",
        publisher="Open Food Facts",
        title="Open Food Facts — open product & additive database",
        summary="Community-maintained database of packaged food ingredients and Nutri-Score ratings.",
        date="Live",
        url="https://world.openfoodfacts.org",
    ),
    SourceRecord(
        id="src-efsa",
        kind="research",
        publisher="EFSA",
        title="European Food Safety Authority — food additive safety opinions",
        summary="Scientific risk assessments and acceptable daily intake reviews for EU food additives.",
        date="Reference",
        url="https://www.efsa.europa.eu/en/topics/topic/food-additives",
    ),
    SourceRecord(
        id="src-fda",
        kind="research",
        publisher="US FDA",
        title="Food Additives & GRAS substances",
        summary="US Food and Drug Administration regulatory status for food ingredients and colour additives.",
        date="Reference",
        url="https://www.fda.gov/food/food-ingredients-packaging/food-additives",
    ),
    SourceRecord(
        id="src-fssai",
        kind="research",
        publisher="FSSAI (India)",
        title="Food Safety and Standards Authority of India — standards & restrictions",
        summary="Indian food safety limits, mandatory declarations, and banned substance notices.",
        date="Reference",
        url="https://www.fssai.gov.in",
    ),
    SourceRecord(
        id="src-who",
        kind="research",
        publisher="WHO / IARC",
        title="Carcinogen classifications & sugar/salt dietary guidelines",
        summary="World Health Organization guidance on free sugars, sodium, trans fats, and IARC hazard groups.",
        date="Reference",
        url="https://www.who.int/news-room/fact-sheets/detail/healthy-diet",
    ),
)

ALLERGEN_GROUPS: tuple[tuple[str, ...], ...] = (
    ("milk", "dairy", "whey", "casein", "lactose", "butter", "cream"),
    ("peanut", "peanuts"),
    ("tree nut", "nuts", "nut", "almond", "walnut", "cashew", "pecan", "pistachio", "hazelnut"),
    ("egg", "eggs", "albumin"),
    ("wheat", "gluten", "barley", "rye"),
    ("soy", "soya", "soybean"),
    ("sesame", "tahini"),
    ("fish", "anchovy", "cod", "salmon"),
    ("shellfish", "shrimp", "crab", "lobster"),
)


def _load_indian_dataset():
    """Load India banned list from local file"""
    path = os.path.join(os.path.dirname(__file__), "india_ingredients.json")
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {"ingredients": []}


INDIA_DATA = _load_indian_dataset()


def _format_indian_banned(item: dict[str, Any]) -> str:
    explicit = item.get("banned") or item.get("status")
    if isinstance(explicit, str) and explicit.strip():
        return explicit.strip()
    countries = item.get("banned_countries")
    country_text = ", ".join(str(c).strip() for c in countries if str(c).strip()) if isinstance(countries, list) else ""
    if item.get("banned_in_india"):
        return f"BANNED in India ({country_text})." if country_text else "BANNED in India."
    if country_text:
        return f"Banned/restricted in: {country_text}."
    return "Restricted / banned in India (FSSAI dataset)."


def _build_indian_entries(data: Any) -> tuple[IngredientKnowledgeEntry, ...]:
    """Convert entries from INDIA_DATA['ingredients'] into IngredientKnowledgeEntry objects."""
    raw_items = data.get("ingredients", []) if isinstance(data, dict) else []
    entries: list[IngredientKnowledgeEntry] = []
    for item in raw_items:
        if isinstance(item, str):
            name = item.strip().lower()
            if not name:
                continue
            entries.append(
                IngredientKnowledgeEntry(
                    aliases=(name,),
                    e_number="—",
                    category="FSSAI / India list",
                    risk=9,
                    typical_pct="Restricted / banned in food",
                    meaning="Listed in local India banned/restricted ingredients dataset.",
                    safety="Flagged under Indian food safety guidance; verify package compliance.",
                    history="Loaded from india_ingredients.json.",
                    banned="Restricted / banned in India (FSSAI dataset).",
                )
            )
        elif isinstance(item, dict):
            raw_aliases = item.get("aliases") or item.get("n") or []
            if isinstance(raw_aliases, str):
                raw_aliases = [raw_aliases]
            name = str(item.get("name") or "").strip()
            aliases = tuple(
                dict.fromkeys(
                    a.strip().lower()
                    for a in ([name, *raw_aliases] if name else raw_aliases)
                    if isinstance(a, str) and a.strip()
                )
            )
            if not aliases:
                continue
            risk_val = item.get("risk", 9)
            try:
                risk_int = max(0, min(10, int(risk_val)))
            except (TypeError, ValueError):
                risk_int = 9
            entries.append(
                IngredientKnowledgeEntry(
                    aliases=aliases,
                    e_number=str(item.get("e_number") or item.get("e") or "—"),
                    category=str(item.get("category") or item.get("cat") or "FSSAI / India list"),
                    risk=risk_int,
                    typical_pct=str(item.get("typical_pct") or item.get("pct") or "Restricted / regulated"),
                    meaning=str(item.get("meaning") or "Listed in local India ingredients dataset."),
                    safety=str(item.get("safety") or item.get("safe") or "Flagged under Indian food safety guidance."),
                    history=str(item.get("history") or "Loaded from india_ingredients.json."),
                    banned=_format_indian_banned(item),
                )
            )
    return tuple(entries)


def _merge_indian_dataset(
    base_db: tuple[IngredientKnowledgeEntry, ...],
    data: Any,
) -> tuple[IngredientKnowledgeEntry, ...]:
    """Merge INDIA_DATA entries with INGREDIENT_DB without duplicating existing aliases."""
    existing_aliases = {alias.lower() for entry in base_db for alias in entry.aliases}
    extra = tuple(
        entry
        for entry in _build_indian_entries(data)
        if not any(alias.lower() in existing_aliases for alias in entry.aliases)
    )
    return base_db + extra


COMBINED_INGREDIENT_DB: tuple[IngredientKnowledgeEntry, ...] = _merge_indian_dataset(INGREDIENT_DB, INDIA_DATA)


# =============================================================================
# 3. ML FUZZY MATCHING & RISK SCORING ALGORITHM
# =============================================================================

def _normalize_text(value: str) -> str:
    cleaned = re.sub(r"[^a-z0-9%.,() ]+", " ", value.lower())
    return re.sub(r"\s+", " ", cleaned).strip()


def _clean_token(value: str) -> str:
    cleaned = re.sub(r"[^a-z0-9]+", " ", value.lower())
    return re.sub(r"\s+", " ", cleaned).strip()


def trigram_cosine_similarity(a: str, b: str) -> float:
    """Character 3-gram cosine similarity for OCR-resilient ingredient matching."""
    s1 = f"  {_clean_token(a)}  "
    s2 = f"  {_clean_token(b)}  "
    if len(s1) < 5 or len(s2) < 5:
        return 0.0

    map1: dict[str, int] = {}
    for i in range(len(s1) - 2):
        tri = s1[i : i + 3]
        map1[tri] = map1.get(tri, 0) + 1

    map2: dict[str, int] = {}
    for i in range(len(s2) - 2):
        tri = s2[i : i + 3]
        map2[tri] = map2.get(tri, 0) + 1

    dot = sum(v * map2[k] for k, v in map1.items() if k in map2)
    mag1 = sum(v * v for v in map1.values())
    mag2 = sum(v * v for v in map2.values())
    if mag1 == 0 or mag2 == 0:
        return 0.0
    return dot / (math.sqrt(mag1) * math.sqrt(mag2))


def levenshtein_similarity(a: str, b: str) -> float:
    """Normalized Levenshtein similarity (1 - edit_distance / max_len) for OCR typos."""
    s1 = _clean_token(a)
    s2 = _clean_token(b)
    len1, len2 = len(s1), len(s2)
    if len1 == 0 or len2 == 0:
        return 0.0

    prev = list(range(len2 + 1))
    for i in range(1, len1 + 1):
        curr = [i]
        for j in range(1, len2 + 1):
            cost = 0 if s1[i - 1] == s2[j - 1] else 1
            curr.append(min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost))
        prev = curr
    return 1.0 - (prev[len2] / max(len1, len2))


def fuzzy_similarity(a: str, b: str) -> float:
    """Hybrid character trigram cosine + Levenshtein similarity."""
    return max(trigram_cosine_similarity(a, b), levenshtein_similarity(a, b))


def get_risk_tier(risk: Optional[int]) -> tuple[str, str]:
    if risk is None:
        return "unknown", "Verify"
    if risk <= 2:
        return "safe", "Safe"
    if risk <= 4:
        return "caution", "Caution"
    if risk <= 7:
        return "avoid", "Avoid / limit"
    return "danger", "Dangerous"


def get_scale_label(score: int) -> tuple[str, str]:
    if score >= 80:
        return "Healthy", "healthy"
    if score >= 60:
        return "Mostly OK", "ok"
    if score >= 40:
        return "Moderate — eat occasionally", "moderate"
    if score >= 20:
        return "Unhealthy — limit strongly", "unhealthy"
    return "Very unhealthy — avoid", "danger"


def _to_evidence_signal(risk: Optional[int]) -> str:
    if risk is None:
        return "limited"
    if risk >= 6:
        return "mixed"
    if risk >= 3:
        return "emerging"
    return "no-specific-signal"


def _to_confidence(similarity: float) -> str:
    if similarity >= 0.95:
        return "high"
    if similarity >= 0.72:
        return "medium"
    return "low"


def _capitalize(value: str) -> str:
    return value[0].upper() + value[1:] if value else value


def analyze_ingredients_text(
    raw_text: str,
    product_name: str = "Analyzed label",
) -> tuple[list[AnalyzedIngredient], list[AnalyzedIngredient], int, str, str, str, list[str]]:
    """
    Core ML / heuristic ingredient analyzer.
    Returns (matched, unknown, score, scale_label, scale_tone, summary, biggest_concerns).
    """
    trimmed = raw_text.strip()
    normalized_full = f" {_normalize_text(trimmed)} "

    matched_by_entry: dict[IngredientKnowledgeEntry, AnalyzedIngredient] = {}

    # 1. Exact/substring alias scan across full normalized text + printed % extraction
    for entry in COMBINED_INGREDIENT_DB:
        for alias in entry.aliases:
            idx = normalized_full.find(alias)
            if idx != -1:
                after_idx = idx + len(alias)
                sep_positions = [normalized_full.find(sep, after_idx) for sep in (",", ";")]
                valid_seps = [p for p in sep_positions if p != -1]
                segment_end = min(valid_seps) if valid_seps else after_idx + 16
                near = normalized_full[idx : min(segment_end, after_idx + 16)]
                pct_match = re.search(r"(\d+(?:\.\d+)?)\s*%", near)
                tier, badge = get_risk_tier(entry.risk)
                matched_by_entry[entry] = AnalyzedIngredient(
                    id=f"{entry.e_number}-{alias}",
                    name=_capitalize(alias),
                    matched_alias=alias,
                    e_number=entry.e_number,
                    category=entry.category,
                    risk=entry.risk,
                    tier=tier,
                    badge_text=badge,
                    label_pct=f"{pct_match.group(1)}% (printed on label)" if pct_match else None,
                    typical_pct=entry.typical_pct,
                    meaning=entry.meaning,
                    safety=entry.safety,
                    history=entry.history,
                    banned=entry.banned,
                    similarity=1.0,
                    evidence_signal=_to_evidence_signal(entry.risk),
                    confidence=_to_confidence(1.0),
                )
                break

    # 2. Tokenize comma/semicolon-separated parts for fuzzy OCR matching + unknown list
    raw_parts = [
        re.sub(r"\(.*?\)", "", p).strip()
        for p in re.split(r"[,;•\n]", trimmed)
    ]
    raw_parts = [
        p for p in raw_parts
        if 2 < len(p) < 55 and not re.match(r"^ingredients?\b", p, flags=re.IGNORECASE)
    ]

    unknown: list[AnalyzedIngredient] = []
    seen_unknown: set[str] = set()

    for part in raw_parts:
        clean_part = _clean_token(part)
        if not clean_part:
            continue

        covered_by_exact = any(
            _clean_token(alias) in clean_part
            for entry in matched_by_entry
            for alias in entry.aliases
        )
        if covered_by_exact:
            continue

        best_entry: Optional[IngredientKnowledgeEntry] = None
        best_alias = ""
        best_sim = 0.0

        for entry in COMBINED_INGREDIENT_DB:
            if entry in matched_by_entry:
                continue
            for alias in entry.aliases:
                if len(alias) < 4:
                    continue
                sim = fuzzy_similarity(clean_part, alias)
                if sim > best_sim:
                    best_sim = sim
                    best_entry = entry
                    best_alias = alias

        if best_entry is not None and best_sim >= 0.72:
            pct_match = re.search(r"(\d+(?:\.\d+)?)\s*%", part)
            tier, badge = get_risk_tier(best_entry.risk)
            clean_display = re.sub(r"\s*\d+(?:\.\d+)?\s*%", "", part).strip()
            matched_by_entry[best_entry] = AnalyzedIngredient(
                id=f"{best_entry.e_number}-{best_alias}",
                name=_capitalize(clean_display),
                matched_alias=best_alias,
                e_number=best_entry.e_number,
                category=best_entry.category,
                risk=best_entry.risk,
                tier=tier,
                badge_text=badge,
                label_pct=f"{pct_match.group(1)}% (printed on label)" if pct_match else None,
                typical_pct=best_entry.typical_pct,
                meaning=best_entry.meaning,
                safety=best_entry.safety,
                history=best_entry.history,
                banned=best_entry.banned,
                similarity=round(best_sim, 2),
                evidence_signal=_to_evidence_signal(best_entry.risk),
                confidence=_to_confidence(best_sim),
            )
            continue

        # Fallback: Check India dataset for ingredients not in main DB (offline mode)
        india_match = _lookup_ingredient_in_databases(clean_part)
        if india_match is not None:
            tier, badge = get_risk_tier(india_match.risk)
            matched_by_entry[india_match] = AnalyzedIngredient(
                id=f"{india_match.e_number}-{india_match.name}",
                name=_capitalize(clean_part),
                matched_alias=india_match.name,
                e_number=india_match.e_number,
                category=india_match.category,
                risk=india_match.risk,
                tier=tier,
                badge_text=badge,
                label_pct=None,
                typical_pct=india_match.typical_pct,
                meaning=india_match.meaning,
                safety=india_match.safety,
                history=india_match.history,
                banned=india_match.banned,
                similarity=1.0,
                evidence_signal=_to_evidence_signal(india_match.risk),
                confidence="medium",
            )
            continue

        if clean_part not in seen_unknown and len(unknown) < 12:
            seen_unknown.add(clean_part)
            unknown.append(
                AnalyzedIngredient(
                    id=f"unknown-{clean_part}",
                    name=_capitalize(part),
                    matched_alias=None,
                    e_number="—",
                    category="Unclassified",
                    risk=None,
                    tier="unknown",
                    badge_text="Verify",
                    label_pct=None,
                    typical_pct="Not in local safety database",
                    meaning="Not in the local additive/ingredient knowledge base yet.",
                    safety="Verify with Open Food Facts or the package nutrition panel.",
                    history="No local history entry.",
                    banned="Check local regulatory guidance.",
                    similarity=0.0,
                    evidence_signal="limited",
                    confidence="low",
                )
            )

    matched = sorted(matched_by_entry.values(), key=lambda x: x.risk or 0, reverse=True)

    penalty = sum((item.risk or 0) * 2.4 for item in matched)
    score = max(2, min(98, round(100 - penalty))) if matched else 50
    scale_label, scale_tone = get_scale_label(score)
    biggest_concerns = [item.name for item in matched if (item.risk or 0) >= 4][:3]

    if matched:
        if biggest_concerns:
            summary = (
                f"Score based on {len(matched)} recognised ingredients. "
                f"Biggest concerns: {', '.join(biggest_concerns)}."
            )
        else:
            summary = f"Score based on {len(matched)} recognised ingredients with low risk signals."
    else:
        summary = "No known ingredients recognised — score is neutral. Check the text and try again."

    return matched, unknown, score, scale_label, scale_tone, summary, biggest_concerns


# =============================================================================
# 4. LOCAL ALLERGY & SENSITIVITY PROFILE CHECK
# =============================================================================

def _terms_match(profile_term: str, text: str) -> bool:
    term = _clean_token(profile_term)
    candidate = _clean_token(text)
    if not term or len(term) < 2 or not candidate:
        return False
    if candidate == term or term in candidate:
        return True
    for group in ALLERGEN_GROUPS:
        if any(_clean_token(item) == term for item in group):
            return any(_clean_token(item) in candidate for item in group)
    return False


def assess_profile(
    ingredients: Iterable[AnalyzedIngredient],
    allergen_statements: Iterable[str],
    profile: Optional[LocalProfile],
) -> ProfileAssessment:
    prof = profile or LocalProfile()
    saved_terms = [t.strip() for t in [*prof.allergies, *prof.sensitivities] if len(t.strip()) > 1]
    label_texts = [f"{item.name} {item.meaning} {item.category}" for item in ingredients]
    label_texts.extend(allergen_statements)

    possible_matches: list[str] = []
    seen: set[str] = set()
    for term in saved_terms:
        if any(_terms_match(term, text) for text in label_texts) and term not in seen:
            seen.add(term)
            possible_matches.append(term)

    if possible_matches:
        summary = (
            f"Possible profile match: {', '.join(possible_matches)}. "
            "Check the full package and contact a qualified professional before consuming if this may affect you."
        )
    elif not saved_terms:
        summary = "No allergy or sensitivity details are saved, so a personal match check was not possible."
    else:
        summary = "No direct match to your saved allergies or sensitivities was detected. This is not a safety clearance."

    freq = prof.frequency
    if freq == "daily":
        frequency_note = (
            "You marked this as a daily-use pattern. The label does not show ingredient amounts, "
            "so cumulative exposure cannot be estimated here."
        )
    elif freq == "weekly":
        frequency_note = "You marked this as a weekly-use pattern. Ingredient amounts are not available from this label scan."
    else:
        frequency_note = None

    return ProfileAssessment(
        possible_matches=possible_matches,
        summary=summary,
        frequency_note=frequency_note,
        needs_profile=len(saved_terms) == 0,
    )


# =============================================================================
# 5. EXTERNAL EVIDENCE ENRICHMENT (PubMed + U.S. FDA Recalls)
# =============================================================================

def _fetch_json(url: str, timeout: int = 10) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": "Purity-CoreAlgo/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def search_pubmed(ingredient_names: list[str]) -> list[SourceRecord]:
    clean_terms = []
    for name in ingredient_names[:6]:
        if name.strip():
            sanitized = re.sub(r'["\\]', " ", name)[:80]
            clean_terms.append(f'"{sanitized}"[Title/Abstract]')
    terms = " OR ".join(clean_terms)
    if not terms:
        return []
    query = f"({terms}) AND (food[Title/Abstract] OR dietary[Title/Abstract] OR additive[Title/Abstract] OR safety[Title/Abstract])"
    params = urllib.parse.urlencode(
        {
            "db": "pubmed",
            "term": query,
            "retmax": "5",
            "retmode": "json",
            "sort": "pub+date",
            "datetype": "pdat",
            "reldate": "1825",
            "tool": "Purity",
        }
    )
    search_json = _fetch_json(f"https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?{params}")
    ids = (search_json.get("esearchresult", {}).get("idlist") or [])[:5]
    if not ids:
        return []

    summary_params = urllib.parse.urlencode(
        {"db": "pubmed", "id": ",".join(ids), "retmode": "json", "tool": "Purity"}
    )
    summary_json = _fetch_json(
        f"https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?{summary_params}"
    )
    entries = summary_json.get("result", {})

    records: list[SourceRecord] = []
    for pid in ids:
        entry = entries.get(pid)
        if not isinstance(entry, dict):
            continue
        raw_title = str(entry.get("title") or "PubMed article")
        title = re.sub(r"<[^>]*>", "", raw_title)[:240]
        journal = str(entry.get("fulljournalname") or "PubMed")
        pubdate = str(entry.get("pubdate") or "Date not supplied")
        authors_raw = entry.get("authors") or []
        authors = ", ".join(
            str(a.get("name")) for a in authors_raw[:2] if isinstance(a, dict) and a.get("name")
        )
        summary = (
            f"Recent indexed research by {authors}. Review the article for its methods, population, and limitations."
            if authors
            else "Recent indexed research. Review the article for its methods, population, and limitations."
        )
        records.append(
            SourceRecord(
                id=f"pubmed-{pid}",
                kind="research",
                publisher=journal,
                title=title,
                summary=summary,
                date=pubdate,
                url=f"https://pubmed.ncbi.nlm.nih.gov/{urllib.parse.quote(str(pid))}/",
            )
        )
    return records


def _format_yyyymmdd(value: Any) -> str:
    raw = value if isinstance(value, str) else ""
    if re.fullmatch(r"\d{8}", raw):
        return f"{raw[:4]}-{raw[4:6]}-{raw[6:8]}"
    return raw or "Date not supplied"


def search_fda_recalls(product_name: str) -> list[SourceRecord]:
    query_text = re.sub(r'["\\]', " ", product_name.strip())
    query_text = re.sub(r"[^\w\s-]", " ", query_text)
    query_text = re.sub(r"\s+", " ", query_text).strip()[:100]
    if len(query_text) < 3:
        return []
    params = urllib.parse.urlencode(
        {
            "search": f'product_description:"{query_text}"',
            "sort": "report_date:desc",
            "limit": "3",
        }
    )
    url = f"https://api.fda.gov/food/enforcement.json?{params}"
    try:
        data = _fetch_json(url)
    except urllib.error.HTTPError as err:
        if err.code == 404:
            return []
        raise

    results = (data.get("results") or [])[:3]
    records: list[SourceRecord] = []
    for idx, item in enumerate(results):
        desc = str(item.get("product_description") or "Food product recall")
        reason = str(item.get("reason_for_recall") or "Recall reason not supplied")
        firm = str(item.get("recalling_firm") or "FDA enforcement record")
        classification = str(item.get("classification") or "Classification not supplied")
        report_date = _format_yyyymmdd(item.get("report_date"))
        recall_no = str(item.get("recall_number") or (idx + 1))
        ellipsis = "…" if len(reason) > 420 else ""
        records.append(
            SourceRecord(
                id=f"fda-{recall_no}",
                kind="recall",
                publisher="U.S. FDA · openFDA",
                title=f"{firm}: {desc}"[:240],
                summary=f"{reason[:420]}{ellipsis} · {classification}",
                date=report_date,
                url=url,
                tag=classification,
            )
        )
    return records


# =============================================================================
# 6. PHOTO VALIDATION & PLUGGABLE VISION / OCR EXTRACTOR
# =============================================================================

VisionCallback = Callable[[bytes, str], dict[str, Any]]


def detect_and_validate_image(image_bytes: bytes) -> str:
    """Validates image byte size and magic bytes; returns MIME type."""
    if not image_bytes or len(image_bytes) > MAX_IMAGE_BYTES:
        raise ValueError("Image must be non-empty and smaller than 4 MB.")
    if image_bytes[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if image_bytes[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if image_bytes[:4] == b"RIFF" and image_bytes[8:12] == b"WEBP":
        return "image/webp"
    raise ValueError("Unsupported image format. Use JPEG, PNG, or WebP.")


def _default_ocr_or_vision_extractor(image_bytes: bytes, mime_type: str) -> dict[str, Any]:
    """
    Default photo -> structured label extractor.
    1) If GEMINI_API_KEY is set, calls Gemini Vision REST API.
    2) Otherwise, tries local pytesseract + Pillow OCR if installed.
    Replace or pass your own `vision_fn(image_bytes, mime_type)` to plug in any custom ML model!
    """
    gemini_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if gemini_key:
        model = os.environ.get("GEMINI_MODEL", "gemini-2.5-flash")
        b64 = base64.b64encode(image_bytes).decode("ascii")
        prompt = (
            "Read this packaged-food label carefully. Return ONLY one JSON object with keys: "
            "productName (string), ingredientsText (string, comma-separated ingredients), "
            "allergenStatements (list of strings), unreadableNotes (list of strings), "
            "overallConfidence ('low'|'medium'|'high')."
        )
        payload = json.dumps(
            {
                "contents": [
                    {
                        "parts": [
                            {"text": prompt},
                            {"inline_data": {"mime_type": mime_type, "data": b64}},
                        ]
                    }
                ]
            }
        ).encode("utf-8")
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={gemini_key}"
        req = urllib.request.Request(url, data=payload, headers={"Content-Type": "application/json"}, method="POST")
        with urllib.request.urlopen(req, timeout=30) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        text = (
            data.get("candidates", [{}])[0]
            .get("content", {})
            .get("parts", [{}])[0]
            .get("text", "")
        )
        cleaned = re.sub(r"^\s*```(?:json)?\s*|\s*```\s*$", "", text, flags=re.IGNORECASE).strip()
        start, end = cleaned.find("{"), cleaned.rfind("}")
        if start >= 0 and end > start:
            return json.loads(cleaned[start : end + 1])

    # Local OCR fallback if pytesseract + Pillow are installed
    try:
        import io
        from PIL import Image  # type: ignore
        import pytesseract  # type: ignore

        img = Image.open(io.BytesIO(image_bytes))
        raw_ocr = pytesseract.image_to_string(img)
        cleaned = re.sub(r"\s+", " ", raw_ocr).strip()
        m = re.search(r"ingredients?\s*[:\-]?\s*(.+)", cleaned, flags=re.IGNORECASE)
        ingredients_text = m.group(1) if m else cleaned
        return {
            "productName": "Scanned product",
            "ingredientsText": ingredients_text,
            "allergenStatements": [],
            "unreadableNotes": [] if ingredients_text else ["No text detected by OCR."],
            "overallConfidence": "medium" if ingredients_text else "low",
        }
    except ImportError as exc:
        raise RuntimeError(
            "No vision/OCR backend configured. Pass `vision_fn`, set GEMINI_API_KEY, "
            "or install `pillow` + `pytesseract`, or call `analyze_text_and_report(...)` directly."
        ) from exc


# =============================================================================
# 7. UNIFIED END-TO-END PIPELINE FUNCTIONS
# =============================================================================

def analyze_text_and_report(
    ingredients_text: str,
    product_name: str = "Analyzed label",
    allergen_statements: Optional[list[str]] = None,
    unreadable_notes: Optional[list[str]] = None,
    overall_confidence: Optional[str] = None,
    profile: Optional[LocalProfile] = None,
    fetch_live_sources: bool = True,
) -> LabelReport:
    """Runs ML ingredient matching, risk scoring, allergy checks, and evidence enrichment."""
    (
        matched,
        unknown,
        score,
        scale_label,
        scale_tone,
        summary,
        biggest_concerns,
    ) = analyze_ingredients_text(ingredients_text, product_name)

    all_ingredients = [*matched, *unknown]
    allergens = list(allergen_statements or [])
    notes = list(unreadable_notes or [])
    profile_assessment = assess_profile(all_ingredients, allergens, profile)

    sources: list[SourceRecord] = []
    source_status = {"pubmed": "unavailable", "fda": "unavailable"}

    if fetch_live_sources:
        ingredient_names = [item.name for item in all_ingredients]
        try:
            sources.extend(search_pubmed(ingredient_names))
            source_status["pubmed"] = "available"
        except Exception:
            source_status["pubmed"] = "unavailable"

        try:
            sources.extend(search_fda_recalls(product_name))
            source_status["fda"] = "available"
        except Exception:
            source_status["fda"] = "unavailable"

    sources.extend(REGULATORY_SOURCES)
    confidence = overall_confidence or ("high" if matched else "low")

    return LabelReport(
        product_name=product_name.strip() or "Analyzed label",
        raw_text=ingredients_text.strip(),
        score=score,
        scale_label=scale_label,
        scale_tone=scale_tone,
        summary=summary,
        biggest_concerns=biggest_concerns,
        matched_ingredients=matched,
        unknown_ingredients=unknown,
        allergen_statements=allergens,
        unreadable_notes=notes,
        overall_confidence=confidence,
        profile_assessment=profile_assessment,
        sources=sources,
        source_status=source_status,
        scanned_at=datetime.now(timezone.utc).isoformat(),
    )


def analyze_photo_and_report(
    image: str | Path | bytes,
    profile: Optional[LocalProfile] = None,
    fetch_live_sources: bool = True,
    vision_fn: Optional[VisionCallback] = None,
) -> LabelReport:
    """
    End-to-end photo -> extraction -> ML risk scoring -> allergy check -> full report.
    `image` can be a file path (str/Path) or raw image bytes.
    """
    if isinstance(image, (str, Path)):
        image_bytes = Path(image).read_bytes()
    else:
        image_bytes = image

    mime_type = detect_and_validate_image(image_bytes)
    extractor = vision_fn or _default_ocr_or_vision_extractor
    extracted = extractor(image_bytes, mime_type)

    ingredients_text = str(extracted.get("ingredientsText") or "").strip()
    if not ingredients_text and isinstance(extracted.get("ingredients"), list):
        ingredients_text = ", ".join(
            str(item.get("name", item) if isinstance(item, dict) else item)
            for item in extracted["ingredients"]
        )

    if not ingredients_text:
        raise ValueError("No readable ingredient list was extracted from the photo.")

    return analyze_text_and_report(
        ingredients_text=ingredients_text,
        product_name=str(extracted.get("productName") or "Scanned product"),
        allergen_statements=[str(x) for x in (extracted.get("allergenStatements") or [])],
        unreadable_notes=[str(x) for x in (extracted.get("unreadableNotes") or [])],
        overall_confidence=str(extracted.get("overallConfidence") or "medium"),
        profile=profile,
        fetch_live_sources=fetch_live_sources,
    )


# =============================================================================
# 8. CLI ENTRYPOINT
# =============================================================================

def _main() -> None:
    parser = argparse.ArgumentParser(description="Purity Core Algo — Photo & Ingredient Analyzer")
    parser.add_argument("--image", type=str, help="Path to a label photo (JPEG, PNG, WebP)")
    parser.add_argument("--text", type=str, help="Raw ingredients text to analyze")
    parser.add_argument("--product", type=str, default="Sample Packaged Snack", help="Product name")
    parser.add_argument("--allergies", type=str, default="", help="Comma-separated allergies")
    parser.add_argument("--sensitivities", type=str, default="", help="Comma-separated sensitivities")
    parser.add_argument("--frequency", choices=["occasional", "weekly", "daily"], default="occasional")
    parser.add_argument("--offline", action="store_true", help="Skip live PubMed and FDA requests")
    args = parser.parse_args()

    profile = LocalProfile(
        allergies=[x.strip() for x in args.allergies.split(",") if x.strip()],
        sensitivities=[x.strip() for x in args.sensitivities.split(",") if x.strip()],
        frequency=args.frequency,
    )

    if args.image:
        report = analyze_photo_and_report(
            args.image,
            profile=profile,
            fetch_live_sources=not args.offline,
        )
    else:
        sample_text = args.text or (
            "Refined wheat flour, Palm oil 22%, Sugar, Salt, Tartrazine (E102), Sodium benzoate"
        )
        report = analyze_text_and_report(
            sample_text,
            product_name=args.product,
            profile=profile,
            fetch_live_sources=not args.offline,
        )

    print(report.to_json())


if __name__ == "__main__":
    _main()
