import { describe, expect, it } from "vitest";
import { assessProfile, parseLabelResponse, type LocalProfile, type ScanResult } from "../shared/label-analysis";

const profile = (overrides: Partial<LocalProfile> = {}): LocalProfile => ({
  allergies: [],
  sensitivities: [],
  healthNotes: "",
  frequency: "occasional",
  ...overrides,
});

const result: ScanResult = {
  productName: "Oat snack",
  ingredients: [
    { name: "rolled oats", purpose: "Base ingredient.", context: "Evidence context is limited.", evidenceSignal: "limited", confidence: "high" },
    { name: "milk powder", purpose: "Adds dairy solids.", context: "Contains milk proteins.", evidenceSignal: "limited", confidence: "medium" },
  ],
  allergenStatements: ["May contain sesame"],
  unreadableNotes: [],
  overallConfidence: "high",
  sources: [],
  sourceStatus: { pubmed: "available", fda: "available" },
  scannedAt: "2026-12-17T00:00:00.000Z",
};

describe("parseLabelResponse", () => {
  it("parses only readable ingredients and constrains uncertain enum values", () => {
    const parsed = parseLabelResponse(JSON.stringify({
      productName: "Oat snack",
      ingredients: [{ name: "rolled oats", purpose: "Base", context: "Limited", evidenceSignal: "unsupported", confidence: "certain" }],
      allergenStatements: ["Contains milk"],
      unreadableNotes: ["Last line is blurred"],
      overallConfidence: "high",
    }));
    expect(parsed.ingredients).toHaveLength(1);
    expect(parsed.ingredients[0].evidenceSignal).toBe("limited");
    expect(parsed.ingredients[0].confidence).toBe("low");
    expect(parsed.allergenStatements).toEqual(["Contains milk"]);
  });

  it("rejects a result with no readable ingredients", () => {
    expect(() => parseLabelResponse('{"productName":"Snack","ingredients":[]}')).toThrow(/No readable ingredient list/);
  });
});

describe("assessProfile", () => {
  it("flags a possible dairy match without claiming a diagnosis", () => {
    const assessment = assessProfile(result, profile({ allergies: ["dairy"] }));
    expect(assessment.possibleMatches).toEqual(["dairy"]);
    expect(assessment.summary).toContain("Possible profile match");
    expect(assessment.summary).toContain("qualified professional");
  });

  it("recognizes common tree-nut wording", () => {
    const almondResult = {
      ...result,
      ingredients: [...result.ingredients, { name: "almond flour", purpose: "Adds flavor.", context: "Evidence context is limited.", evidenceSignal: "limited" as const, confidence: "high" as const }],
    };
    const assessment = assessProfile(almondResult, profile({ allergies: ["nuts"] }));
    expect(assessment.possibleMatches).toEqual(["nuts"]);
  });

  it("does not call a no-match result a safety clearance", () => {
    const assessment = assessProfile(result, profile({ allergies: ["pineapple"] }));
    expect(assessment.possibleMatches).toEqual([]);
    expect(assessment.summary).toContain("not a safety clearance");
  });

  it("does not infer personal compatibility when profile is blank", () => {
    const assessment = assessProfile(result, profile());
    expect(assessment.needsProfile).toBe(true);
    expect(assessment.summary).toContain("not possible");
  });
});
