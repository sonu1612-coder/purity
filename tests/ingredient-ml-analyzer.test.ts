import { describe, expect, it } from "vitest";
import {
  analyzeIngredientsText,
  enrichScanWithML,
  reportToScanResult,
} from "../shared/ingredient-ml-analyzer";

describe("ingredient ML analyzer", () => {
  it("matches known ingredients, extracts printed percentages, and computes risk score", () => {
    const report = analyzeIngredientsText(
      "Refined wheat flour, Palm oil 22%, Sugar, Salt, Tartrazine (E102), Sodium benzoate",
      "Instant Snack",
    );

    expect(report.productName).toBe("Instant Snack");
    expect(report.matched.length).toBeGreaterThanOrEqual(5);
    expect(report.score).toBeLessThan(60);

    const palmOil = report.matched.find((item) => item.matchedAlias === "palm oil");
    expect(palmOil?.labelPct).toBe("22% (printed on label)");
    expect(palmOil?.risk).toBe(6);

    const tartrazine = report.matched.find((item) => item.eNumber === "E102");
    expect(tartrazine?.tier).toBe("avoid");
  });

  it("uses trigram cosine similarity to catch minor OCR typos", () => {
    const report = analyzeIngredientsText("Citric acid, Sodim benzoat, Xanthan gum", "Test Drink");
    const benzoate = report.matched.find((item) => item.eNumber === "E211");
    expect(benzoate).toBeDefined();
    expect(benzoate?.similarity).toBeGreaterThanOrEqual(0.72);
  });

  it("keeps unknown ingredients separate and converts to ScanResult with healthScore", () => {
    const report = analyzeIngredientsText("Organic quinoa flakes, Stevia", "Morning Bowl");
    expect(report.unknown.some((item) => item.name.toLowerCase().includes("quinoa"))).toBe(true);
    expect(report.score).toBeGreaterThanOrEqual(80);

    const scanResult = reportToScanResult(report);
    expect(scanResult.healthScore?.score).toBe(report.score);
    expect(scanResult.healthScore?.scaleLabel).toBe("Healthy");
    expect(scanResult.ingredients.length).toBeGreaterThanOrEqual(2);
  });

  it("enriches parsed LLM scan results with ML healthScore and regulatory context", () => {
    const enriched = enrichScanWithML({
      productName: "Bright Candy",
      ingredients: [
        {
          name: "Titanium dioxide",
          purpose: "Colouring",
          context: "White pigment.",
          evidenceSignal: "no-specific-signal",
          confidence: "high",
        },
      ],
      allergenStatements: [],
      unreadableNotes: [],
      overallConfidence: "high",
    });

    expect(enriched.healthScore?.score).toBeLessThan(90);
    expect(enriched.ingredients[0]?.context).toContain("BANNED in EU");
    expect(enriched.ingredients[0]?.evidenceSignal).toBe("mixed");
  });
});
