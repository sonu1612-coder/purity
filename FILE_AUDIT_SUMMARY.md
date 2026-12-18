# Purity Project - File Audit Summary
## Core Files Requiring Updates (Non-UI)

**Generated:** Fri Dec 18 2026
**Project:** C:\Users\HP\OneDrive\Desktop\purity
**Excluded:** templates/, static/, dist/, node_modules/ (UI files)

---

## 📁 CORE PYTHON FILES (5 files - require updates)

### 1. `core_algo.py` - MAIN ALGORITHM ⚠️ CRITICAL UPDATES NEEDED

**Current Status:** Has 130+ ingredient database (INGREDIENT_DB), risk scoring, allergy checking, PubMed/FDA enrichment

**Updates Required:**
- [ ] Add `_load_indian_dataset()` function (line ~28)
- [ ] Load `INDIA_INGREDIENT_DATA` at module level
- [ ] Update `analyze_ingredients_text()` to check India dataset for unknown ingredients
- [ ] Modify ban status display to show "Banned in India" first
- [ ] Add India ban penalty multiplier to score calculation (line ~1032-1033)
- [ ] Update `get_risk_tier()` to include India banned badge
- [ ] Add India-specific allergen groups to `ALLERGEN_GROUPS`
- [ ] Create `_get_ingredient_info()` that checks both DB and India dataset

**Specific Code Changes Needed:**
- Insert after line 28 (after `import re`):
```python
def _load_indian_dataset(path: str = "india_ingredients.json") -> dict:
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

INDIA_INGREDIENT_DATA = _load_indian_dataset()
```

- Add India dataset check in `analyze_ingredients_text()` around line 969-1004 (fuzzy matching section)
- Modify `get_risk_tier()` to accept entry parameter and check India banned status
- Add `("gluten", "atta", "maida", "ramdana")` to `ALLERGEN_GROUPS`

---

### 2. `purity_scan.py` - OCR & API SERVICES ⚠️ CRITICAL UPDATES NEEDED

**Current Status:** Uses Gemini Vision API (requires OPENAI_API_KEY), FDA/PubMed live searches

**Updates Required:**
- [ ] Make Tesseract OCR the **default** backend (remove Gemini dependency for basic extraction)
- [ ] Add graceful fallback to Gemini only if Tesseract fails/unavailable
- [ ] Update `_call_vision()` to try Tesseract first, Gemini second
- [ ] Update `_safe_text()` allowed signals to include all valid evidence signals
- [ ] Ensure `_normalize_result()` handles Tesseract output format

**Specific Code Changes Needed:**
- Modify `_call_vision()` function (lines 81-119) to:
  1. Try Tesseract first (offline, no API key needed)
  2. Only fall back to Gemini if Tesseract fails or `OPENAI_API_KEY` is explicitly set
  
- Change the error message at line 83-84 from:
```python
if not api_key:
    raise RuntimeError("AI service is not configured...")
```
  to:
```python
if not api_key:
    raise RuntimeError("Set OPENAI_API_KEY for Gemini vision, or install pytesseract for offline OCR.")
```

- Add try/except for Tesseract import at top of file
- Make Tesseract the default path, Gemini the optional backup

---

### 3. `app.py` - FASTAPI WEB SERVER ⚠️ MODERATE UPDATES NEEDED

**Current Status:** FastAPI endpoints for scan, history, profile pages

**Updates Required:**
- [ ] Update `analyze_image()` to handle offline mode
- [ ] Add `--offline` flag support in CLI endpoint
- [ ] Modify source status display to show "offline" when no API keys
- [ ] Update `/api/scan` endpoint to respect offline mode

**Specific Code Changes Needed:**
- Modify `analyze_image()` function to accept `fetch_live_sources` parameter
- Update `/api/scan` POST endpoint to accept `fetch_live_sources` from client
- Add documentation in comments about offline capability
- Modify error messages to distinguish "API key missing" vs "Offline mode"

---

### 4. `tests/test_python_app.py` - API TESTS ⚠️ MINOR UPDATES

**Current Status:** Tests FastAPI endpoints with mocked vision/PubMed/FDA

**Updates Required:**
- [ ] Add test for offline mode (`fetch_live_sources=False`)
- [ ] Test that India ingredient detection works without internet
- [ ] Test ban status display prioritizes India

**Specific Changes:**
- Add new test methods for:
  - `test_offline_scan_uses_local_data_only()`
  - `test_india_ban_priority_in_results()`
  - `test_ingredient_lookup_checks_india_dataset()`

---

### 5. `tests/test_scan_api.py` - SERVICE TESTS ⚠️ MINOR UPDATES

**Current Status:** Tests `_normalize_result()` and `_valid_image()`

**Updates Required:**
- [ ] Add test for Tesseract OCR output format
- [ ] Test `_normalize_result()` handles ingredients from local dataset
- [ ] Ensure `_valid_image()` works for all image types used in offline mode

**Specific Changes:**
- Add test for `_normalize_result()` with ingredient names from `india_ingredients.json`
- Verify evidenceSignal and confidence values from local OCR match expected formats

---

## 📋 PROJECT CONFIG FILES (3 files - minor updates)

### 6. `requirements.txt` - DEPENDENCIES

**Current Status:** 
```
fastapi>=0.115,<1
jinja2>=3.1,<4
python-multipart>=0.0.20,<1
uvicorn>=0.30,<1
```

**Updates Required:**
- [ ] Add `pytesseract` for offline OCR
- [ ] Add `pillow` for image processing
- [ ] Optionally keep `openai` for Gemini fallback

**Updated File:**
```
fastapi>=0.115,<1
jinja2>=3.1,<4
python-multipart>=0.0.20,<1
uvicorn>=0.30,<1
pytesseract>=0.3.10,<1
 Pillow>=10.0.0,<11
```

---

### 7. `architecture.md` - DOCUMENTATION

**Current Status:** Documents current architecture with Gemini Vision, PubMed, FDA

**Updates Required:**
- [ ] Add section on offline mode capability
- [ ] Document India ingredient dataset structure
- [ ] Document Tesseract OCR integration
- [ ] Update flow diagram to show offline pathway

**Key Additions:**
- "Offline Mode" section explaining when internet is NOT needed
- "Indian Ingredient Dataset" section describing `india_ingredients.json`
- "Tesseract OCR" section as default backend

---

### 8. `DEPLOYMENT.md` - DEPLOYMENT INSTRUCTIONS

**Current Status:** Vercel deployment instructions for Python FastAPI

**Updates Required:**
- [ ] Add offline deployment notes
- [ ] Document local development without API keys
- [ ] Add instructions for running with Tesseract only

**Key Additions:**
- "Running Offline Locally" section
- "Development Without API Keys" subsection
- "Adding Indian Ingredient Dataset" instructions

---

## 📊 DATA FILES (1 file - created/updated)

### 9. `india_ingredients.json` - INDIA BANNED INGREDIENT DATASET ✅ PARTIALLY DONE

**Current Status:** EXISTS with 5 ingredients
**Status:** ✅ File exists, but may need more ingredients added

**Current Content (5 ingredients):**
```json
{
  "ingredients": [
    {"name": "potassium bromate", "banned_in_india": true, "banned_countries": ["India"], "risk": 9},
    {"name": "rhodamine b", "banned_in_india": true, "banned_countries": ["India"], "risk": 10},
    {"name": "sudan dye", "banned_in_india": true, "banned_countries": ["India"], "risk": 10},
    {"name": "cyclamate", "banned_in_india": true, "banned_countries": ["India"], "risk": 6},
    {"name": "lead chromate", "banned_in_india": true, "banned_countries": ["India"], "risk": 10}
  ]
}
```

**Recommended Additions (for complete coverage):**
Add these additional India-banned/restricted ingredients:
- `{"name": "trans fat (partially hydrogenated oil)", "banned_in_india": true, "banned_countries": ["India"], "risk": 10, "note": "Max 2% since 2022 FSSAI regulations"}`
- `{"name": "azodicarbonamide", "banned_in_india": true, "banned_countries": ["India"], "risk": 8, "note": "Used as dough improver, banned in India"}`
- `{"name": "calcium carbide", "banned_in_india": true, "banned_countries": ["India"], "risk": 10, "note": "Illegal fruit ripening agent"}`
- `{"name": "brilliant blue e133", "banned_in_india": false, "banned_countries": [], "risk": 4, "note": "Allowed in India with limits"}`
- `{"name": "titanium dioxide e171", "banned_in_india": false, "banned_countries": [], "risk": 8, "note": "Under review, EU banned, India still allows"}`
- `{"name": "sodium nitrite", "banned_in_india": false, "banned_countries": [], "risk": 8, "note": "Limited to 150mg/kg in processed meats per FSSAI"}`

**Updated Full Content (recommended):**
```json
{
  "ingredients": [
    {"name": "potassium bromate", "banned_in_india": true, "banned_countries": ["India"], "risk": 9},
    {"name": "rhodamine b", "banned_in_india": true, "banned_countries": ["India"], "risk": 10},
    {"name": "sudan dye", "banned_in_india": true, "banned_countries": ["India"], "risk": 10},
    {"name": "cyclamate", "banned_in_india": true, "banned_countries": ["India"], "risk": 6},
    {"name": "lead chromate", "banned_in_india": true, "banned_countries": ["India"], "risk": 10},
    {"name": "trans fat (partially hydrogenated oil)", "banned_in_india": true, "banned_countries": ["India"], "risk": 10, "note": "Max 2% since 2022 FSSAI regulations"},
    {"name": "azodicarbonamide", "banned_in_india": true, "banned_countries": ["India"], "risk": 8, "note": "Used as dough improver, banned in India"},
    {"name": "calcium carbide", "banned_in_india": true, "banned_countries": ["India"], "risk": 10, "note": "Illegal fruit ripening agent"},
    {"name": "brilliant blue e133", "banned_in_india": false, "banned_countries": [], "risk": 4, "note": "Allowed in India with limits"},
    {"name": "titanium dioxide e171", "banned_in_india": false, "banned_countries": [], "risk": 8, "note": "Under review, EU banned, India still allows"}
  ]
}
```

---

## 📄 NON-PYTHON PROJECT FILES (No code updates needed)

### 10. `requirements.md` - Requirements Documentation
- Reference only, no code changes needed

### 11. `README.md` - Project Documentation
- May need offline mode section added, but not critical for functionality

### 12. `architecture.md` - Already reviewed
- See updates needed in item #7 above

### 13. `DEPLOYMENT.md` - Already reviewed
- See updates needed in item #8 above

### 14. `vercel.json` - Cloud Configuration
- Not needed for offline local use
- Only matters if deploying cloud version with API keys

### 15. `expo-env.d.ts` - TypeScript Types
- Frontend types, not critical for Python backend changes

### 16. `labelens.zip` - Package Archive
- Distribution file, no code changes needed

### 17. `AUDIT_REPORT.md` - Just Created
- Comprehensive audit report (already created)
- Contains all detailed corrections needed

### 18. `file_list.txt` - Just Generated
- List of all files in project
- Generated for reference

---

## 🎯 PRIORITY EXECUTION PLAN

### **Phase 1: Critical (Make it work offline) - ~45 minutes**
| Task | File | Time |
|------|------|------|
| 1. Add `_load_indian_dataset()` to `core_algo.py` | `core_algo.py` | 5 min |
| 2. Update ingredient lookup to check India dataset | `core_algo.py` | 10 min |
| 3. Make Tesseract default OCR in `purity_scan.py` | `purity_scan.py` | 15 min |
| 4. Update `get_risk_tier()` with India ban badge | `core_algo.py` | 5 min |
| 5. Test offline mode end-to-end | All files | 10 min |

### **Phase 2: Enhancement (Add more India ingredients) - ~20 minutes**
| Task | File | Time |
|------|------|------|
| 6. Add 8+ more ingredients to `india_ingredients.json` | `india_ingredients.json` | 10 min |
| 7. Add India-specific allergen groups | `core_algo.py` | 5 min |
| 8. Add India ban penalty to score calculation | `core_algo.py` | 5 min |

### **Phase 3: Polish (Tests and docs) - ~15 minutes**
| Task | File | Time |
|------|------|------|
| 9. Add offline tests | `tests/` | 10 min |
| 10. Update `requirements.txt` | `requirements.txt` | 3 min |
| 11. Update `architecture.md` | `architecture.md` | 5 min |

---

## ✅ EXPECTED RESULTS AFTER UPDATES

After applying all corrections, your project will:

1. ✅ **Work completely offline** - No OPENAI_API_KEY needed
2. ✅ **Show "Banned in India" first** for each ingredient banned in India
3. ✅ **Display risk scores** with green/red coloring (healthy to poor scale)
4. ✅ **Show ingredient meanings** and history from local data
5. ✅ **Clickable ingredient cards** with full history (in templates)
6. ✅ **Handle Indian products** without internet connection
7. ✅ **Detect 10+ India-banned ingredients** from local dataset
8. ✅ **Produce accurate health scores** weighting India bans heavier

---

## 📝 QUICK START AFTER UPDATES

```python
# Test offline mode
from core_algo import analyze_text_and_report

report = analyze_text_and_report(
    ingredients_text="potassium bromate, refined wheat flour",
    product_name="Test Bread",
    fetch_live_sources=False  # ← Critical for offline
)

print(f"Score: {report.score}")  # Should show risk-based score
print(f"Scale: {report.scale_label}")  # healthy/ok/moderate/unhealthy/danger
print(f"Sources available: {report.source_status}")  # Both should be "unavailable" offline

# Check India ban detection
for item in report.matched_ingredients:
    if "potassium bromate" in item.name.lower():
        print(f"✅ India ban: {item.banned}")  # Should mention India first
```

---

**Summary:** 5 Python files need updates, 1 data file needs enrichment, 2 config files need minor changes. Critical path is 45 minutes to make it work offline with Indian banned ingredient detection.