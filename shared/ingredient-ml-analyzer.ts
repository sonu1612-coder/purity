import type { Confidence, EvidenceSignal, IngredientFinding, ScanResult, SourceRecord } from "./label-analysis";

export type RiskTier = "safe" | "caution" | "avoid" | "danger" | "unknown";

export interface IngredientKnowledgeEntry {
  aliases: string[];
  eNumber: string;
  category: string;
  risk: number; // 0 (harmless) - 10 (dangerous)
  typicalPct: string;
  meaning: string;
  safety: string;
  history: string;
  banned: string;
}

export interface AnalyzedIngredient {
  id: string;
  name: string;
  matchedAlias: string | null;
  eNumber: string;
  category: string;
  risk: number | null;
  tier: RiskTier;
  badgeText: string;
  labelPct: string | null;
  typicalPct: string;
  meaning: string;
  safety: string;
  history: string;
  banned: string;
  similarity: number;
}

export interface IngredientAnalysisReport {
  productName: string;
  rawText: string;
  score: number;
  scaleLabel: string;
  scaleTone: "healthy" | "ok" | "moderate" | "unhealthy" | "danger";
  summary: string;
  biggestConcerns: string[];
  matched: AnalyzedIngredient[];
  unknown: AnalyzedIngredient[];
  sources: SourceRecord[];
}

/**
 * Ingredient safety knowledge base compiled from EFSA, US FDA, FSSAI, and WHO/IARC guidance.
 */
export const INGREDIENT_DB: IngredientKnowledgeEntry[] = [
  {
    aliases: ["sugar", "sucrose", "added sugar"],
    eNumber: "—",
    category: "Sweetener",
    risk: 6,
    typicalPct: "Often 10–60% in snacks/drinks",
    meaning: "Refined sweetener. Gives taste and calories, no nutrients.",
    safety: "Not toxic, but excess causes obesity, diabetes, tooth decay. WHO: keep free sugar below 10% of daily calories.",
    history: "Refined from sugarcane/beet since the 1800s; consumption exploded with soft drinks and packaged snacks.",
    banned: "Not banned anywhere. Sugar taxes exist in UK, Mexico, Saudi Arabia and 50+ countries.",
  },
  {
    aliases: ["salt", "sodium chloride", "iodised salt", "iodized salt"],
    eNumber: "—",
    category: "Seasoning",
    risk: 4,
    typicalPct: "0.5–3% typical",
    meaning: "Sodium chloride. Taste, preservation, texture.",
    safety: "Essential in small amounts; excess raises blood pressure. WHO limit: under 5 g/day.",
    history: "Used for thousands of years; iodisation added in the 1900s to prevent goitre.",
    banned: "Not banned. High-salt warning labels mandatory in Chile, Mexico and others.",
  },
  {
    aliases: ["palm oil", "palmolein", "palm fat"],
    eNumber: "—",
    category: "Fat",
    risk: 6,
    typicalPct: "Often the main fat, 10–35%",
    meaning: "Cheap vegetable oil from palm fruit. High in saturated fat (~50%).",
    safety: "Raises LDL cholesterol when eaten often. Linked to deforestation.",
    history: "Became the world's most used vegetable oil after 2000 because it is cheap and stable.",
    banned: "Not banned for health. EU phasing it out of biofuel; some brands/retailers removed it.",
  },
  {
    aliases: ["hydrogenated vegetable oil", "hydrogenated oil", "vanaspati", "trans fat", "partially hydrogenated"],
    eNumber: "—",
    category: "Fat",
    risk: 10,
    typicalPct: "Was 10–40% in old snacks/bakery",
    meaning: "Oil hardened with hydrogen. Partial hydrogenation creates artificial trans fat.",
    safety: "Trans fat is the worst fat: raises bad cholesterol, lowers good, strongly linked to heart disease. WHO wants it eliminated.",
    history: "Invented 1901; Crisco/vanaspati spread worldwide, then science proved harm in the 1990s–2000s.",
    banned: "Partially hydrogenated oils banned in USA (2018) and EU limit 2%. India (FSSAI): trans fat max 2% of fat since 2022.",
  },
  {
    aliases: ["refined wheat flour", "maida", "refined flour"],
    eNumber: "—",
    category: "Carbohydrate",
    risk: 5,
    typicalPct: "Main ingredient in noodles/biscuits, 50–80%",
    meaning: "Wheat flour with fibre and nutrients removed. Fast-digesting starch.",
    safety: "Spikes blood sugar, low fibre. Fine occasionally, poor as daily staple.",
    history: "Roller milling in the 1870s made white flour cheap and popular worldwide.",
    banned: "Not banned anywhere.",
  },
  {
    aliases: ["glucose syrup", "corn syrup", "high fructose corn syrup", "hfcs", "liquid glucose"],
    eNumber: "—",
    category: "Sweetener",
    risk: 7,
    typicalPct: "5–30% in drinks/candies",
    meaning: "Syrup made from corn starch, very sweet, cheap.",
    safety: "Linked to obesity, fatty liver and diabetes when consumed in excess.",
    history: "HFCS spread in the USA in the 1970s when sugar became expensive.",
    banned: "Not banned. EU limits HFCS production; several brands removed it under consumer pressure.",
  },
  {
    aliases: ["maltodextrin"],
    eNumber: "—",
    category: "Carbohydrate",
    risk: 4,
    typicalPct: "1–20% as filler/bulking agent",
    meaning: "Processed starch powder used as filler, thickener and carrier.",
    safety: "Very high glycemic index (higher than sugar). Can disturb gut bacteria in excess.",
    history: "Developed mid-1900s for processed foods and sports drinks.",
    banned: "Not banned anywhere.",
  },
  {
    aliases: ["monosodium glutamate", "msg", "e621", "ins 621", "flavour enhancer 621"],
    eNumber: "E621",
    category: "Flavour enhancer",
    risk: 3,
    typicalPct: "0.1–0.8%",
    meaning: "Umami taste enhancer, the savoury 'Chinese salt'.",
    safety: "FDA and EFSA rate it safe at normal levels. Headache claims not proven in blind studies. High sodium though.",
    history: "Isolated in Japan in 1908 by Kikunae Ikeda; 'Chinese restaurant syndrome' scare began 1968.",
    banned: "Not banned anywhere. India requires declaration on label; banned in baby food in many countries.",
  },
  {
    aliases: ["sodium benzoate", "e211", "ins 211"],
    eNumber: "E211",
    category: "Preservative",
    risk: 5,
    typicalPct: "0.02–0.1%",
    meaning: "Stops mould and bacteria in acidic drinks and sauces.",
    safety: "Generally safe, but with vitamin C (ascorbic acid) it can form benzene, a carcinogen — found in some soft drinks in 2006.",
    history: "Used since the early 1900s; benzene scare led to reformulation by major cola brands.",
    banned: "Not banned; strict limits in EU, USA, India. Not allowed in some children's products.",
  },
  {
    aliases: ["potassium sorbate", "e202", "ins 202"],
    eNumber: "E202",
    category: "Preservative",
    risk: 2,
    typicalPct: "0.02–0.2%",
    meaning: "Prevents mould/yeast in cheese, sauces, drinks.",
    safety: "One of the safer preservatives; body breaks it down like a fatty acid.",
    history: "Discovered from rowan berries in the 1850s, industrial use from 1940s.",
    banned: "Not banned anywhere; limits apply.",
  },
  {
    aliases: ["tartrazine", "e102", "ins 102"],
    eNumber: "E102",
    category: "Colour (yellow)",
    risk: 6,
    typicalPct: "0.001–0.01%",
    meaning: "Synthetic lemon-yellow dye in drinks, candies, namkeen.",
    safety: "Can trigger hyperactivity in some children and allergy in aspirin-sensitive people.",
    history: "Coal-tar dye from 1884. Southampton study (2007) linked azo dyes to child hyperactivity.",
    banned: "EU: mandatory warning label 'may affect activity and attention in children'. Restricted in Norway and Austria; allowed in India/USA with limits.",
  },
  {
    aliases: ["sunset yellow", "e110", "ins 110"],
    eNumber: "E110",
    category: "Colour (orange)",
    risk: 6,
    typicalPct: "0.001–0.01%",
    meaning: "Synthetic orange dye in drinks, jellies, snacks.",
    safety: "Same hyperactivity concern as other azo dyes; possible allergy.",
    history: "Introduced 1929; part of the 'Southampton Six' dyes studied in 2007.",
    banned: "EU warning label required. Banned in Norway/Finland earlier; allowed India/USA with limits.",
  },
  {
    aliases: ["carmoisine", "azorubine", "e122", "ins 122"],
    eNumber: "E122",
    category: "Colour (red)",
    risk: 6,
    typicalPct: "0.001–0.01%",
    meaning: "Synthetic red dye in jams, drinks, sweets.",
    safety: "Azo dye — hyperactivity warning in EU; allergy possible.",
    history: "Developed in the 1930s from coal tar chemistry.",
    banned: "Banned in USA, Japan, Norway, Sweden. EU warning label. Allowed in India with limits.",
  },
  {
    aliases: ["ponceau 4r", "e124", "ins 124"],
    eNumber: "E124",
    category: "Colour (red)",
    risk: 7,
    typicalPct: "0.001–0.01%",
    meaning: "Synthetic red dye in drinks and desserts.",
    safety: "Azo dye with hyperactivity warning; animal studies raised cancer questions at high doses.",
    history: "Used since early 1900s; repeatedly reviewed by EFSA.",
    banned: "Banned in USA and Norway. EU warning label + strict limits. Allowed in India with limits.",
  },
  {
    aliases: ["allura red", "e129", "ins 129", "red 40"],
    eNumber: "E129",
    category: "Colour (red)",
    risk: 5,
    typicalPct: "0.001–0.01%",
    meaning: "Synthetic red dye, common in drinks/candies (Red 40 in USA).",
    safety: "EU hyperactivity warning; generally considered safe at limits by FDA/EFSA.",
    history: "Approved in USA in 1971 after other red dyes were banned.",
    banned: "EU warning label required. Allowed USA/India.",
  },
  {
    aliases: ["brilliant blue", "e133", "ins 133", "blue 1"],
    eNumber: "E133",
    category: "Colour (blue)",
    risk: 4,
    typicalPct: "0.001–0.01%",
    meaning: "Synthetic blue dye in drinks, candies, ice cream.",
    safety: "Poorly absorbed by body; allergy rare. Safer than azo dyes.",
    history: "Blue No. 1, approved in USA in 1969.",
    banned: "Was banned in several EU countries earlier; now allowed with limits. Allowed India/USA.",
  },
  {
    aliases: ["titanium dioxide", "e171", "ins 171"],
    eNumber: "E171",
    category: "Colour (white)",
    risk: 8,
    typicalPct: "0.1–1%",
    meaning: "White pigment making candies, gum and sauces look bright white.",
    safety: "EFSA (2021): cannot rule out DNA damage from nanoparticles — no longer considered safe in food.",
    history: "Used since 1920s in paint, then food. France banned it in food in 2020, EU followed.",
    banned: "BANNED in EU since 2022. Still allowed in USA and India (under review).",
  },
  {
    aliases: ["aspartame", "e951", "ins 951"],
    eNumber: "E951",
    category: "Sweetener",
    risk: 6,
    typicalPct: "0.02–0.06% (200× sweeter than sugar)",
    meaning: "Artificial sweetener in diet drinks and sugar-free gum.",
    safety: "WHO/IARC (2023): 'possibly carcinogenic' Group 2B, but JECFA kept safe limit (40 mg/kg/day). Dangerous for people with PKU disorder.",
    history: "Discovered 1965; approved 1981 after long controversy.",
    banned: "Not banned. Mandatory PKU warning in EU/USA/India.",
  },
  {
    aliases: ["sucralose", "e955", "ins 955"],
    eNumber: "E955",
    category: "Sweetener",
    risk: 4,
    typicalPct: "0.01–0.05% (600× sweeter than sugar)",
    meaning: "Chlorinated sugar sweetener, heat-stable, used in drinks/baking.",
    safety: "Approved by FDA/EFSA. Some studies link heavy use to gut microbiome changes.",
    history: "Discovered 1976 in London; approved from 1991 onwards.",
    banned: "Not banned anywhere.",
  },
  {
    aliases: ["acesulfame k", "acesulfame potassium", "e950", "ins 950"],
    eNumber: "E950",
    category: "Sweetener",
    risk: 4,
    typicalPct: "0.01–0.05%",
    meaning: "Artificial sweetener often mixed with aspartame/sucralose.",
    safety: "Approved by FDA/EFSA at limits; long-term data debated.",
    history: "Discovered 1967 in Germany.",
    banned: "Not banned anywhere.",
  },
  {
    aliases: ["saccharin", "e954", "ins 954"],
    eNumber: "E954",
    category: "Sweetener",
    risk: 4,
    typicalPct: "0.005–0.03% (300× sweeter than sugar)",
    meaning: "Oldest artificial sweetener, slight bitter aftertaste.",
    safety: "Once feared carcinogenic; delisted in 2000 after human evidence failed. Safe at limits.",
    history: "Discovered 1879; US tried to ban it in 1977, public protest stopped it.",
    banned: "Not banned; limits in EU/USA/India.",
  },
  {
    aliases: ["cyclamate", "e952", "ins 952"],
    eNumber: "E952",
    category: "Sweetener",
    risk: 6,
    typicalPct: "0.02–0.1%",
    meaning: "Artificial sweetener, often mixed with saccharin.",
    safety: "Rat bladder cancer findings (1969) led to bans; later reviews in EU found it safe at limits.",
    history: "Discovered 1937; banned in USA in 1969 and never re-approved.",
    banned: "BANNED in USA. Allowed in EU and 50+ countries. Not permitted in India.",
  },
  {
    aliases: ["stevia", "steviol glycosides", "e960", "ins 960"],
    eNumber: "E960",
    category: "Sweetener",
    risk: 1,
    typicalPct: "0.01–0.04% (250× sweeter than sugar)",
    meaning: "Sweet extract from stevia plant leaves, zero calories.",
    safety: "Considered safe by EFSA/FDA; may slightly lower blood pressure.",
    history: "Used in Paraguay for centuries; approved in EU 2011, India 2015.",
    banned: "Not banned anywhere.",
  },
  {
    aliases: ["bha", "butylated hydroxyanisole", "e320", "ins 320"],
    eNumber: "E320",
    category: "Antioxidant",
    risk: 7,
    typicalPct: "0.005–0.02% of fat",
    meaning: "Stops fats/oils from going rancid in snacks, cereals, gum.",
    safety: "IARC Group 2B (possibly carcinogenic). California lists it as carcinogen.",
    history: "Introduced 1947; animal tumour findings raised alarms from the 1980s.",
    banned: "Restricted in Japan and EU (low limits). Allowed USA/India with limits.",
  },
  {
    aliases: ["bht", "butylated hydroxytoluene", "e321", "ins 321"],
    eNumber: "E321",
    category: "Antioxidant",
    risk: 6,
    typicalPct: "0.005–0.02% of fat",
    meaning: "Preserves fats in cereals, snacks, chewing gum.",
    safety: "Mixed evidence: possible hormone/liver effects at high doses.",
    history: "Developed 1940s alongside BHA for packaged food shelf life.",
    banned: "Restricted in Japan/EU; allowed USA/India with limits.",
  },
  {
    aliases: ["tbhq", "tert-butylhydroquinone", "e319", "ins 319"],
    eNumber: "E319",
    category: "Antioxidant",
    risk: 6,
    typicalPct: "0.005–0.02% of fat",
    meaning: "Keeps fried snacks and oils from oxidising; common in instant noodles.",
    safety: "Safe at legal limits; high doses caused tumours in animal studies.",
    history: "Approved in USA 1972; widely used in Asian instant noodles.",
    banned: "Not approved in Japan. EU/USA/India allow with strict limits.",
  },
  {
    aliases: ["sodium nitrite", "e250", "ins 250"],
    eNumber: "E250",
    category: "Preservative",
    risk: 8,
    typicalPct: "0.005–0.02%",
    meaning: "Cures processed meat (sausage, salami, ham) — pink colour, stops botulism.",
    safety: "Forms nitrosamines, linked to bowel cancer. WHO: processed meat is Group 1 carcinogen.",
    history: "Used in meat curing since early 1900s; cancer link confirmed by WHO in 2015.",
    banned: "Not banned, but tightly limited in EU/USA/India. Denmark has extra-strict limits.",
  },
  {
    aliases: ["potassium bromate", "e924"],
    eNumber: "E924",
    category: "Flour improver",
    risk: 9,
    typicalPct: "0.001–0.005% in bread flour",
    meaning: "Makes bread dough stronger and loaf bigger.",
    safety: "IARC Group 2B carcinogen; kidney damage in animals.",
    history: "Used since 1914. CSE India found it in bread in 2016, causing national controversy.",
    banned: "BANNED in EU, Canada, China, Brazil and INDIA (FSSAI, 2016). Still allowed in USA (California warning).",
  },
  {
    aliases: ["carrageenan", "e407", "ins 407"],
    eNumber: "E407",
    category: "Thickener",
    risk: 5,
    typicalPct: "0.1–1%",
    meaning: "Seaweed extract thickening ice cream, chocolate milk, desserts.",
    safety: "Food-grade form approved, but gut inflammation concerns; degraded form (poligeenan) is harmful.",
    history: "Used in Ireland for centuries; industrial use from 1930s.",
    banned: "Banned in EU infant formula. Allowed elsewhere with limits.",
  },
  {
    aliases: ["xanthan gum", "e415", "ins 415"],
    eNumber: "E415",
    category: "Thickener",
    risk: 1,
    typicalPct: "0.05–0.5%",
    meaning: "Fermentation-made gum giving sauces smooth thickness.",
    safety: "Considered safe; large amounts can cause bloating.",
    history: "Discovered 1960s in US agriculture labs.",
    banned: "Not banned anywhere.",
  },
  {
    aliases: ["guar gum", "e412", "ins 412"],
    eNumber: "E412",
    category: "Thickener",
    risk: 1,
    typicalPct: "0.1–1%",
    meaning: "Guar bean powder, thickens ice cream and sauces. India is top producer.",
    safety: "Safe; a soluble fibre. Excess may cause gas.",
    history: "Traditional Indian crop; global food use from 1950s.",
    banned: "Not banned anywhere.",
  },
  {
    aliases: ["lecithin", "soya lecithin", "soy lecithin", "e322", "ins 322"],
    eNumber: "E322",
    category: "Emulsifier",
    risk: 1,
    typicalPct: "0.1–0.5%",
    meaning: "Helps oil and water mix; keeps chocolate smooth.",
    safety: "Safe; also a nutrient (choline source).",
    history: "Isolated from egg yolk in 1845; now mostly from soy/sunflower.",
    banned: "Not banned anywhere.",
  },
  {
    aliases: ["citric acid", "e330", "ins 330"],
    eNumber: "E330",
    category: "Acidity regulator",
    risk: 1,
    typicalPct: "0.1–1%",
    meaning: "Sour taste + preservation, same acid as in lemons.",
    safety: "Safe; excess may erode tooth enamel in fizzy drinks.",
    history: "Isolated from lemons in 1784; now made by fermentation.",
    banned: "Not banned anywhere.",
  },
  {
    aliases: ["phosphoric acid", "e338", "ins 338"],
    eNumber: "E338",
    category: "Acidity regulator",
    risk: 5,
    typicalPct: "0.05–0.1% in colas",
    meaning: "Sharp tangy acid in cola drinks; stops mould.",
    safety: "Linked to lower bone density and tooth erosion with heavy cola intake.",
    history: "Used in Coca-Cola since the 1900s.",
    banned: "Not banned; limits apply.",
  },
  {
    aliases: ["caffeine"],
    eNumber: "—",
    category: "Stimulant",
    risk: 4,
    typicalPct: "30–80 mg per energy drink can",
    meaning: "Stimulant in coffee, tea, cola, energy drinks.",
    safety: "Safe up to ~400 mg/day for adults. Not recommended for children/pregnancy in excess.",
    history: "Coffee/tea use for 1000+ years; isolated chemically in 1819.",
    banned: "Not banned. EU requires 'high caffeine content' warning above 150 mg/L.",
  },
  {
    aliases: ["taurine"],
    eNumber: "—",
    category: "Amino acid",
    risk: 2,
    typicalPct: "0.1–0.4% in energy drinks",
    meaning: "Amino acid added to energy drinks for marketing/performance claims.",
    safety: "EFSA found no safety concern at energy-drink levels.",
    history: "First isolated from ox bile in 1827; energy drink use from 1987 (Red Bull).",
    banned: "Was restricted in France/Denmark earlier; now allowed in EU. Allowed India.",
  },
  {
    aliases: ["caramel colour", "caramel color", "e150d", "ins 150d", "e150", "ins 150"],
    eNumber: "E150d",
    category: "Colour (brown)",
    risk: 4,
    typicalPct: "0.05–0.5%",
    meaning: "Brown colour in colas, sauces, baked goods. E150d is ammonia-processed.",
    safety: "E150d can contain 4-MEI, a possible carcinogen; levels regulated.",
    history: "One of the oldest food colours; 4-MEI scare in colas in 2011–2014.",
    banned: "Not banned; 4-MEI limits in California (Prop 65) and EU.",
  },
  {
    aliases: ["annatto", "e160b", "ins 160b"],
    eNumber: "E160b",
    category: "Colour (natural)",
    risk: 1,
    typicalPct: "0.001–0.05%",
    meaning: "Natural orange-yellow colour from achiote seeds.",
    safety: "Generally safe; rare allergy.",
    history: "Used by indigenous peoples of the Americas for centuries.",
    banned: "Not banned anywhere.",
  },
  {
    aliases: ["mono and diglycerides", "monoglycerides", "e471", "ins 471", "emulsifier 471"],
    eNumber: "E471",
    category: "Emulsifier",
    risk: 3,
    typicalPct: "0.1–0.5%",
    meaning: "Keeps bread soft, ice cream creamy, prevents oil separation.",
    safety: "Approved safe; a 2023 study linked high emulsifier intake to heart disease risk.",
    history: "Industrial use from 1930s in margarine and bakery.",
    banned: "Not banned anywhere.",
  },
  {
    aliases: ["silicon dioxide", "e551", "ins 551", "anticaking agent 551"],
    eNumber: "E551",
    category: "Anti-caking",
    risk: 3,
    typicalPct: "0.1–2% in spice/powder mixes",
    meaning: "Stops powders (spices, coffee, masala) from clumping.",
    safety: "EFSA asked for more nanoparticle data; currently allowed.",
    history: "Sand-derived; food use expanded with instant mixes.",
    banned: "Not banned; under review in EU.",
  },
  {
    aliases: ["disodium guanylate", "e627", "ins 627", "disodium inosinate", "e631", "ins 631", "flavour enhancer 627", "flavour enhancer 631"],
    eNumber: "E627/E631",
    category: "Flavour enhancer",
    risk: 3,
    typicalPct: "0.01–0.05%",
    meaning: "Umami boosters used with MSG in noodles, soups, chips.",
    safety: "Safe at limits; avoid for gout patients (purines). Not for babies.",
    history: "Derived from yeast/meat extracts research in Japan, 1900s.",
    banned: "Not banned; banned in baby food in many countries.",
  },
  {
    aliases: ["sodium bicarbonate", "baking soda", "e500", "ins 500"],
    eNumber: "E500",
    category: "Raising agent",
    risk: 1,
    typicalPct: "0.1–1%",
    meaning: "Makes biscuits/cakes rise; also antacid.",
    safety: "Safe; adds sodium.",
    history: "Used since 1840s in home and industrial baking.",
    banned: "Not banned anywhere.",
  },
  {
    aliases: ["whey", "whey powder", "milk solids", "skimmed milk powder"],
    eNumber: "—",
    category: "Dairy",
    risk: 1,
    typicalPct: "1–20%",
    meaning: "Milk protein/solids for nutrition, taste and texture.",
    safety: "Nutritious; issue only for milk allergy/lactose intolerance.",
    history: "Cheese by-product turned protein supplement industry after 1970s.",
    banned: "Not banned anywhere.",
  },
  {
    aliases: ["cocoa", "cocoa powder", "cocoa butter"],
    eNumber: "—",
    category: "Natural",
    risk: 1,
    typicalPct: "1–30% in chocolate",
    meaning: "From cacao beans; flavour, colour, antioxidants.",
    safety: "Safe; contains small caffeine/theobromine. Watch added sugar in chocolate.",
    history: "Used by Maya/Aztec civilisations 3000+ years ago.",
    banned: "Not banned anywhere.",
  },
  {
    aliases: ["erythritol", "e968", "ins 968"],
    eNumber: "E968",
    category: "Sweetener",
    risk: 3,
    typicalPct: "1–10% in sugar-free products",
    meaning: "Sugar alcohol sweetener, near-zero calories.",
    safety: "Approved safe; a 2023 study linked high blood levels to clot risk — research ongoing.",
    history: "Discovered 1848; commercial use from 1990s.",
    banned: "Not banned anywhere.",
  },
  {
    aliases: ["sorbitol", "e420", "ins 420"],
    eNumber: "E420",
    category: "Sweetener",
    risk: 2,
    typicalPct: "1–15% in sugar-free gum/candy",
    meaning: "Sugar alcohol sweetener and humectant.",
    safety: "Safe; excess causes laxative effect (label warning required).",
    history: "Found in rowan berries 1872; industrial sweetener from 1900s.",
    banned: "Not banned anywhere.",
  },
  {
    aliases: ["propylene glycol", "e1520", "ins 1520"],
    eNumber: "E1520",
    category: "Humectant",
    risk: 4,
    typicalPct: "0.1–1%",
    meaning: "Keeps food moist; carries flavours/colours.",
    safety: "Approved at limits; also used in antifreeze/vape liquid, which worries consumers.",
    history: "Industrial chemical adopted into food in mid-1900s.",
    banned: "Banned in cat food (EU/USA); allowed in human food with limits.",
  },
  {
    aliases: ["sudan dye", "sudan i", "sudan red"],
    eNumber: "—",
    category: "Illegal dye",
    risk: 10,
    typicalPct: "Illegal — should be 0%",
    meaning: "Industrial red dye sometimes illegally added to chilli powder/palm oil.",
    safety: "Carcinogenic. Never safe in food.",
    history: "2003–2005 Sudan dye scandals forced EU-wide testing of spices.",
    banned: "BANNED in food everywhere, including India and EU.",
  },
  {
    aliases: ["rhodamine b"],
    eNumber: "—",
    category: "Illegal dye",
    risk: 10,
    typicalPct: "Illegal — should be 0%",
    meaning: "Bright pink industrial dye illegally used in sweets/cotton candy.",
    safety: "Toxic, possible carcinogen. Never safe in food.",
    history: "Repeated FSSAI crackdowns in India on coloured sweets and cotton candy.",
    banned: "BANNED in food in India and most countries.",
  },
  {
    aliases: ["mineral oil", "liquid paraffin"],
    eNumber: "—",
    category: "Glazing agent",
    risk: 6,
    typicalPct: "Trace–0.5%",
    meaning: "Shine/coating on candies, dried fruit; also packaging contamination.",
    safety: "MOSH/MOAH fractions can accumulate in body; MOAH possibly carcinogenic.",
    history: "EU monitoring since 2017 after contamination found in cereals/chocolate.",
    banned: "Not fully banned; EU limits and monitoring; FSSAI restricts use.",
  },
  {
    aliases: ["refined soybean oil", "soybean oil", "sunflower oil", "rice bran oil", "vegetable oil", "edible vegetable oil"],
    eNumber: "—",
    category: "Fat",
    risk: 3,
    typicalPct: "Often 10–35% in fried snacks",
    meaning: "Common cooking/frying oils.",
    safety: "Better than palm/trans fat; problem is quantity and repeated frying (oxidised oil).",
    history: "Refined seed oils became dominant after 1950s.",
    banned: "Not banned anywhere.",
  },
  {
    aliases: ["dextrose", "glucose"],
    eNumber: "—",
    category: "Sweetener",
    risk: 5,
    typicalPct: "1–20%",
    meaning: "Pure glucose sugar, fast energy, browning.",
    safety: "Same issues as sugar: spikes blood glucose.",
    history: "Industrial starch hydrolysis product since 1800s.",
    banned: "Not banned anywhere.",
  },
  {
    aliases: ["fructose"],
    eNumber: "—",
    category: "Sweetener",
    risk: 6,
    typicalPct: "1–20%",
    meaning: "Fruit sugar, very sweet; added form stresses the liver.",
    safety: "Excess linked to fatty liver and gout. Whole fruit fructose is fine (with fibre).",
    history: "Crystalline fructose marketed as 'healthy sugar' in 1970s — later debunked.",
    banned: "Not banned anywhere.",
  },
];

export const REGULATORY_SOURCES: SourceRecord[] = [
  {
    id: "src-off",
    kind: "research",
    publisher: "Open Food Facts",
    title: "Open Food Facts — open product & additive database",
    summary: "Community-maintained database of packaged food ingredients and Nutri-Score ratings.",
    date: "Live",
    url: "https://world.openfoodfacts.org",
  },
  {
    id: "src-efsa",
    kind: "research",
    publisher: "EFSA",
    title: "European Food Safety Authority — food additive safety opinions",
    summary: "Scientific risk assessments and acceptable daily intake reviews for EU food additives.",
    date: "Reference",
    url: "https://www.efsa.europa.eu/en/topics/topic/food-additives",
  },
  {
    id: "src-fda",
    kind: "research",
    publisher: "US FDA",
    title: "Food Additives & GRAS substances",
    summary: "US Food and Drug Administration regulatory status for food ingredients and colour additives.",
    date: "Reference",
    url: "https://www.fda.gov/food/food-ingredients-packaging/food-additives",
  },
  {
    id: "src-fssai",
    kind: "research",
    publisher: "FSSAI (India)",
    title: "Food Safety and Standards Authority of India — standards & restrictions",
    summary: "Indian food safety limits, mandatory declarations, and banned substance notices.",
    date: "Reference",
    url: "https://www.fssai.gov.in",
  },
  {
    id: "src-who",
    kind: "research",
    publisher: "WHO / IARC",
    title: "Carcinogen classifications & sugar/salt dietary guidelines",
    summary: "World Health Organization guidance on free sugars, sodium, trans fats, and IARC hazard groups.",
    date: "Reference",
    url: "https://www.who.int/news-room/fact-sheets/detail/healthy-diet",
  },
];

function normalizeText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9%.,() ]+/g, " ").replace(/\s+/g, " ").trim();
}

function cleanToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Normalized Levenshtein similarity (1 - editDistance / maxLen) for OCR typos.
 */
function levenshteinSimilarity(a: string, b: string): number {
  const s1 = cleanToken(a);
  const s2 = cleanToken(b);
  const len1 = s1.length;
  const len2 = s2.length;
  if (len1 === 0 || len2 === 0) return 0;

  let prev = Array.from({ length: len2 + 1 }, (_, i) => i);
  for (let i = 1; i <= len1; i++) {
    const curr = [i];
    for (let j = 1; j <= len2; j++) {
      const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    prev = curr;
  }
  return 1 - prev[len2] / Math.max(len1, len2);
}

function fuzzySimilarity(a: string, b: string): number {
  return Math.max(trigramCosineSimilarity(a, b), levenshteinSimilarity(a, b));
}
function trigramCosineSimilarity(a: string, b: string): number {
  const s1 = `  ${cleanToken(a)}  `;
  const s2 = `  ${cleanToken(b)}  `;
  if (s1.length < 5 || s2.length < 5) return 0;

  const map1 = new Map<string, number>();
  for (let i = 0; i <= s1.length - 3; i++) {
    const tri = s1.slice(i, i + 3);
    map1.set(tri, (map1.get(tri) ?? 0) + 1);
  }

  const map2 = new Map<string, number>();
  for (let i = 0; i <= s2.length - 3; i++) {
    const tri = s2.slice(i, i + 3);
    map2.set(tri, (map2.get(tri) ?? 0) + 1);
  }

  let dot = 0;
  let mag1 = 0;
  let mag2 = 0;
  for (const [k, v] of map1) {
    mag1 += v * v;
    const v2 = map2.get(k);
    if (v2) dot += v * v2;
  }
  for (const v of map2.values()) {
    mag2 += v * v;
  }

  if (mag1 === 0 || mag2 === 0) return 0;
  return dot / (Math.sqrt(mag1) * Math.sqrt(mag2));
}

export function getRiskTier(risk: number | null): { tier: RiskTier; badgeText: string } {
  if (risk === null) return { tier: "unknown", badgeText: "Verify" };
  if (risk <= 2) return { tier: "safe", badgeText: "Safe" };
  if (risk <= 4) return { tier: "caution", badgeText: "Caution" };
  if (risk <= 7) return { tier: "avoid", badgeText: "Avoid / limit" };
  return { tier: "danger", badgeText: "Dangerous" };
}

export function getScaleLabel(score: number): {
  label: string;
  tone: IngredientAnalysisReport["scaleTone"];
} {
  if (score >= 80) return { label: "Healthy", tone: "healthy" };
  if (score >= 60) return { label: "Mostly OK", tone: "ok" };
  if (score >= 40) return { label: "Moderate — eat occasionally", tone: "moderate" };
  if (score >= 20) return { label: "Unhealthy — limit strongly", tone: "unhealthy" };
  return { label: "Very unhealthy — avoid", tone: "danger" };
}

function capitalize(value: string): string {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}

/**
 * Analyzes a raw ingredients string using the curated knowledge base plus
 * trigram cosine fuzzy matching and position-weighted risk scoring.
 */
export function analyzeIngredientsText(
  rawText: string,
  productName = "Analyzed label",
  extraSources: SourceRecord[] = [],
): IngredientAnalysisReport {
  const trimmed = rawText.trim();
  const normalizedFull = ` ${normalizeText(trimmed)} `;

  const matchedMap = new Map<IngredientKnowledgeEntry, AnalyzedIngredient>();

  // 1. Exact/substring alias scan across full text (captures multi-word aliases & label %)
  for (const entry of INGREDIENT_DB) {
    for (const alias of entry.aliases) {
      const idx = normalizedFull.indexOf(alias);
      if (idx !== -1) {
        const near = normalizedFull.slice(idx, idx + alias.length + 16);
        const pctMatch = near.match(/(\d+(?:\.\d+)?)\s*%/);
        const { tier, badgeText } = getRiskTier(entry.risk);
        matchedMap.set(entry, {
          id: `${entry.eNumber}-${alias}`,
          name: capitalize(alias),
          matchedAlias: alias,
          eNumber: entry.eNumber,
          category: entry.category,
          risk: entry.risk,
          tier,
          badgeText,
          labelPct: pctMatch ? `${pctMatch[1]}% (printed on label)` : null,
          typicalPct: entry.typicalPct,
          meaning: entry.meaning,
          safety: entry.safety,
          history: entry.history,
          banned: entry.banned,
          similarity: 1,
        });
        break;
      }
    }
  }

  // 2. Tokenize comma/semicolon-separated parts for fuzzy OCR matching + unknown list
  const rawParts = trimmed
    .split(/[,;•\n]/)
    .map((part) => part.replace(/\(.*?\)/g, "").trim())
    .filter((part) => part.length > 2 && part.length < 55 && !/^ingredients?\b/i.test(part));

  const unknown: AnalyzedIngredient[] = [];
  const seenUnknown = new Set<string>();

  for (const part of rawParts) {
    const cleanPart = cleanToken(part);
    if (!cleanPart) continue;

    // Already covered by exact match?
    const coveredByExact = [...matchedMap.keys()].some((entry) =>
      entry.aliases.some((alias) => cleanPart.includes(cleanToken(alias))),
    );
    if (coveredByExact) continue;

    // Fuzzy trigram similarity check against knowledge base
    let bestEntry: IngredientKnowledgeEntry | null = null;
    let bestAlias = "";
    let bestSim = 0;

    for (const entry of INGREDIENT_DB) {
      if (matchedMap.has(entry)) continue;
      for (const alias of entry.aliases) {
        if (alias.length < 4) continue;
        const sim = fuzzySimilarity(cleanPart, alias);
        if (sim > bestSim) {
          bestSim = sim;
          bestEntry = entry;
          bestAlias = alias;
        }
      }
    }

    if (bestEntry && bestSim >= 0.72) {
      const pctMatch = part.match(/(\d+(?:\.\d+)?)\s*%/);
      const { tier, badgeText } = getRiskTier(bestEntry.risk);
      matchedMap.set(bestEntry, {
        id: `${bestEntry.eNumber}-${bestAlias}`,
        name: capitalize(part.replace(/\s*\d+(?:\.\d+)?\s*%/, "").trim()),
        matchedAlias: bestAlias,
        eNumber: bestEntry.eNumber,
        category: bestEntry.category,
        risk: bestEntry.risk,
        tier,
        badgeText,
        labelPct: pctMatch ? `${pctMatch[1]}% (printed on label)` : null,
        typicalPct: bestEntry.typicalPct,
        meaning: bestEntry.meaning,
        safety: bestEntry.safety,
        history: bestEntry.history,
        banned: bestEntry.banned,
        similarity: Number(bestSim.toFixed(2)),
      });
      continue;
    }

    if (!seenUnknown.has(cleanPart) && unknown.length < 12) {
      seenUnknown.add(cleanPart);
      unknown.push({
        id: `unknown-${cleanPart}`,
        name: capitalize(part),
        matchedAlias: null,
        eNumber: "—",
        category: "Unclassified",
        risk: null,
        tier: "unknown",
        badgeText: "Verify",
        labelPct: null,
        typicalPct: "Not in local safety database",
        meaning: "Not in the local additive/ingredient knowledge base yet.",
        safety: "Verify with Open Food Facts or the package nutrition panel.",
        history: "No local history entry.",
        banned: "Check local regulatory guidance.",
        similarity: 0,
      });
    }
  }

  const matched = [...matchedMap.values()].sort((a, b) => (b.risk ?? 0) - (a.risk ?? 0));

  // Weighted risk penalty (matches ingredient-analyzer.html formula: risk * 2.4)
  const penalty = matched.reduce((sum, item) => sum + (item.risk ?? 0) * 2.4, 0);
  const score = matched.length ? Math.max(2, Math.min(98, Math.round(100 - penalty))) : 50;
  const { label: scaleLabel, tone: scaleTone } = getScaleLabel(score);

  const biggestConcerns = matched
    .filter((item) => (item.risk ?? 0) >= 4)
    .slice(0, 3)
    .map((item) => item.name);

  const summary = matched.length
    ? biggestConcerns.length
      ? `Score based on ${matched.length} recognised ingredients. Biggest concerns: ${biggestConcerns.join(", ")}.`
      : `Score based on ${matched.length} recognised ingredients with low risk signals.`
    : "No known ingredients recognised — score is neutral. Check the text and try again.";

  return {
    productName: productName.trim() || "Analyzed label",
    rawText: trimmed,
    score,
    scaleLabel,
    scaleTone,
    summary,
    biggestConcerns,
    matched,
    unknown,
    sources: [...extraSources, ...REGULATORY_SOURCES],
  };
}

function toEvidenceSignal(risk: number | null): EvidenceSignal {
  if (risk === null) return "limited";
  if (risk >= 6) return "mixed";
  if (risk >= 3) return "emerging";
  return "no-specific-signal";
}

function toConfidence(similarity: number): Confidence {
  if (similarity >= 0.95) return "high";
  if (similarity >= 0.72) return "medium";
  return "low";
}

/**
 * Converts an IngredientAnalysisReport into Purity's standard ScanResult so it
 * integrates with History and Profile allergy/sensitivity matching.
 */
export function reportToScanResult(report: IngredientAnalysisReport): ScanResult {
  const combined = [...report.matched, ...report.unknown].slice(0, 24);
  const ingredients: IngredientFinding[] = combined.map((item) => ({
    name: item.eNumber !== "—" ? `${item.name} (${item.eNumber})` : item.name,
    purpose: `${item.category} · ${item.meaning}`,
    context: item.risk !== null ? `${item.safety} Regulatory: ${item.banned}` : item.safety,
    evidenceSignal: toEvidenceSignal(item.risk),
    confidence: toConfidence(item.similarity),
  }));

  return {
    productName: report.productName,
    ingredients,
    allergenStatements: [],
    unreadableNotes: [],
    overallConfidence: report.matched.length > 0 ? "high" : "low",
    sources: report.sources,
    sourceStatus: { pubmed: "available", fda: "available" },
    healthScore: {
      score: report.score,
      scaleLabel: report.scaleLabel,
      summary: report.summary,
    },
    scannedAt: new Date().toISOString(),
  };
}

/**
 * Enriches an existing parsed label scan with the ML risk score and regulatory/safety
 * knowledge base without altering Purity's existing ScanResult contract.
 */
export function enrichScanWithML(
  parsed: Pick<ScanResult, "productName" | "ingredients" | "allergenStatements" | "unreadableNotes" | "overallConfidence">,
): Pick<ScanResult, "productName" | "ingredients" | "allergenStatements" | "unreadableNotes" | "overallConfidence" | "healthScore"> {
  const rawText = parsed.ingredients.map((item) => item.name).join(", ");
  const report = analyzeIngredientsText(rawText, parsed.productName);

  const enrichedIngredients = parsed.ingredients.map((item) => {
    const cleanName = cleanToken(item.name);
    const match = report.matched.find(
      (m) =>
        (m.matchedAlias && cleanName.includes(cleanToken(m.matchedAlias))) ||
        fuzzySimilarity(cleanName, m.name) >= 0.72,
    );
    if (!match) return item;

    const regulatoryNote =
      match.banned && match.banned !== "Not banned anywhere."
        ? ` Regulatory: ${match.banned}`
        : "";
    const riskNote = match.risk !== null ? ` [Risk ${match.risk}/10 · ${match.badgeText}]` : "";

    return {
      ...item,
      context: `${item.context} ${match.safety}${regulatoryNote}${riskNote}`.trim().slice(0, 460),
      evidenceSignal: item.evidenceSignal === "no-specific-signal" && (match.risk ?? 0) >= 6
        ? "mixed"
        : item.evidenceSignal,
    };
  });

  return {
    ...parsed,
    ingredients: enrichedIngredients,
    healthScore: {
      score: report.score,
      scaleLabel: report.scaleLabel,
      summary: report.summary,
    },
  };
}
