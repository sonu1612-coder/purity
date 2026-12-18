import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { invokeLLM } from "./_core/llm";
import { storageGetSignedUrl, storagePut } from "./storage";
import { parseLabelResponse, type ScanResult, type SourceRecord } from "../shared/label-analysis";
import { analyzeIngredientsText, enrichScanWithML, reportToScanResult } from "../shared/ingredient-ml-analyzer";

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const MAX_SCANS_PER_WINDOW = 8;
const rateLimits = new Map<string, { count: number; expiresAt: number }>();

type ImageMime = "image/jpeg" | "image/png" | "image/webp";

export interface ScanImageInput {
  imageBase64: string;
  mimeType: ImageMime;
}

function enforceRateLimit(ip: string): void {
  const now = Date.now();
  if (rateLimits.size > 500) {
    for (const [key, value] of rateLimits) if (value.expiresAt <= now) rateLimits.delete(key);
  }
  const key = ip || "unknown";
  const current = rateLimits.get(key);
  if (!current || current.expiresAt <= now) {
    rateLimits.set(key, { count: 1, expiresAt: now + RATE_WINDOW_MS });
    return;
  }
  if (current.count >= MAX_SCANS_PER_WINDOW) {
    throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Scan limit reached for now. Please try again later." });
  }
  current.count += 1;
}

function dateFromYYYYMMDD(value: unknown): string {
  const raw = typeof value === "string" ? value : "";
  if (!/^\d{8}$/.test(raw)) return raw || "Date not supplied";
  return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`;
}

async function searchPubMed(ingredientNames: string[]): Promise<SourceRecord[]> {
  const terms = ingredientNames
    .slice(0, 6)
    .map((name) => `"${name.replace(/["\\]/g, " ").slice(0, 80)}"[Title/Abstract]`)
    .join(" OR ");
  if (!terms) return [];
  const query = `(${terms}) AND (food[Title/Abstract] OR dietary[Title/Abstract] OR additive[Title/Abstract] OR safety[Title/Abstract])`;
  const params = new URLSearchParams({ db: "pubmed", term: query, retmax: "5", retmode: "json", sort: "pub+date", datetype: "pdat", reldate: "1825", tool: "Purity" });
  const searchUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?${params.toString()}`;
  const searchResponse = await fetch(searchUrl, { signal: AbortSignal.timeout(10000) });
  if (!searchResponse.ok) throw new Error(`PubMed search returned ${searchResponse.status}`);
  const searchJson = (await searchResponse.json()) as { esearchresult?: { idlist?: string[] } };
  const ids = (searchJson.esearchresult?.idlist ?? []).slice(0, 5);
  if (ids.length === 0) return [];

  const summaryParams = new URLSearchParams({ db: "pubmed", id: ids.join(","), retmode: "json", tool: "Purity" });
  const summaryResponse = await fetch(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?${summaryParams.toString()}`, { signal: AbortSignal.timeout(10000) });
  if (!summaryResponse.ok) throw new Error(`PubMed summary returned ${summaryResponse.status}`);
  const summaryJson = (await summaryResponse.json()) as { result?: Record<string, unknown> };
  const entries = summaryJson.result ?? {};
  return ids.flatMap((id): SourceRecord[] => {
    const entry = entries[id] as Record<string, unknown> | undefined;
    if (!entry) return [];
    const title = typeof entry.title === "string" ? entry.title.replace(/<[^>]*>/g, "") : "PubMed article";
    const journal = typeof entry.fulljournalname === "string" ? entry.fulljournalname : "PubMed";
    const pubdate = typeof entry.pubdate === "string" ? entry.pubdate : "Date not supplied";
    const authors = Array.isArray(entry.authors) ? entry.authors.slice(0, 2).map((author) => typeof author === "object" && author && "name" in author ? String((author as { name: unknown }).name) : "").filter(Boolean).join(", ") : "";
    return [{
      id: `pubmed-${id}`,
      kind: "research",
      publisher: journal,
      title: title.slice(0, 240),
      summary: authors ? `Recent indexed research by ${authors}. Review the article for its methods, population, and limitations.` : "Recent indexed research. Review the article for its methods, population, and limitations.",
      date: pubdate,
      url: `https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(id)}/`,
    }];
  });
}

async function searchFoodRecalls(productName: string): Promise<SourceRecord[]> {
  const queryText = productName.trim().replace(/["\\]/g, " ").replace(/[^\p{L}\p{N}\s-]/gu, " ").replace(/\s+/g, " ").slice(0, 100);
  if (queryText.length < 3) return [];
  const params = new URLSearchParams({ search: `product_description:"${queryText}"`, sort: "report_date:desc", limit: "3" });
  const url = `https://api.fda.gov/food/enforcement.json?${params.toString()}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (response.status === 404) return [];
  if (!response.ok) throw new Error(`FDA recall search returned ${response.status}`);
  const data = (await response.json()) as { results?: Array<Record<string, unknown>> };
  return (data.results ?? []).slice(0, 3).map((item, index) => {
    const description = typeof item.product_description === "string" ? item.product_description : "Food product recall";
    const reason = typeof item.reason_for_recall === "string" ? item.reason_for_recall : "Recall reason not supplied";
    const firm = typeof item.recalling_firm === "string" ? item.recalling_firm : "FDA enforcement record";
    const classification = typeof item.classification === "string" ? item.classification : "Classification not supplied";
    const reportDate = dateFromYYYYMMDD(item.report_date);
    const number = typeof item.recall_number === "string" ? item.recall_number : `${index + 1}`;
    return {
      id: `fda-${number}`,
      kind: "recall" as const,
      publisher: "U.S. FDA · openFDA",
      title: `${firm}: ${description}`.slice(0, 240),
      summary: `${reason.slice(0, 420)}${reason.length > 420 ? "…" : ""} · ${classification}`,
      date: reportDate,
      url,
      tag: classification,
    };
  });
}

export async function scanPackageLabel(input: ScanImageInput, ip: string): Promise<ScanResult> {
  enforceRateLimit(ip);
  const imageBuffer = Buffer.from(input.imageBase64, "base64");
  if (imageBuffer.length === 0 || imageBuffer.length > MAX_IMAGE_BYTES) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "The label photo must be smaller than 4 MB. Please choose a smaller image." });
  }
  const validImage = input.mimeType === "image/jpeg"
    ? imageBuffer[0] === 0xff && imageBuffer[1] === 0xd8 && imageBuffer[2] === 0xff
    : input.mimeType === "image/png"
      ? imageBuffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
      : imageBuffer.subarray(0, 4).toString("ascii") === "RIFF" && imageBuffer.subarray(8, 12).toString("ascii") === "WEBP";
  if (!validImage) throw new TRPCError({ code: "BAD_REQUEST", message: "The selected file is not a valid supported image." });

  let signedUrl: string;
  try {
    const suffix = input.mimeType === "image/png" ? "png" : input.mimeType === "image/webp" ? "webp" : "jpg";
    const stored = await storagePut(`private/labelens/scans/${randomUUID()}.${suffix}`, imageBuffer, input.mimeType);
    signedUrl = await storageGetSignedUrl(stored.key);
  } catch (error) {
    console.error("Purity private image preparation failed", error instanceof Error ? error.message : "unknown error");
    throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "Secure photo processing is temporarily unavailable. Please try again later." });
  }

  let parsed: ReturnType<typeof parseLabelResponse>;
  try {
    const response = await invokeLLM({
      maxTokens: 2200,
      messages: [
        {
          role: "system",
          content: "You read packaged-food labels carefully. Return only one JSON object, with keys productName, ingredients, allergenStatements, unreadableNotes, overallConfidence. ingredients is an array of objects with name, purpose, context, evidenceSignal, confidence. evidenceSignal must be one of mixed, emerging, limited, no-specific-signal; confidence must be low, medium, high. Transcribe only ingredients you can actually read; never fill gaps by guessing. Include a brief purpose and cautious plain-language context based on general knowledge, and say when evidence is limited or mixed. Do not claim a product is safe or harmful, do not estimate dose or personal risk, and do not give medical advice. Extract explicit Contains/May contain allergen wording separately. Report cropped, blurred, or unreadable sections in unreadableNotes. Use confidence low when uncertain.",
        },
        {
          role: "user",
          content: [
            { type: "text", text: "Read this packaged-product label. Identify the product if visible and transcribe the ingredients panel and explicit allergen warnings. Return the requested JSON only." },
            { type: "image_url", image_url: { url: signedUrl, detail: "high" } },
          ],
        },
      ],
    });
    const responseContent = response.choices?.[0]?.message?.content;
    const content = typeof responseContent === "string"
      ? responseContent
      : Array.isArray(responseContent)
        ? responseContent.filter((part) => part.type === "text").map((part) => part.text).join("\n")
        : "";
    if (!content.trim()) throw new Error("No label-reading result was returned.");
    parsed = parseLabelResponse(content);
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    console.error("Purity vision processing failed", error instanceof Error ? error.message : "unknown error");
    throw new TRPCError({ code: "BAD_GATEWAY", message: "The label could not be read just now. Try a brighter, closer photo with the ingredients panel in focus." });
  }

  const [researchResult, recallResult] = await Promise.allSettled([
    searchPubMed(parsed.ingredients.map((ingredient) => ingredient.name)),
    searchFoodRecalls(parsed.productName),
  ]);
  const sources: SourceRecord[] = [];
  if (researchResult.status === "fulfilled") sources.push(...researchResult.value);
  if (recallResult.status === "fulfilled") sources.push(...recallResult.value);

  const enriched = enrichScanWithML(parsed);

  return {
    ...enriched,
    sources,
    sourceStatus: {
      pubmed: researchResult.status === "fulfilled" ? "available" : "unavailable",
      fda: recallResult.status === "fulfilled" ? "available" : "unavailable",
    },
    scannedAt: new Date().toISOString(),
  };
}

export async function analyzeIngredientTextLabel(
  input: { ingredientsText: string; productName?: string },
  ip: string,
): Promise<ScanResult> {
  enforceRateLimit(ip);
  const report = analyzeIngredientsText(input.ingredientsText, input.productName);
  const baseResult = reportToScanResult(report);

  const ingredientNames = baseResult.ingredients.map((ingredient) => ingredient.name);
  const [researchResult, recallResult] = await Promise.allSettled([
    searchPubMed(ingredientNames),
    searchFoodRecalls(baseResult.productName),
  ]);

  const liveSources: SourceRecord[] = [];
  if (researchResult.status === "fulfilled") liveSources.push(...researchResult.value);
  if (recallResult.status === "fulfilled") liveSources.push(...recallResult.value);

  return {
    ...baseResult,
    sources: [...liveSources, ...baseResult.sources],
    sourceStatus: {
      pubmed: researchResult.status === "fulfilled" ? "available" : "unavailable",
      fda: recallResult.status === "fulfilled" ? "available" : "unavailable",
    },
  };
}
