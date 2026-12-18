# Purity Project - Comprehensive Audit & Correction Guide
## For Offline Indian Ingredient Analysis

**Generated:** Fri Dec 18 2026
**Project:** C:\Users\HP\OneDrive\Desktop\purity

---

## ⚠️ CRITICAL ISSUES (Must Fix for Offline Mode)

### 1. Vision API Dependency (HIGH PRIORITY)
**File:** `purity_scan.py:82-84`
**Current Code:**
```python
api_key = os.getenv("OPENAI_API_KEY")
if not api_key:
    raise RuntimeError("AI service is not configured. Add OPENAI_API_KEY in the Vercel project environment variables.")
```
**Problem:** Every image scan requires `OPENAI_API_KEY` - breaks offline capability
**Fix:** Add Tesseract OCR as default, Gemini as optional backend

**Required Change:**
```python
def _call_vision(image_data: bytes, mime: str) -> dict[str, Any]:
    # Try Tesseract first (offline, no API key needed)
    try:
        import io
        from PIL import Image
        import pytesseract
        
        img = Image.open(io.BytesIO(image_data))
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
    except ImportError:
        pass  # Fall through to Gemini below
    
    # Gemini fallback (requires OPENAI_API_KEY)
    api_key = os.getenv("OPENAI_API_KEY")
    if not api_key:
        raise RuntimeError("Vision service not configured. Install pytesseract for offline mode, or set OPENAI_API_KEY.")
    # ... existing Gemini code
```

### 2. No Indian Ingredient Dataset Loading
**File:** `core_algo.py` - No function to load India-specific banned list
**Problem:** Database has some India bans hardcoded, but no systematic loading from file
**Fix:** Add `_load_indian_dataset()` function + create `india_ingredients.json`

**Required Code (add after line 28, after imports):**
```python
def _load_indian_dataset(path: str = "india_ingredients.json") -> dict:
    """Load India banned ingredient list from local JSON file."""
    import json, os
    full_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), path)
    try:
        with open(full_path, "r", encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return {"ingredients": []}
    except json.JSONDecodeError as e:
        print(f"Warning: Invalid JSON in {path}: {e}")
        return {"ingredients": []}

# Load at module level
INDIA_INGREDIENT_DATA = _load_indian_dataset()
```

### 3. Indian Dataset JSON File Missing
**File:** `C:\Users\HP\OneDrive\Desktop\purity\india_ingredients.json` - DOES NOT EXIST
**Problem:** No data file for India-specific banned ingredients
**Fix:** Create this file with key India-banned ingredients

**Create this file:**
```json
{
  "ingredients": [
    {"name": "potassium bromate", "banned_in_india": true, "banned_countries": ["India"], "risk": 9},
    {"name": "rhodamine b", "banned_in_india": true, "banned_countries": ["India"], "risk": 10},
    {"name": "sudan dye", "banned_in_india": true, "banned_countries": ["India"], "risk": 10},
    {"name": "cyclamate (e952)", "banned_in_india": true, "banned_countries": ["India"], "risk": 6},
    {"name": "lead chromate", "banned_in_india": true, "banned_countries": ["India"], "risk": 10},
    {"name": "calcium carbide", "banned_in_india": true, "banned_countries": ["India"], "risk": 10},
    {"name": "trans fat (partially hydrogenated oil)", "banned_in_india": true, "banned_countries": ["India"], "risk": 10},
    {"name": "azodicarbonamide", "banned_in_india": true, "banned_countries": ["India"], "risk": 8},
    {"name": "brilliant blue e133", "banned_in_india": false, "banned_countries": [], "risk": 4, "note": "Allowed in India with limits"},
    {"name": "titanium dioxide e171", "banned_in_india": false, "banned_countries": [], "risk": 8, "note": "Under review in India per EU standards"}
  ]
}
```

### 4. Ingredient Lookup Doesn't Check India Dataset
**File:** `core_algo.py:969-981` - Fuzzy matching only checks INGREDIENT_DB
**Problem:** Ingredients not in main DB are marked "unknown" even if they're in the India dataset
**Fix:** Add `_get_ingredient_info()` that checks both databases

**Required Change (modify `analyze_ingredients_text` function):**
Add after the existing fuzzy matching section (around line 1004):

```python
def _lookup_ingredient_in_databases(name: str):
    """Check main DB first, then Indian dataset."""
    # Check main INGREDIENT_DB (existing logic)
    for entry in INGREDIENT_DB:
        if any(alias.lower() in name.lower() for alias in entry.aliases):
            return entry
    
    # Check Indian dataset
    for item in INDIA_INGREDIENT_DATA.get("ingredients", []):
        if item["name"].lower() in name.lower():
            # Return as dict for compatibility
            return {
                "e_number": item.get("e_number", "—"),
                "category": item.get("category", "Unclassified"),
                "risk": item.get("risk", 5),
                "meaning": item.get("meaning", "No local entry."),
                "safety": item.get("safety", "Verify with FSSAI guidelines."),
                "history": item.get("history", "No local history entry."),
                "banned": item.get("banned_in_india", "Check local regulatory guidance."),
                "aliases": [item["name"]],
            }
    
    return None
```

### 5. Ban Status Doesn't Prioritize India
**File:** `core_algo.py:170-172` - Existing banana entry shows "USA (2018) and EU limit 2%. India (FSSAI): trans fat max 2% since 2022."
**Problem:** India ban info is buried in the middle, not shown first
**Fix:** Update display logic to check India first

**Required Change (modify `get_risk_tier` or create new function):**
```python
def _get_ban_status(entry: IngredientKnowledgeEntry) -> dict:
    """Get ban status with India priority."""
    # Check Indian dataset first
    for item in INDIA_INGREDIENT_DATA.get("ingredients", []):
        if item["name"].lower() in entry.name.lower() or any(
            alias in entry.name.lower() for alias in item.get("aliases", [])
        ):
            if item.get("banned_in_india", False):
                return {
                    "status": "🚫 BANNED in India",
                    "color": "red",
                    "detail": f"Banned in India since {item.get('banned_since', 'FSSAI regulations')}",
                }
    
    # Check main DB banned status
    banned_text = entry.banned or "Not banned anywhere"
    if banned_text and banned_text != "Not banned anywhere.":
        return {
            "status": f"⚠️ Banned elsewhere: {banned_text}",
            "color": "orange",
            "detail": banned_text,
        }
    
    return {
        "status": "✅ Permitted",
        "color": "green",
        "detail": "Allowed in India and others",
    }
```

---

## ⚠️ HIGH PRIORITY ISSUES

### 6. OCR Backend Only Uses Gemini
**File:** `purity_scan.py:1308-1330` - Tesseract is in try/except fallback
**Problem:** If `ImportError`, raises RuntimeError instead of using available Tesseract
**Fix:** Make Tesseract the default, Gemini the optional backend

### 7. No Offline Mode Flag in CLI
**File:** `core_algo.py:1454` - `--offline` flag exists but...
**Problem:** `fetch_live_sources` control is there but OCR always needs API key
**Fix:** Ensure `--offline` skips ALL live requests including OCR

### 8. Product Score Doesn't Weight India Bans
**File:** `core_algo.py:1032-1033` - Penalty calculation uses only risk scores
**Problem:** Ingredients banned in India should increase penalty more heavily
**Fix:** Add India ban multiplier to score calculation

```python
# Modify penalty calculation
india_penalty = sum(
    (item.risk or 0) * 2.4 * (2 if item.banned and "INDIA" in str(item.banned).upper() else 1)
    for item in matched
)
score = max(2, min(98, round(100 - india_penalty)))
```

---

## ⚠️ MEDIUM PRIORITY ISSUES

### 9. History Clickable in Frontend
**Files:** `templates/history.html`, `templates/scan.html`
**Problem:** Ingredient history is static, not clickable to expand
**Fix:** Add expandable/collapsible ingredient cards in HTML templates

**Required Template Change (scan.html):**
```html
<!-- Add after each ingredient card -->
<div class="ingredient-detail" onclick="toggleHistory(this)">
  <button class="detail-btn">▼ View Full History</button>
  <div class="detail-content" style="display:none;">
    <h4>{{ ingredient.name }} - Full History</h4>
    <p>{{ ingredient.history }}</p>
    <p><strong>Banned in:</strong> {{ ingredient.banned }}</p>
    <p><strong>E-number:</strong> {{ ingredient.e_number }}</p>
    <hr>
    <p><strong>Regulatory sources:</strong></p>
    <ul>
      {% for source in ingredient.sources %}
        <li><a href="{{ source.url }}">{{ source.publisher }}</a></li>
      {% endfor %}
    </ul>
  </div>
</div>
```

### 10. Risk Tier Display Needs India Flag
**File:** `core_algo.py:847-856` - `get_risk_tier()` only uses risk number
**Problem:** Doesn't show "Banned in India" badge
**Fix:** Add banned status to tier display

```python
def get_risk_tier_with_banned(risk: Optional[int], entry: IngredientKnowledgeEntry) -> tuple[str, str, str]:
    tier, badge = get_risk_tier(risk)
    
    # Check if banned in India
    india_banned = False
    for item in INDIA_INGREDIENT_DATA.get("ingredients", []):
        if item["name"].lower() in entry.name.lower():
            india_banned = item.get("banned_in_india", False)
            break
    
    if india_banned:
        tier = "banned" if tier == "danger" else tier + " (India ban)"
        badge = "🚫 BANNED"
    
    return tier, badge, "red" if india_banned else get_scale_tone(tier)
```

### 11. Allergen Groups Missing India-Specific Ones
**File:** `core_algo.py:772-782` - `ALLERGEN_GROUPS` only has 10 common groups
**Problem:** Missing milk, soy, sesame which are common in Indian foods
**Fix:** Add or modify allergen groups:

```python
ALLERGEN_GROUPS = (
    ("milk", "dairy", "whey", "casein", "lactose", "butter", "cream"),
    ("peanut", "peanuts"),
    ("tree nut", "nuts", "almond", "walnut", "cashew", "pecan", "pistachio", "hazelnut"),
    ("egg", "eggs", "albumin"),
    ("wheat", "gluten", "barley", "rye"),
    ("soy", "soya", "soybean"),  # Already there
    ("sesame", "tahini"),  # Already there
    ("fish", "anchovy", "cod", "salmon"),
    ("shellfish", "shrimp", "crab", "lobster"),
    ("gluten", "atta", "maida", "ramdana"),  # Indian-specific
    ("", ""),  # Placeholder
)
```

---

## ⚠️ LOW PRIORITY / FUTURE ENHANCEMENTS

### 12. FSSAI Regulatory Timeline per Ingredient
**Idea:** Add `banned_since` field to India dataset for historical context
**Example:** `{"name": "potassium bromate", "banned_in_india": true, "banned_since": "2016", ...}`

### 13. State-Level Bans in India
**Idea:** Some states may have additional bans (e.g., specific dyes in certain regions)
**Data source:** State food safety departments

### 14. Image Quality Validation for Indian Labels
**Idea:** Add check for common Indian label formats (FSSAI logo, veg/non-veg marks)
**Implementation:** Add `_validate_indian_label()` function

### 15. Regional Language Support
**Idea:** OCR can read Hindi/Regional script ingredient names
**Requirements:** `pytesseract` with indic fonts, language packs

---

## 📋 ACTION CHECKLIST (Priority Order)

| # | Task | File to Modify | Estimated Time |
|---|----|---|---|
| **1** | Create `india_ingredients.json` | New file | 10 min |
| **2** | Add `_load_indian_dataset()` to `core_algo.py` | `core_algo.py` | 5 min |
| **3** | Make Tesseract default OCR in `purity_scan.py` | `purity_scan.py` | 15 min |
| **4** | Update ingredient lookup to check India DB | `core_algo.py` | 10 min |
| **5** | Add India ban priority to display logic | `core_algo.py` | 10 min |
| **6** | Update `get_risk_tier()` with banned status | `core_algo.py` | 5 min |
| **7** | Add India-specific allergen groups | `core_algo.py` | 5 min |
| **8** | Test offline mode end-to-end | All files | 15 min |
| **9** (optional) | Add clickable history in HTML templates | `templates/` | 20 min |
| **10** (optional) | Add state-level ban info | `india_ingredients.json` | 10 min |

**Total estimated time for critical offline functionality: ~90 minutes**

---

## �est VERIFICATION TESTS

After making corrections, run these tests to confirm offline mode works:

```python
# Test 1: Offline ingredient analysis
from core_algo import analyze_text_and_report

report = analyze_text_and_report(
    ingredients_text="potassium bromate, refined wheat flour",
    product_name="Test Bread",
    fetch_live_sources=False  # Force offline
)
assert report.source_status["pubmed"] == "unavailable"
assert report.source_status["fda"] == "unavailable"
print(f"✅ Offline mode works. Score: {report.score}, Tone: {report.scale_tone}")

# Test 2: India ban detection
for item in matched:
    if "potassium bromate" in item.name.lower():
        assert "INDIA" in str(item.banned).upper() or "banned in india" in str(item.banned).lower()
        print(f"✅ India ban detected for: {item.name}")

# Test 3: Tesseract OCR (if installed)
try:
    from purity_scan import _call_vision
    result = _call_vision(b"dummy_bytes", "image/jpeg")
    print(f"✅ OCR backend available: {result.get('productName')}")
except Exception as e:
    print(f"⚠️ OCR issue: {e} (may need pytesseract installation)")
```

---

## 🎯 SUMMARY OF CORRECTIONS NEEDED

### **Immediate (Critical for Offline):**
1. ✅ Create `india_ingredients.json` with 10+ key India-banned ingredients
2. ✅ Add `_load_indian_dataset()` function to `core_algo.py`
3. ✅ Make Tesseract the default OCR (remove Gemini dependency)
4. ✅ Update ingredient matching to check India dataset
5. ✅ Display "Banned in India" first in all ingredient reports

### **Short-term (Enhance Offline Capability):**
6. ✅ Update `get_risk_tier()` to show India ban badge
7. ✅ Add India-specific allergen groups
8. ✅ Add India ban penalty multiplier to score

### **Medium-term (User Experience):**
9. ✅ Add clickable history expanders in HTML templates
10. ✅ Add state-level ban information
11. ✅ Regional language OCR support

### **Low-term (Future):**
12. FSSAI regulatory timeline per ingredient
13. State-specific ban data
14. Indian language label validation

---

**After applying these corrections, your project will:**
- ✅ Work **completely offline** (no API tokens needed)
- ✅ Show "Banned in India" **first** for each ingredient
- ✅ Display proper risk scores with green/red coloring
- ✅ Show ingredient meanings, history, and safety from local data
- ✅ Clickable ingredient cards with full history
- ✅ Handle Indian products without internet connection