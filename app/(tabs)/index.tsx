import { useRouter } from "expo-router";
import { ScrollView, StyleSheet, Text, View, Pressable } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { AppFrame, Brand, InlineArrow, palette, SectionHeading, Surface, useResponsiveLayout } from "@/components/labelens-ui";
import { useLabelens } from "@/lib/labelens-state";

export default function TodayScreen() {
  const router = useRouter();
  const { history, profile } = useLabelens();
  const { isDesktop, isWide, isCompact, showDesktopNav } = useResponsiveLayout();
  const profileReady = profile.allergies.length > 0 || profile.sensitivities.length > 0;

  const heroCard = (
    <View style={[styles.hero, isDesktop && styles.heroDesktop]}>
      <View style={styles.heroOrb} />
      <View style={styles.heroTop}>
        <View style={styles.heroLabel}><Ionicons name="scan-outline" size={13} color={palette.green} /><Text style={styles.heroLabelText}>PHOTO → UNDERSTANDING</Text></View>
        <Ionicons name="leaf-outline" size={20} color="#9BB7A4" />
      </View>
      <Text style={[styles.heroTitle, isCompact && styles.heroTitleCompact, isDesktop && styles.heroTitleDesktop]}>Know what’s{"\n"}on the label.</Text>
      <Text style={[styles.heroCopy, isDesktop && styles.heroCopyDesktop]}>A clearer read on ingredients, recent evidence and the details that matter to you.</Text>
      <Pressable style={({ pressed }) => [styles.heroButton, isDesktop && styles.heroButtonDesktop, pressed && { opacity: 0.86 }]} onPress={() => router.push("/(tabs)/scan")}>
        <Text style={styles.heroButtonText}>Scan a product</Text>
        <Ionicons name="arrow-forward" size={17} color={palette.ink} />
      </Pressable>
      <View style={styles.heroFoot}><Ionicons name="shield-checkmark-outline" size={14} color="#B7C9BE" /><Text style={styles.heroFootText}>Evidence-led, never a medical verdict</Text></View>
    </View>
  );

  const quickFactsCard = (
    <View style={[styles.quickFacts, isDesktop && styles.quickFactsDesktop]}>
      <View style={styles.quickFact}><Text style={styles.quickFactNumber}>01</Text><Text style={styles.quickFactText}>Read the{"\n"}ingredients</Text></View>
      <View style={styles.quickRule} />
      <View style={styles.quickFact}><Text style={styles.quickFactNumber}>02</Text><Text style={styles.quickFactText}>Check recent{"\n"}evidence</Text></View>
      <View style={styles.quickRule} />
      <View style={styles.quickFact}><Text style={styles.quickFactNumber}>03</Text><Text style={styles.quickFactText}>See your{"\n"}own matches</Text></View>
    </View>
  );

  const profileSection = (
    <View style={[styles.sectionWrap, isDesktop && styles.sectionWrapDesktop]}>
      <SectionHeading title="A note on your profile" note={profileReady ? "Your allergy and sensitivity checks run on this device." : "Optional context makes label checks more personal."} />
      <Pressable onPress={() => router.push("/(tabs)/profile")} style={({ pressed }) => [styles.profileCard, pressed && { opacity: 0.82 }]}>
        <View style={styles.profileIcon}><Ionicons name={profileReady ? "checkmark-circle-outline" : "options-outline"} size={22} color={palette.ink} /></View>
        <View style={{ flex: 1 }}>
          <Text style={styles.profileCardTitle}>{profileReady ? "Profile checks are on" : "Add allergies or sensitivities"}</Text>
          <Text style={styles.profileCardCopy}>{profileReady ? `${profile.allergies.length + profile.sensitivities.length} saved checks · stored locally` : "Your health notes stay on your phone."}</Text>
        </View>
        <InlineArrow />
      </Pressable>
    </View>
  );

  return (
    <AppFrame>
      <SafeAreaView edges={["top"]} style={styles.safe}>
        <ScrollView contentContainerStyle={[styles.content, showDesktopNav && styles.contentDesktop]} showsVerticalScrollIndicator={false}>
          {!showDesktopNav ? (
            <View style={styles.topbar}>
              <Brand />
              <Pressable onPress={() => router.push("/(tabs)/profile")} style={styles.profileButton} accessibilityLabel="Open your profile">
                <Ionicons name="person-outline" size={19} color={palette.ink} />
                <View style={[styles.profileDot, profileReady && styles.profileDotOn]} />
              </Pressable>
            </View>
          ) : null}

          {isDesktop ? (
            <View style={styles.desktopTopGrid}>
              <View style={styles.desktopHeroCol}>{heroCard}</View>
              <View style={styles.desktopSideCol}>
                {quickFactsCard}
                {profileSection}
              </View>
            </View>
          ) : (
            <>
              {heroCard}
              {quickFactsCard}
              {profileSection}
            </>
          )}

          <View style={styles.sectionWrap}>
            <SectionHeading title="Recent scans" note={history.length ? `${history.length} saved on this device` : "Your label journal starts with the next scan."} action={history.length ? <Pressable onPress={() => router.push("/(tabs)/history")}><Text style={styles.seeAll}>See all</Text></Pressable> : undefined} />
            {history.length ? (
              <View style={isWide ? styles.recentGridWide : undefined}>
                {history.slice(0, isWide ? 4 : 2).map((entry) => (
                  <Pressable key={entry.id} style={[styles.recentRow, isWide && styles.recentRowWide]} onPress={() => router.push("/(tabs)/history")}>
                    <View style={styles.recentIcon}><Ionicons name="document-text-outline" size={20} color={palette.ink} /></View>
                    <View style={{ flex: 1 }}><Text numberOfLines={1} style={styles.recentName}>{entry.result.productName}</Text><Text style={styles.recentMeta}>{entry.result.ingredients.length} ingredients · {new Date(entry.result.scannedAt).toLocaleDateString()}</Text></View>
                    <InlineArrow color={palette.muted} />
                  </Pressable>
                ))}
              </View>
            ) : (
              <Surface style={styles.emptyRecent}>
                <View style={styles.emptyIcon}><Ionicons name="sparkles-outline" size={20} color={palette.ink} /></View>
                <Text style={styles.emptyTitle}>A better read starts here</Text>
                <Text style={styles.emptyCopy}>Scan the ingredients panel on any packaged food to get your first evidence card.</Text>
              </Surface>
            )}
          </View>
          <View style={styles.footerNote}><Text style={styles.footerText}>Purity helps you ask better questions. It can’t measure ingredient amounts or predict personal harm.</Text></View>
        </ScrollView>
      </SafeAreaView>
    </AppFrame>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { paddingBottom: 25 },
  contentDesktop: { paddingTop: 28, paddingBottom: 44 },
  desktopTopGrid: { flexDirection: "row", gap: 22, paddingHorizontal: 18, marginBottom: 28, alignItems: "stretch" },
  desktopHeroCol: { flex: 1.35 },
  desktopSideCol: { flex: 1, justifyContent: "space-between", gap: 18 },
  topbar: { paddingHorizontal: 22, paddingTop: 10, paddingBottom: 17, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  profileButton: { width: 42, height: 42, borderRadius: 15, borderWidth: 1, borderColor: palette.line, backgroundColor: palette.white, alignItems: "center", justifyContent: "center" },
  profileDot: { width: 7, height: 7, borderRadius: 4, position: "absolute", right: 8, top: 8, backgroundColor: "#D9E0D9" },
  profileDotOn: { backgroundColor: "#72A082" },
  hero: { backgroundColor: palette.ink, borderRadius: 27, marginHorizontal: 18, paddingHorizontal: 23, paddingTop: 20, paddingBottom: 20, overflow: "hidden" },
  heroDesktop: { marginHorizontal: 0, flex: 1, paddingHorizontal: 28, paddingTop: 26, paddingBottom: 26, justifyContent: "space-between" },
  heroOrb: { position: "absolute", width: 230, height: 230, borderRadius: 115, backgroundColor: "#214A40", right: -91, top: 26, opacity: 0.8 },
  heroTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 24 },
  heroLabel: { flexDirection: "row", alignItems: "center", gap: 7, borderRadius: 30, backgroundColor: "#2C5549", paddingHorizontal: 10, paddingVertical: 7 },
  heroLabelText: { fontSize: 9, letterSpacing: 1.1, color: "#DDECCB", fontWeight: "800" },
  heroTitle: { color: "#FCFFF5", fontSize: 34, lineHeight: 36, letterSpacing: -1, fontWeight: "800", maxWidth: 290 },
  heroTitleCompact: { fontSize: 29, lineHeight: 32 },
  heroTitleDesktop: { fontSize: 40, lineHeight: 44, maxWidth: 420 },
  heroCopy: { color: "#CBD8CF", fontSize: 14, lineHeight: 20, maxWidth: 300, marginTop: 12 },
  heroCopyDesktop: { fontSize: 15, lineHeight: 22, maxWidth: 440 },
  heroButton: { marginTop: 22, backgroundColor: palette.green, borderRadius: 15, minHeight: 48, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  heroButtonDesktop: { maxWidth: 260 },
  heroButtonText: { color: palette.ink, fontWeight: "800", fontSize: 14 },
  heroFoot: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 17 },
  heroFootText: { color: "#C2D0C7", fontSize: 11 },
  quickFacts: { marginHorizontal: 22, marginTop: 21, marginBottom: 27, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  quickFactsDesktop: { marginHorizontal: 0, marginTop: 0, marginBottom: 0, backgroundColor: palette.white, borderRadius: 22, borderWidth: 1, borderColor: palette.line, padding: 18 },
  quickFact: { flex: 1, alignItems: "flex-start" },
  quickFactNumber: { color: "#81978A", fontSize: 10, fontWeight: "800", marginBottom: 5, letterSpacing: 1 },
  quickFactText: { fontSize: 12, lineHeight: 16, fontWeight: "700", color: palette.text },
  quickRule: { width: 1, height: 33, backgroundColor: palette.line, marginHorizontal: 8 },
  sectionWrap: { paddingHorizontal: 22, marginBottom: 25 },
  sectionWrapDesktop: { paddingHorizontal: 0, marginBottom: 0 },
  recentGridWide: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  recentRowWide: { width: "48.8%", marginTop: 0 },
  profileCard: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: "#E8EFE5", padding: 13, borderRadius: 18 },
  profileIcon: { width: 40, height: 40, borderRadius: 13, backgroundColor: "#F7FAF4", alignItems: "center", justifyContent: "center" },
  profileCardTitle: { color: palette.ink, fontSize: 13, fontWeight: "800" },
  profileCardCopy: { color: palette.muted, fontSize: 11, marginTop: 3 },
  seeAll: { color: palette.ink, fontWeight: "800", fontSize: 12 },
  recentRow: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: palette.white, borderRadius: 16, borderWidth: 1, borderColor: palette.line, padding: 13, marginTop: 8 },
  recentIcon: { width: 40, height: 40, borderRadius: 13, backgroundColor: palette.pale, alignItems: "center", justifyContent: "center" },
  recentName: { fontSize: 13, fontWeight: "800", color: palette.ink },
  recentMeta: { fontSize: 11, color: palette.muted, marginTop: 4 },
  emptyRecent: { padding: 17 },
  emptyIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: palette.sage, alignItems: "center", justifyContent: "center", marginBottom: 10 },
  emptyTitle: { color: palette.ink, fontSize: 14, fontWeight: "800" },
  emptyCopy: { color: palette.muted, fontSize: 12, lineHeight: 17, marginTop: 5 },
  footerNote: { marginHorizontal: 22, padding: 12, borderTopWidth: 1, borderTopColor: palette.line },
  footerText: { color: palette.muted, fontSize: 10, lineHeight: 15, textAlign: "center" },
});
