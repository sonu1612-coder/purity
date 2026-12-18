import { useCallback, useState } from "react";
import { ActivityIndicator, Image, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { AppFrame, Brand, PageHeader, palette, PrimaryButton, SectionHeading, Surface, useResponsiveLayout } from "@/components/labelens-ui";
import { WebCameraCapture, type CapturedWebPhoto } from "@/components/web-camera-capture";
import { useLabelens } from "@/lib/labelens-state";
import { assessProfile, type EvidenceSignal, type ScanResult, type SourceRecord } from "@/shared/label-analysis";
import { getApiBaseUrl } from "@/constants/oauth";

type SelectedPhoto = { uri: string; base64: string; mimeType: "image/jpeg" | "image/png" | "image/webp" };

const evidenceLabel: Record<EvidenceSignal, string> = {
  mixed: "Evidence is mixed",
  emerging: "Emerging evidence",
  limited: "Limited evidence",
  "no-specific-signal": "No specific signal found",
};

function normalizeMime(mime?: string | null, uri?: string): SelectedPhoto["mimeType"] {
  if (mime === "image/png" || uri?.toLowerCase().endsWith(".png")) return "image/png";
  if (mime === "image/webp" || uri?.toLowerCase().endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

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
  const { isDesktop, isCompact, showDesktopNav } = useResponsiveLayout();
  const historyId = Array.isArray(params.historyId) ? params.historyId[0] : params.historyId;
  const [photo, setPhoto] = useState<SelectedPhoto | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [isScanning, setIsScanning] = useState(false);
  const selectedHistory = historyId ? history.find((entry) => entry.id === historyId) : undefined;
  const result = selectedHistory?.result ?? scanResult;

  async function selectPhoto(source: "camera" | "library") {
    setErrorMessage("");
    if (source === "camera" && Platform.OS === "web") {
      setScanResult(null);
      setPhoto(null);
      router.setParams({ historyId: undefined });
      setCameraActive(true);
      return;
    }
    if (source === "camera" && Platform.OS !== "web") {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) { setErrorMessage("Camera access is needed to photograph a label. You can also choose a saved photo."); return; }
    }
    if (source === "library" && Platform.OS !== "web") {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) { setErrorMessage("Photo-library access is needed to choose a label image."); return; }
    }
    try {
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.68, base64: true, exif: false };
      const picked = source === "camera" ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      if (picked.canceled || !picked.assets?.[0]) return;
      const asset = picked.assets[0];
      if (!asset.base64) { setErrorMessage("That photo could not be prepared. Please choose another image."); return; }
      if (asset.base64.length > 5_500_000) { setErrorMessage("This image is too large to scan. Try a closer crop or a lower-resolution photo."); return; }
      setCameraActive(false);
      setPhoto({ uri: asset.uri, base64: asset.base64, mimeType: normalizeMime(asset.mimeType, asset.uri) });
      setScanResult(null);
      router.setParams({ historyId: undefined });
      setErrorMessage("");
    } catch {
      setErrorMessage("The photo could not be opened. Try choosing an image from your library.");
    }
  }

  const handleWebCapture = useCallback((captured: CapturedWebPhoto) => {
    setPhoto(captured);
    setCameraActive(false);
    setScanResult(null);
    setErrorMessage("");
    router.setParams({ historyId: undefined });
  }, [router]);

  const handleWebCameraCancel = useCallback(() => {
    setCameraActive(false);
  }, []);

  const handleWebCameraError = useCallback((message: string) => {
    setErrorMessage(message);
  }, []);

  function startFresh() {
    setCameraActive(false);
    setPhoto(null); setScanResult(null); setErrorMessage("");
    router.setParams({ historyId: undefined });
  }

  async function runScan() {
    if (!photo || isScanning) return;
    setErrorMessage("");
    setIsScanning(true);
    try {
      const response = await fetch(`${getApiBaseUrl()}/api/scan`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        credentials: "include",
        body: JSON.stringify({ imageBase64: photo.base64, mimeType: photo.mimeType }),
      });
      const contentType = response.headers.get("content-type") ?? "";
      if (!contentType.includes("application/json")) {
        throw new Error("The scan service returned an unexpected response. Please try again later.");
      }
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error?.message || "The scan could not be completed. Please try again.");
      }
      const result = data as ScanResult;
      setScanResult(result);
      addScan(result);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Something interrupted the scan. Please try again.");
    } finally {
      setIsScanning(false);
    }
  }

  const assessment = result ? assessProfile(result, profile) : null;

  const securePill = (
    <View style={styles.securePill}>
      <Ionicons name="lock-closed-outline" size={12} color={palette.ink} />
      <Text style={styles.secureText}>PRIVATE CHECK</Text>
    </View>
  );

  const captureOrPhotoColumn = (
    <View style={isDesktop ? styles.desktopColMain : undefined}>
      {cameraActive && Platform.OS === "web" ? (
        <View style={[styles.webCameraWrap, isDesktop && styles.noHorizontalMargin]}>
          <WebCameraCapture
            onCapture={handleWebCapture}
            onCancel={handleWebCameraCancel}
            onError={handleWebCameraError}
          />
        </View>
      ) : photo ? (
        <View style={[styles.photoBox, isDesktop && styles.noHorizontalMargin]}>
          <Image source={{ uri: photo.uri }} style={styles.photo} resizeMode="cover" />
          <Pressable onPress={startFresh} style={styles.changePhoto}><Ionicons name="close" size={16} color={palette.white} /><Text style={styles.changePhotoText}>Change photo</Text></Pressable>
        </View>
      ) : (
        <View style={[styles.captureCard, isDesktop && styles.noHorizontalMargin]}>
          <View style={styles.captureGraphic}>
            <View style={styles.captureCornerA} /><View style={styles.captureCornerB} />
            <Ionicons name="document-text-outline" size={31} color={palette.ink} />
            <View style={styles.captureSpark}><Ionicons name="scan-outline" size={14} color={palette.ink} /></View>
          </View>
          <Text style={styles.captureTitle}>Start with the ingredients panel</Text>
          <Text style={styles.captureCopy}>Lay the package flat. Keep small print in focus and include any “Contains” or “May contain” statement.</Text>
          <View style={[styles.captureActions, isCompact && styles.captureActionsCompact, isDesktop && styles.captureActionsDesktop]}>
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
        <View style={[styles.photoActions, isDesktop && styles.noHorizontalMargin]}>
          <Text style={styles.readyText}><Ionicons name="checkmark-circle" size={15} color="#47785B" />  Label photo ready to read</Text>
          <PrimaryButton title={isScanning ? "Reading your label…" : "Analyze ingredients"} icon="scan-outline" onPress={() => void runScan()} disabled={isScanning} />
        </View>
      ) : null}

      {isScanning ? (
        <Surface style={[styles.loadingCard, isDesktop && styles.noHorizontalMargin]}>
          <ActivityIndicator color={palette.ink} />
          <View style={{ flex: 1 }}><Text style={styles.loadingTitle}>Taking a closer look</Text><Text style={styles.loadingCopy}>Reading the text, then checking current research and recall records.</Text></View>
        </Surface>
      ) : null}
      {errorMessage ? <View style={[styles.errorBox, isDesktop && styles.noHorizontalMargin]}><Ionicons name="alert-circle-outline" size={19} color={palette.coral} /><Text style={styles.errorText}>{errorMessage}</Text></View> : null}
    </View>
  );

  const preScanInfoColumn = (
    <View style={isDesktop ? styles.desktopColSide : undefined}>
      <View style={[styles.privacyCard, isDesktop && styles.privacyCardDesktop]}>
        <Ionicons name="lock-closed-outline" size={17} color={palette.ink} />
        <Text style={styles.privacyText}>Your label photo is sent securely for AI processing and is not saved by Purity. Your health profile stays on this device and is not sent with the scan.</Text>
      </View>
      <View style={[styles.sourceFootnote, isDesktop && styles.sourceFootnoteDesktop]}><Ionicons name="globe-outline" size={15} color={palette.muted} /><Text style={styles.sourceFootnoteText}>Evidence sources: PubMed research and U.S. FDA food-recall records.</Text></View>
    </View>
  );

  const resultSummaryColumn = result ? (
    <View style={isDesktop ? styles.desktopColSide : undefined}>
      <Surface style={[styles.productCard, isDesktop && styles.noHorizontalMargin]}>
        <View style={styles.productTag}><Ionicons name="sparkles-outline" size={13} color={palette.ink} /><Text style={styles.productTagText}>LABEL READ</Text></View>
        <Text style={styles.productName}>{result.productName}</Text>
        <Text style={styles.productMeta}>{result.ingredients.length} ingredients · label confidence {result.overallConfidence}</Text>
        {result.unreadableNotes.length ? <View style={styles.unreadableNote}><Ionicons name="eye-outline" size={16} color={palette.amber} /><Text style={styles.unreadableText}>Some text may be unclear: {result.unreadableNotes.join("; ")}</Text></View> : null}
        {result.allergenStatements.length ? <View style={styles.allergenBox}><Text style={styles.allergenLabel}>PACKAGE ALLERGEN STATEMENT</Text><Text style={styles.allergenText}>{result.allergenStatements.join(" · ")}</Text></View> : null}
      </Surface>

      <View style={[styles.personalCard, isDesktop && styles.noHorizontalMargin]}>
        <View style={styles.personalHeader}><View style={styles.personalIcon}><Ionicons name={assessment?.possibleMatches.length ? "alert-circle" : "person-circle-outline"} size={21} color={assessment?.possibleMatches.length ? palette.coral : palette.ink} /></View><Text style={styles.personalTitle}>Your profile check</Text></View>
        <Text style={[styles.personalCopy, assessment?.possibleMatches.length ? styles.personalWarning : null]}>{assessment?.summary}</Text>
        {assessment?.frequencyNote ? <Text style={styles.frequencyCopy}>{assessment.frequencyNote}</Text> : null}
        {assessment?.needsProfile ? <Pressable onPress={() => router.push("/(tabs)/profile")} style={styles.profilePrompt}><Text style={styles.profilePromptText}>Add optional context</Text><Ionicons name="arrow-forward" size={14} color={palette.ink} /></Pressable> : null}
      </View>

      {isDesktop ? (
        <>
          <View style={[styles.cautionCard, styles.noHorizontalMargin]}><Ionicons name="information-circle-outline" size={19} color={palette.ink} /><Text style={styles.cautionText}>This photo shows what is listed, not how much is in a serving. Purity can’t calculate an individual dose or predict how much harm a product may cause. Use package warnings and qualified medical advice for health decisions.</Text></View>
          <View style={[styles.bottomActions, styles.noHorizontalMargin]}><PrimaryButton title="Scan another product" icon="camera-outline" onPress={startFresh} /><Pressable onPress={() => router.push("/(tabs)/history")} style={styles.historyLink}><Text style={styles.historyLinkText}>View scan history</Text><Ionicons name="arrow-forward" size={15} color={palette.ink} /></Pressable></View>
        </>
      ) : null}
    </View>
  ) : null;

  const resultDetailsColumn = result ? (
    <View style={isDesktop ? styles.desktopColMain : undefined}>
      <View style={[styles.sectionWrap, isDesktop && styles.sectionWrapDesktop]}>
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

      <View style={[styles.sectionWrap, isDesktop && styles.sectionWrapDesktop]}>
        <SectionHeading title="Recent evidence & notices" note="A dated record is context—not proof of a product-level health effect." />
        {result.sources.length ? result.sources.map((source) => <SourceCard key={source.id} source={source} />) : (
          <View style={styles.emptyEvidence}><Ionicons name="search-outline" size={20} color={palette.muted} /><Text style={styles.emptyEvidenceTitle}>No recent records were returned</Text><Text style={styles.emptyEvidenceCopy}>This can reflect search limits or a lack of matching recent records. It does not prove that the product is safe.</Text></View>
        )}
        {result.sourceStatus.pubmed === "unavailable" || result.sourceStatus.fda === "unavailable" ? <Text style={styles.sourceUnavailable}>One or more evidence sources could not be reached. Try again later; the label read is shown separately.</Text> : null}
      </View>

      {!isDesktop ? (
        <>
          <View style={styles.cautionCard}><Ionicons name="information-circle-outline" size={19} color={palette.ink} /><Text style={styles.cautionText}>This photo shows what is listed, not how much is in a serving. Purity can’t calculate an individual dose or predict how much harm a product may cause. Use package warnings and qualified medical advice for health decisions.</Text></View>
          <View style={styles.bottomActions}><PrimaryButton title="Scan another product" icon="camera-outline" onPress={startFresh} /><Pressable onPress={() => router.push("/(tabs)/history")} style={styles.historyLink}><Text style={styles.historyLinkText}>View scan history</Text><Ionicons name="arrow-forward" size={15} color={palette.ink} /></Pressable></View>
        </>
      ) : null}
    </View>
  ) : null;

  return (
    <AppFrame>
      <SafeAreaView edges={["top"]} style={styles.safe}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {!showDesktopNav ? (
            <View style={styles.topbar}><Brand compact />{securePill}</View>
          ) : null}
          <PageHeader
            eyebrow="LABEL SCANNER"
            title={result ? "Your label, decoded." : "Let’s read the label."}
            right={showDesktopNav ? securePill : undefined}
          />

          {!result ? (
            isDesktop ? (
              <View style={styles.desktopGrid}>
                {captureOrPhotoColumn}
                {preScanInfoColumn}
              </View>
            ) : (
              <>
                {captureOrPhotoColumn}
                {preScanInfoColumn}
              </>
            )
          ) : isDesktop ? (
            <View style={styles.desktopGrid}>
              {resultSummaryColumn}
              {resultDetailsColumn}
            </View>
          ) : (
            <>
              {resultSummaryColumn}
              {resultDetailsColumn}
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
  desktopGrid: { flexDirection: "row", gap: 22, paddingHorizontal: 22, alignItems: "flex-start" },
  desktopColMain: { flex: 1.35 },
  desktopColSide: { flex: 0.95 },
  noHorizontalMargin: { marginHorizontal: 0 },
  privacyCardDesktop: { marginHorizontal: 0, marginTop: 0 },
  sourceFootnoteDesktop: { marginHorizontal: 0, marginTop: 14, padding: 13, borderRadius: 15, backgroundColor: palette.white, borderWidth: 1, borderColor: palette.line },
  sectionWrapDesktop: { paddingHorizontal: 0, marginTop: 0, marginBottom: 22 },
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
  captureActionsCompact: { flexDirection: "column" },
  captureActionsDesktop: { maxWidth: 420 },
  webCameraWrap: { marginHorizontal: 18 },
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
