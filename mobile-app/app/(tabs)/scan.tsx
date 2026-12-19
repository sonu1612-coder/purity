import { useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { ActivityIndicator, Image, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import Constants from "expo-constants";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import TextRecognition from "@react-native-ml-kit/text-recognition";
import { TextInput } from "react-native";
import { AppFrame, Brand, PageHeader, palette, PrimaryButton, SectionHeading, Surface } from "@/components/labelens-ui";
import { useLabelens } from "@/lib/labelens-state";
import { assessProfile, type EvidenceSignal, type ScanResult, type SourceRecord } from "@/shared/label-analysis";

type SelectedPhoto = { uri: string };

const evidenceLabel: Record<EvidenceSignal, string> = {
  mixed: "Evidence is mixed",
  emerging: "Emerging evidence",
  limited: "Limited evidence",
  "no-specific-signal": "No specific signal found",
};

const API_BASE_URL = (
  Constants.expoConfig?.extra?.apiBaseUrl ||
  process.env.EXPO_PUBLIC_API_BASE_URL ||
  "https://purity-cyan.vercel.app"
).replace(/\/+$/, "");

function SourceCard({ source }: { source: SourceRecord }) {
  const open = () => { void Linking.openURL(source.url).catch(() => undefined); };
  return (
    <Pressable onPress={open} style={({ pressed }) => [styles.sourceCard, pressed && { opacity: 0.8 }]}>
      <View style={[styles.sourceIcon, source.kind === "recall" && styles.recallIcon]}>
        <Ionicons name={source.kind === "recall" ? "alert-circle-outline" : "book-outline"} size={18} color={source.kind === "recall" ? palette.coral : palette.ink} />
      </View>
      <View style={{ flex: 1 }}>
        <View style={styles.sourceTop}><Text style={styles.sourcePublisher}>{source.publisher}</Text><Text style={styles.sourceDate}>{source.date}</Text></View>
        <Text numberOfLines={3} style={styles.sourceTitle}>{source.title}</Text>
        <Text numberOfLines={3} style={styles.sourceSummary}>{source.summary}</Text>
        <View style={styles.sourceLink}><Text style={styles.sourceLinkText}>Open source record</Text><Ionicons name="open-outline" size={13} color={palette.ink} /></View>
      </View>
    </Pressable>
  );
}

export default function ScanScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ historyId?: string | string[] }>();
  const { profile, history, addScan } = useLabelens();
  const historyId = Array.isArray(params.historyId) ? params.historyId[0] : params.historyId;
  const [photo, setPhoto] = useState<SelectedPhoto | null>(null);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [fallbackVisible, setFallbackVisible] = useState(false);
  const [productName, setProductName] = useState("");
  const [pastedIngredients, setPastedIngredients] = useState("");
  const [readingLocally, setReadingLocally] = useState(false);
  const generation = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const scan = useMutation({
    mutationFn: async (payload: { ingredientsText: string; productName?: string; generation: number }): Promise<ScanResult> => {
      const activeController = new AbortController();
      controller.current = activeController;
      const response = await fetch(`${API_BASE_URL}/api/scan-text`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ ingredientsText: payload.ingredientsText, ...(payload.productName?.trim() ? { productName: payload.productName.trim() } : {}), fetch_live_sources: false }),
        signal: activeController.signal,
      });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const apiMessage = typeof body === "object" && body !== null && "error" in body
          ? (body as { error?: { message?: unknown } }).error?.message
          : undefined;
        throw new Error(typeof apiMessage === "string" ? apiMessage : `Purity could not read these ingredients (HTTP ${response.status}).`);
      }
      if (typeof body !== "object" || body === null || !("ingredients" in body) || !Array.isArray((body as { ingredients?: unknown }).ingredients)) {
        throw new Error("The scan service returned an unexpected result. Please try again.");
      }
      const result = body as ScanResult;
      if (result.ingredients.length === 0) throw new Error("No readable ingredient list was found.");
      return result;
    },
    onSuccess: (data, variables) => {
      if (variables.generation !== generation.current) return;
      setScanResult(data); addScan(data); setErrorMessage(""); setFallbackVisible(false);
    },
    onError: (error, variables) => {
      if (variables.generation !== generation.current || (error instanceof Error && error.name === "AbortError")) return;
      setErrorMessage(error.message || "Purity could not read the ingredients."); setFallbackVisible(true);
    },
  });
  const selectedHistory = historyId ? history.find((entry) => entry.id === historyId) : undefined;
  const result = selectedHistory?.result ?? scanResult;

  async function selectPhoto(source: "camera" | "library") {
    setErrorMessage("");
    if (source === "camera" && Platform.OS !== "web") {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) { setErrorMessage("Camera access is needed to photograph a label. You can also choose a saved photo."); return; }
    }
    if (source === "library" && Platform.OS !== "web") {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) { setErrorMessage("Photo-library access is needed to choose a label image."); return; }
    }
    try {
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.65, exif: false };
      const picked = source === "camera" ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      if (picked.canceled || !picked.assets?.[0]) return;
      const asset = picked.assets[0];
      setPhoto({ uri: asset.uri });
      setScanResult(null);
      router.setParams({ historyId: undefined });
      setErrorMessage("");
    } catch {
      setErrorMessage("The photo could not be opened. Try choosing an image from your library.");
    }
  }

  function startFresh() {
    generation.current += 1;
    controller.current?.abort(); controller.current = null;
    scan.reset();
    setPhoto(null); setScanResult(null); setErrorMessage(""); setFallbackVisible(false);
    setReadingLocally(false); setProductName(""); setPastedIngredients("");
    router.setParams({ historyId: undefined });
  }

  async function runScan() {
    if (!photo || scan.isPending || readingLocally) return;
    const currentGeneration = ++generation.current;
    setErrorMessage(""); setFallbackVisible(false); setReadingLocally(true);
    try {
      const recognized = await TextRecognition.recognize(photo.uri);
      if (currentGeneration !== generation.current) return;
      const ingredientsText = recognized.text?.trim();
      if (!ingredientsText) throw new Error("No text could be read from this photo.");
      setReadingLocally(false);
      scan.mutate({ ingredientsText, productName, generation: currentGeneration });
    } catch (error) {
      if (currentGeneration !== generation.current) return;
      setReadingLocally(false); setFallbackVisible(true);
      setErrorMessage(error instanceof Error ? error.message : "Text recognition did not work. You can paste the ingredients instead.");
    }
  }

  function analyzePastedIngredients() {
    const text = pastedIngredients.trim();
    if (!text || scan.isPending) return;
    setErrorMessage(""); setFallbackVisible(false);
    scan.mutate({ ingredientsText: text, productName, generation: ++generation.current });
  }

  const openGoogleImages = () => {
    const query = productName.trim();
    if (!query) { setErrorMessage("Enter a brand or product name to search."); setFallbackVisible(true); return; }
    void Linking.openURL(`https://www.google.com/search?tbm=isch&q=${encodeURIComponent(query)}`).catch(() => setErrorMessage("Could not open Google Images."));
  };

  const assessment = result ? assessProfile(result, profile) : null;

  return (
    <AppFrame>
      <SafeAreaView edges={["top"]} style={styles.safe}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={styles.topbar}><Brand compact /><View style={styles.securePill}><Ionicons name="lock-closed-outline" size={12} color={palette.ink} /><Text style={styles.secureText}>PRIVATE CHECK</Text></View></View>
          <PageHeader eyebrow="LABEL SCANNER" title={result ? "Your label, decoded." : "Let’s read the label."} />

          {!result ? (
            <>
              {photo ? (
                <View style={styles.photoBox}>
                  <Image source={{ uri: photo.uri }} style={styles.photo} resizeMode="cover" />
                  <Pressable onPress={startFresh} style={styles.changePhoto}><Ionicons name="close" size={16} color={palette.white} /><Text style={styles.changePhotoText}>Change photo</Text></Pressable>
                </View>
              ) : (
                <View style={styles.captureCard}>
                  <View style={styles.captureGraphic}>
                    <View style={styles.captureCornerA} /><View style={styles.captureCornerB} />
                    <Ionicons name="document-text-outline" size={31} color={palette.ink} />
                    <View style={styles.captureSpark}><Ionicons name="scan-outline" size={14} color={palette.ink} /></View>
                  </View>
                  <Text style={styles.captureTitle}>Start with the ingredients panel</Text>
                  <Text style={styles.captureCopy}>Lay the package flat. Keep small print in focus and include any “Contains” or “May contain” statement.</Text>
                  <View style={styles.captureActions}>
                    <Pressable style={({ pressed }) => [styles.captureAction, pressed && { opacity: 0.75 }]} onPress={() => void selectPhoto("camera")}>
                      <Ionicons name="camera-outline" size={21} color={palette.white} /><Text style={styles.captureActionText}>Take a photo</Text>
                    </Pressable>
                    <Pressable style={({ pressed }) => [styles.captureActionSecondary, pressed && { opacity: 0.75 }]} onPress={() => void selectPhoto("library")}>
                      <Ionicons name="image-outline" size={20} color={palette.ink} /><Text style={styles.captureActionSecondaryText}>Upload photo</Text>
                    </Pressable>
                  </View>
                </View>
              )}

              {photo ? (
                <View style={styles.photoActions}>
                  <Text style={styles.readyText}><Ionicons name="checkmark-circle" size={15} color="#47785B" />  Label photo ready to read</Text>
                  <PrimaryButton title={(readingLocally || scan.isPending) ? "Reading your label…" : "Analyze ingredients"} icon="scan-outline" onPress={runScan} disabled={scan.isPending || readingLocally} />
                </View>
              ) : null}

              {(scan.isPending || readingLocally) ? (
                <Surface style={styles.loadingCard}>
                  <ActivityIndicator color={palette.ink} />
                  <View style={{ flex: 1 }}><Text style={styles.loadingTitle}>{readingLocally ? "Reading text on your device" : "Analyzing ingredients"}</Text><Text style={styles.loadingCopy}>Your photo stays on this device. No live source lookups are being made.</Text></View>
                </Surface>
              ) : null}
              {errorMessage ? <View style={styles.errorBox}><Ionicons name="alert-circle-outline" size={19} color={palette.coral} /><Text style={styles.errorText}>{errorMessage}</Text></View> : null}

              {fallbackVisible && !scan.isPending && !readingLocally ? (
                <Surface style={styles.fallbackCard}>
                  <Text style={styles.fallbackTitle}>Try another way</Text>
                  <Text style={styles.fallbackCopy}>Search for this product or paste the ingredient list from its product page.</Text>
                  <TextInput value={productName} onChangeText={setProductName} placeholder="Brand or product name" style={styles.input} />
                  <Pressable style={styles.googleButton} onPress={openGoogleImages}><Ionicons name="search-outline" size={17} color={palette.white} /><Text style={styles.googleButtonText}>Search Google Images</Text></Pressable>
                  <Text style={styles.googlePrivacy}>Only the typed search text is shared with Google. No image is uploaded.</Text>
                  <TextInput value={pastedIngredients} onChangeText={setPastedIngredients} placeholder="Paste ingredients and allergen statements here" multiline textAlignVertical="top" style={[styles.input, styles.multilineInput]} />
                  <PrimaryButton title="Analyze pasted ingredients" icon="document-text-outline" onPress={analyzePastedIngredients} disabled={!pastedIngredients.trim() || scan.isPending} />
                </Surface>
              ) : null}

              <View style={styles.privacyCard}>
                <Ionicons name="lock-closed-outline" size={17} color={palette.ink} />
                <Text style={styles.privacyText}>Text is read on your device. Only recognized or pasted ingredient text (and an optional product name) is sent to Purity for analysis—not the photo or your profile. The photo is not uploaded.</Text>
              </View>
              <View style={styles.sourceFootnote}><Ionicons name="globe-outline" size={15} color={palette.muted} /><Text style={styles.sourceFootnoteText}>Live PubMed and FDA lookups are skipped for faster scans; listed records may be unavailable or omitted.</Text></View>
            </>
          ) : (
            <>
              <Surface style={styles.productCard}>
                <View style={styles.productTag}><Ionicons name="sparkles-outline" size={13} color={palette.ink} /><Text style={styles.productTagText}>LABEL READ</Text></View>
                <Text style={styles.productName}>{result.productName}</Text>
                <Text style={styles.productMeta}>{result.ingredients.length} ingredients · label confidence {result.overallConfidence}</Text>
                {result.unreadableNotes.length ? <View style={styles.unreadableNote}><Ionicons name="eye-outline" size={16} color={palette.amber} /><Text style={styles.unreadableText}>Some text may be unclear: {result.unreadableNotes.join("; ")}</Text></View> : null}
                {result.allergenStatements.length ? <View style={styles.allergenBox}><Text style={styles.allergenLabel}>PACKAGE ALLERGEN STATEMENT</Text><Text style={styles.allergenText}>{result.allergenStatements.join(" · ")}</Text></View> : null}
              </Surface>

              <View style={styles.personalCard}>
                <View style={styles.personalHeader}><View style={styles.personalIcon}><Ionicons name={assessment?.possibleMatches.length ? "alert-circle" : "person-circle-outline"} size={21} color={assessment?.possibleMatches.length ? palette.coral : palette.ink} /></View><Text style={styles.personalTitle}>Your profile check</Text></View>
                <Text style={[styles.personalCopy, assessment?.possibleMatches.length ? styles.personalWarning : null]}>{assessment?.summary}</Text>
                {assessment?.frequencyNote ? <Text style={styles.frequencyCopy}>{assessment.frequencyNote}</Text> : null}
                {assessment?.needsProfile ? <Pressable onPress={() => router.push("/(tabs)/profile")} style={styles.profilePrompt}><Text style={styles.profilePromptText}>Add optional context</Text><Ionicons name="arrow-forward" size={14} color={palette.ink} /></Pressable> : null}
              </View>

              <View style={styles.sectionWrap}>
                <SectionHeading title="Ingredients, in plain language" note="AI-generated explanations. Check the package for the exact wording." />
                {result.ingredients.map((ingredient, index) => (
                  <View key={`${ingredient.name}-${index}`} style={styles.ingredientCard}>
                    <View style={styles.ingredientTop}><View style={styles.ingredientIndex}><Text style={styles.ingredientIndexText}>{String(index + 1).padStart(2, "0")}</Text></View><Text style={styles.ingredientName}>{ingredient.name}</Text></View>
                    <Text style={styles.ingredientPurpose}>{ingredient.purpose}</Text>
                    <Text style={styles.ingredientContext}>{ingredient.context}</Text>
                    <View style={styles.evidencePill}><View style={[styles.evidenceDot, ingredient.evidenceSignal === "mixed" ? styles.evidenceDotAmber : ingredient.evidenceSignal === "emerging" ? styles.evidenceDotSage : null]} /><Text style={styles.evidenceLabel}>{evidenceLabel[ingredient.evidenceSignal]} · {ingredient.confidence} confidence</Text></View>
                  </View>
                ))}
              </View>

              <View style={styles.sectionWrap}>
                <SectionHeading title="Recent evidence & notices" note="A dated record is context—not proof of a product-level health effect." />
                {result.sources.length ? result.sources.map((source) => <SourceCard key={source.id} source={source} />) : (
                  <View style={styles.emptyEvidence}><Ionicons name="search-outline" size={20} color={palette.muted} /><Text style={styles.emptyEvidenceTitle}>No recent records were returned</Text><Text style={styles.emptyEvidenceCopy}>This can reflect search limits or a lack of matching recent records. It does not prove that the product is safe.</Text></View>
                )}
                {result.sourceStatus.pubmed === "unavailable" || result.sourceStatus.fda === "unavailable" ? <Text style={styles.sourceUnavailable}>One or more evidence sources could not be reached. Try again later; the label read is shown separately.</Text> : null}
              </View>

              <View style={styles.cautionCard}><Ionicons name="information-circle-outline" size={19} color={palette.ink} /><Text style={styles.cautionText}>This photo shows what is listed, not how much is in a serving. Purity can’t calculate an individual dose or predict how much harm a product may cause. Use package warnings and qualified medical advice for health decisions.</Text></View>
              <View style={styles.bottomActions}><PrimaryButton title="Scan another product" icon="camera-outline" onPress={startFresh} /><Pressable onPress={() => router.push("/(tabs)/history")} style={styles.historyLink}><Text style={styles.historyLinkText}>View scan history</Text><Ionicons name="arrow-forward" size={15} color={palette.ink} /></Pressable></View>
            </>
          )}
        </ScrollView>
      </SafeAreaView>
    </AppFrame>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { paddingBottom: 28 },
  topbar: { paddingHorizontal: 22, paddingTop: 10, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  securePill: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 9, paddingVertical: 7, backgroundColor: palette.sage, borderRadius: 20 },
  secureText: { color: palette.ink, fontSize: 9, fontWeight: "800", letterSpacing: 0.8 },
  captureCard: { marginHorizontal: 18, padding: 20, borderRadius: 24, borderWidth: 1, borderColor: palette.line, backgroundColor: palette.white, alignItems: "center" },
  captureGraphic: { width: 82, height: 82, borderRadius: 26, backgroundColor: "#EAF0E7", alignItems: "center", justifyContent: "center", marginBottom: 15 },
  captureCornerA: { position: "absolute", left: 13, top: 13, width: 11, height: 11, borderLeftWidth: 2, borderTopWidth: 2, borderColor: "#7E9D83" },
  captureCornerB: { position: "absolute", right: 13, bottom: 13, width: 11, height: 11, borderRightWidth: 2, borderBottomWidth: 2, borderColor: "#7E9D83" },
  captureSpark: { position: "absolute", right: 11, top: 12, width: 25, height: 25, borderRadius: 9, backgroundColor: palette.green, alignItems: "center", justifyContent: "center" },
  captureTitle: { color: palette.ink, fontSize: 18, lineHeight: 24, fontWeight: "800", textAlign: "center" },
  captureCopy: { maxWidth: 320, color: palette.muted, fontSize: 13, lineHeight: 19, textAlign: "center", marginTop: 7 },
  captureActions: { flexDirection: "row", gap: 9, width: "100%", marginTop: 20 },
  captureAction: { minHeight: 48, borderRadius: 14, backgroundColor: palette.ink, paddingHorizontal: 12, flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
  captureActionText: { color: palette.white, fontSize: 12, fontWeight: "800" },
  captureActionSecondary: { minHeight: 48, borderRadius: 14, backgroundColor: palette.pale, paddingHorizontal: 11, flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
  captureActionSecondaryText: { color: palette.ink, fontSize: 12, fontWeight: "800" },
  photoBox: { marginHorizontal: 18, height: 280, borderRadius: 24, backgroundColor: palette.ink, overflow: "hidden" },
  photo: { width: "100%", height: "100%" },
  changePhoto: { position: "absolute", top: 12, right: 12, flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: "rgba(20,35,31,0.76)", borderRadius: 20, paddingHorizontal: 10, paddingVertical: 7 },
  changePhotoText: { color: palette.white, fontSize: 11, fontWeight: "700" },
  photoActions: { marginHorizontal: 20, marginTop: 14, gap: 12 },
  readyText: { fontSize: 12, color: palette.ink, fontWeight: "700" },
  loadingCard: { marginHorizontal: 18, marginTop: 15, flexDirection: "row", gap: 14, alignItems: "center" },
  loadingTitle: { color: palette.ink, fontWeight: "800", fontSize: 14 },
  loadingCopy: { color: palette.muted, fontSize: 12, lineHeight: 17, marginTop: 3 },
  fallbackCard: { marginHorizontal: 18, marginTop: 14, padding: 16, gap: 10 },
  fallbackTitle: { color: palette.ink, fontWeight: "800", fontSize: 16 },
  fallbackCopy: { color: palette.muted, fontSize: 12, lineHeight: 17 },
  input: { minHeight: 46, borderWidth: 1, borderColor: palette.line, backgroundColor: palette.white, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, color: palette.ink, fontSize: 13 },
  multilineInput: { minHeight: 104 },
  googleButton: { minHeight: 46, borderRadius: 13, backgroundColor: palette.ink, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center" },
  googleButtonText: { color: palette.white, fontSize: 12, fontWeight: "800" },
  googlePrivacy: { color: palette.muted, fontSize: 10, lineHeight: 15 },
  errorBox: { marginHorizontal: 20, marginTop: 12, padding: 13, borderRadius: 14, backgroundColor: palette.coralPale, flexDirection: "row", alignItems: "flex-start", gap: 8 },
  errorText: { flex: 1, color: "#853F36", fontSize: 12, lineHeight: 17 },
  privacyCard: { marginHorizontal: 20, marginTop: 17, padding: 13, borderRadius: 15, backgroundColor: palette.sage, flexDirection: "row", alignItems: "flex-start", gap: 9 },
  privacyText: { flex: 1, color: "#43574D", fontSize: 11, lineHeight: 16 },
  sourceFootnote: { marginHorizontal: 22, marginTop: 16, flexDirection: "row", alignItems: "center", gap: 7 },
  sourceFootnoteText: { flex: 1, color: palette.muted, fontSize: 11 },
  productCard: { marginHorizontal: 18, padding: 19 },
  productTag: { alignSelf: "flex-start", flexDirection: "row", gap: 6, alignItems: "center", backgroundColor: palette.sage, borderRadius: 20, paddingHorizontal: 9, paddingVertical: 6 },
  productTagText: { fontSize: 9, letterSpacing: 0.8, color: palette.ink, fontWeight: "800" },
  productName: { color: palette.ink, fontSize: 23, lineHeight: 28, fontWeight: "800", letterSpacing: -0.4, marginTop: 12 },
  productMeta: { color: palette.muted, fontSize: 12, marginTop: 5, textTransform: "capitalize" },
  unreadableNote: { flexDirection: "row", alignItems: "flex-start", gap: 7, backgroundColor: palette.amberPale, borderRadius: 12, padding: 10, marginTop: 12 },
  unreadableText: { flex: 1, fontSize: 11, lineHeight: 16, color: "#755311" },
  allergenBox: { backgroundColor: palette.coralPale, borderLeftWidth: 3, borderLeftColor: palette.coral, padding: 11, borderRadius: 11, marginTop: 12 },
  allergenLabel: { fontSize: 9, letterSpacing: 0.9, color: "#935247", fontWeight: "800" },
  allergenText: { fontSize: 12, lineHeight: 18, color: "#713E35", marginTop: 4, fontWeight: "700" },
  personalCard: { marginHorizontal: 18, marginTop: 13, padding: 16, backgroundColor: "#E8EFE5", borderRadius: 20 },
  personalHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  personalIcon: { width: 30, height: 30, borderRadius: 10, backgroundColor: "#F8FAF6", alignItems: "center", justifyContent: "center" },
  personalTitle: { fontSize: 14, fontWeight: "800", color: palette.ink },
  personalCopy: { color: "#43574D", fontSize: 12, lineHeight: 18, marginTop: 8 },
  personalWarning: { color: "#813F36", fontWeight: "700" },
  frequencyCopy: { color: palette.muted, fontSize: 11, lineHeight: 16, marginTop: 8 },
  profilePrompt: { marginTop: 9, flexDirection: "row", alignItems: "center", gap: 5 },
  profilePromptText: { color: palette.ink, fontSize: 12, fontWeight: "800" },
  sectionWrap: { paddingHorizontal: 20, marginTop: 22 },
  ingredientCard: { borderRadius: 17, borderWidth: 1, borderColor: palette.line, backgroundColor: palette.white, padding: 14, marginBottom: 9 },
  ingredientTop: { flexDirection: "row", alignItems: "center", gap: 9 },
  ingredientIndex: { width: 27, height: 27, borderRadius: 9, backgroundColor: palette.sage, alignItems: "center", justifyContent: "center" },
  ingredientIndexText: { color: palette.ink, fontSize: 10, fontWeight: "800" },
  ingredientName: { flex: 1, fontSize: 14, fontWeight: "800", color: palette.ink },
  ingredientPurpose: { color: palette.text, fontSize: 12, lineHeight: 17, marginTop: 10, fontWeight: "600" },
  ingredientContext: { color: palette.muted, fontSize: 11, lineHeight: 16, marginTop: 5 },
  evidencePill: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 11, alignSelf: "flex-start", backgroundColor: palette.pale, paddingHorizontal: 9, paddingVertical: 6, borderRadius: 20 },
  evidenceDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "#8A9A8E" },
  evidenceDotAmber: { backgroundColor: "#C59038" },
  evidenceDotSage: { backgroundColor: "#6A9478" },
  evidenceLabel: { color: palette.muted, fontSize: 9, fontWeight: "800", textTransform: "capitalize" },
  sourceCard: { flexDirection: "row", gap: 11, padding: 13, backgroundColor: palette.white, borderRadius: 16, borderWidth: 1, borderColor: palette.line, marginBottom: 9 },
  sourceIcon: { width: 34, height: 34, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: palette.sage },
  recallIcon: { backgroundColor: palette.coralPale },
  sourceTop: { flexDirection: "row", justifyContent: "space-between", gap: 8, alignItems: "center" },
  sourcePublisher: { color: palette.ink, fontSize: 9, fontWeight: "800", letterSpacing: 0.4, flexShrink: 1 },
  sourceDate: { color: palette.muted, fontSize: 9 },
  sourceTitle: { color: palette.text, fontSize: 12, lineHeight: 16, fontWeight: "800", marginTop: 7 },
  sourceSummary: { color: palette.muted, fontSize: 10, lineHeight: 15, marginTop: 4 },
  sourceLink: { flexDirection: "row", gap: 5, alignItems: "center", marginTop: 8 },
  sourceLinkText: { color: palette.ink, fontSize: 10, fontWeight: "800" },
  emptyEvidence: { alignItems: "center", padding: 18, backgroundColor: palette.white, borderRadius: 17, borderWidth: 1, borderColor: palette.line },
  emptyEvidenceTitle: { fontSize: 13, color: palette.ink, fontWeight: "800", marginTop: 9 },
  emptyEvidenceCopy: { fontSize: 11, color: palette.muted, lineHeight: 16, textAlign: "center", marginTop: 5 },
  sourceUnavailable: { color: palette.amber, fontSize: 11, lineHeight: 16, marginTop: 7 },
  cautionCard: { marginHorizontal: 18, marginTop: 18, padding: 14, flexDirection: "row", gap: 9, backgroundColor: "#F0F1E9", borderRadius: 16 },
  cautionText: { flex: 1, fontSize: 11, lineHeight: 16, color: "#53625A" },
  bottomActions: { marginHorizontal: 20, marginTop: 16, gap: 13 },
  historyLink: { minHeight: 40, flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 7 },
  historyLinkText: { color: palette.ink, fontSize: 12, fontWeight: "800" },
});
