export type EvidenceSignal = "mixed" | "emerging" | "limited" | "no-specific-signal";
export type Confidence = "low" | "medium" | "high";

export interface IngredientFinding {
  name: string;
  purpose: string;
  context: string;
  evidenceSignal: EvidenceSignal;
  confidence: Confidence;
}

export interface SourceRecord {
  id: string;
  kind: "research" | "recall";
  publisher: string;
  title: string;
  summary: string;
  date: string;
  url: string;
  tag?: string;
}

export interface ScanResult {
  productName: string;
  ingredients: IngredientFinding[];
  allergenStatements: string[];
  unreadableNotes: string[];
  overallConfidence: Confidence;
  sources: SourceRecord[];
  sourceStatus: {
    pubmed: "available" | "unavailable";
    fda: "available" | "unavailable";
  };
  healthScore?: {
    score: number;
    scaleLabel: string;
    summary: string;
  };
  scannedAt: string;
}

export interface LocalProfile {
  allergies: string[];
  sensitivities: string[];
  healthNotes: string;
  frequency: "occasional" | "weekly" | "daily";
}

export interface ProfileAssessment {
  possibleMatches: string[];
  summary: string;
  frequencyNote: string | null;
  needsProfile: boolean;
}

const evidenceSignals = new Set<EvidenceSignal>([
  "mixed",
  "emerging",
  "limited",
  "no-specific-signal",
]);
const confidences = new Set<Confidence>(["low", "medium", "high"]);

const safeText = (value: unknown, maxLength = 700): string =>
  typeof value === "string" ? value.trim().slice(0, maxLength) : "";

const asStringList = (value: unknown, maxItems: number, maxLength = 180): string[] =>
  Array.isArray(value)
    ? value
        .map((item) => safeText(item, maxLength))
        .filter(Boolean)
        .slice(0, maxItems)
    : [];

const parseObject = (content: string): Record<string, unknown> => {
  const cleaned = content.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "").trim();
  const first = cleaned.indexOf("{");
  const last = cleaned.lastIndexOf("}");
  if (first < 0 || last <= first) throw new Error("The label reader returned no usable structured result.");
  const parsed: unknown = JSON.parse(cleaned.slice(first, last + 1));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("The label reader returned an invalid result.");
  }
  return parsed as Record<string, unknown>;
};

export function parseLabelResponse(content: string): Pick<
  ScanResult,
  "productName" | "ingredients" | "allergenStatements" | "unreadableNotes" | "overallConfidence"
> {
  const raw = parseObject(content);
  const ingredients = Array.isArray(raw.ingredients)
    ? raw.ingredients
        .slice(0, 24)
        .map((entry): IngredientFinding | null => {
          if (!entry || typeof entry !== "object") return null;
          const item = entry as Record<string, unknown>;
          const name = safeText(item.name, 120);
          if (!name) return null;
          const signal = safeText(item.evidenceSignal, 32) as EvidenceSignal;
          const confidence = safeText(item.confidence, 16) as Confidence;
          return {
            name,
            purpose: safeText(item.purpose, 240) || "Purpose not identified from the label.",
            context: safeText(item.context, 360) || "Evidence context is limited; verify with the linked sources.",
            evidenceSignal: evidenceSignals.has(signal) ? signal : "limited",
            confidence: confidences.has(confidence) ? confidence : "low",
          };
        })
        .filter((item): item is IngredientFinding => item !== null)
    : [];

  if (ingredients.length === 0) {
    throw new Error("No readable ingredient list was found. Try a closer, sharper photo of the ingredients panel.");
  }

  const overall = safeText(raw.overallConfidence, 16) as Confidence;
  return {
    productName: safeText(raw.productName, 140) || "Product label",
    ingredients,
    allergenStatements: asStringList(raw.allergenStatements, 12, 120),
    unreadableNotes: asStringList(raw.unreadableNotes, 6, 180),
    overallConfidence: confidences.has(overall) ? overall : "low",
  };
}

const normalize = (value: string) => value.toLocaleLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const ALLERGEN_GROUPS: string[][] = [
  ["milk", "dairy", "whey", "casein", "lactose", "butter", "cream"],
  ["peanut", "peanuts"],
  ["tree nut", "nuts", "nut", "almond", "walnut", "cashew", "pecan", "pistachio", "hazelnut"],
  ["egg", "eggs", "albumin"],
  ["wheat", "gluten", "barley", "rye"],
  ["soy", "soya", "soybean"],
  ["sesame", "tahini"],
  ["fish", "anchovy", "cod", "salmon"],
  ["shellfish", "shrimp", "crab", "lobster"],
];

function termsMatch(profileTerm: string, text: string): boolean {
  const term = normalize(profileTerm);
  const candidate = normalize(text);
  if (!term || term.length < 2 || !candidate) return false;
  if (candidate === term || candidate.includes(term)) return true;
  const group = ALLERGEN_GROUPS.find((items) => items.some((item) => normalize(item) === term));
  return Boolean(group?.some((item) => candidate.includes(normalize(item))));
}

export function assessProfile(result: ScanResult, profile: LocalProfile): ProfileAssessment {
  const savedTerms = [...profile.allergies, ...profile.sensitivities].filter((term) => term.trim().length > 1);
  const labelText = [
    ...result.ingredients.map((item) => `${item.name} ${item.purpose}`),
    ...result.allergenStatements,
  ];
  const possibleMatches = [...new Set(savedTerms.filter((term) => labelText.some((text) => termsMatch(term, text))))];

  let summary: string;
  if (possibleMatches.length > 0) {
    summary = `Possible profile match: ${possibleMatches.join(", ")}. Check the full package and contact a qualified professional before consuming if this may affect you.`;
  } else if (savedTerms.length === 0) {
    summary = "No allergy or sensitivity details are saved, so a personal match check was not possible.";
  } else {
    summary = "No direct match to your saved allergies or sensitivities was detected. This is not a safety clearance.";
  }

  const frequencyNote =
    profile.frequency === "daily"
      ? "You marked this as a daily-use pattern. The label does not show ingredient amounts, so cumulative exposure cannot be estimated here."
      : profile.frequency === "weekly"
        ? "You marked this as a weekly-use pattern. Ingredient amounts are not available from this label scan."
        : null;

  return {
    possibleMatches,
    summary,
    frequencyNote,
    needsProfile: savedTerms.length === 0,
  };
}
