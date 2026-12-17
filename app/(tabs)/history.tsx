import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { AppFrame, Brand, PageHeader, palette, PrimaryButton, SectionHeading, Surface, useResponsiveLayout } from "@/components/labelens-ui";
import { useLabelens } from "@/lib/labelens-state";

export default function HistoryScreen() {
  const router = useRouter();
  const { history, clearHistory } = useLabelens();
  const { isWide, showDesktopNav } = useResponsiveLayout();
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const localPill = (
    <View style={styles.localPill}><Ionicons name="phone-portrait-outline" size={12} color={palette.ink} /><Text style={styles.localText}>ON THIS DEVICE</Text></View>
  );

  return (
    <AppFrame>
      <SafeAreaView edges={["top"]} style={styles.safe}>
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          {!showDesktopNav ? <View style={styles.topbar}><Brand compact />{localPill}</View> : null}
          <PageHeader eyebrow="YOUR LABEL JOURNAL" title="Scan history" right={showDesktopNav ? localPill : undefined} />
          <View style={styles.intro}><Text style={styles.introText}>Your saved checks are stored on this device. Label photos aren’t kept in your history.</Text></View>
          {history.length ? (
            <View style={styles.list}>
              <SectionHeading title={`${history.length} recent ${history.length === 1 ? "scan" : "scans"}`} note="Tap a product to see its ingredient list." action={<Pressable onPress={clearHistory}><Text style={styles.clearButton}>Clear</Text></Pressable>} />
              <View style={isWide ? styles.recordsGridWide : undefined}>
                {history.map((entry) => {
                  const open = expandedId === entry.id;
                  return (
                    <View key={entry.id} style={[styles.record, isWide && styles.recordWide]}>
                      <Pressable onPress={() => setExpandedId(open ? null : entry.id)} style={styles.recordHead}>
                        <View style={styles.recordIcon}><Ionicons name="document-text-outline" size={20} color={palette.ink} /></View>
                        <View style={{ flex: 1 }}><Text style={styles.recordName} numberOfLines={1}>{entry.result.productName}</Text><Text style={styles.recordMeta}>{new Date(entry.result.scannedAt).toLocaleString()} · {entry.result.ingredients.length} ingredients</Text></View>
                        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={17} color={palette.muted} />
                      </Pressable>
                      {open ? (
                        <View style={styles.expanded}>
                          <Text style={styles.ingredientsLabel}>INGREDIENTS READ</Text>
                          <Text style={styles.ingredientsText}>{entry.result.ingredients.map((item) => item.name).join(" · ")}</Text>
                          {entry.result.allergenStatements.length ? <Text style={styles.allergenText}>Package note: {entry.result.allergenStatements.join(" · ")}</Text> : null}
                          <Pressable onPress={() => router.push({ pathname: "/(tabs)/scan", params: { historyId: entry.id } })} style={styles.detailsLink}><Text style={styles.detailsText}>Open full evidence</Text><Ionicons name="arrow-forward" size={14} color={palette.ink} /></Pressable>
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            </View>
          ) : (
            <Surface style={styles.empty}>
              <View style={styles.emptyIcon}><Ionicons name="time-outline" size={23} color={palette.ink} /></View>
              <Text style={styles.emptyTitle}>Your history is empty</Text>
              <Text style={styles.emptyCopy}>The next time you scan a package, its ingredient findings and source links will appear here.</Text>
              <View style={{ marginTop: 17 }}><PrimaryButton title="Scan a product" icon="camera-outline" onPress={() => router.push("/(tabs)/scan")} /></View>
            </Surface>
          )}
          <View style={styles.note}><Ionicons name="lock-closed-outline" size={16} color={palette.ink} /><Text style={styles.noteText}>Health profile and scan history stay on your device. Clear history here at any time.</Text></View>
        </ScrollView>
      </SafeAreaView>
    </AppFrame>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 }, content: { paddingBottom: 30 },
  topbar: { paddingHorizontal: 22, paddingTop: 10, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  localPill: { flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: palette.sage, paddingHorizontal: 9, paddingVertical: 7, borderRadius: 18 },
  localText: { fontSize: 9, fontWeight: "800", color: palette.ink, letterSpacing: 0.7 },
  intro: { marginHorizontal: 22, marginBottom: 19, padding: 12, backgroundColor: palette.sage, borderRadius: 14 },
  introText: { color: "#45594E", fontSize: 11, lineHeight: 16 },
  list: { marginHorizontal: 20 },
  recordsGridWide: { flexDirection: "row", flexWrap: "wrap", gap: 12, alignItems: "flex-start" },
  clearButton: { color: palette.coral, fontSize: 12, fontWeight: "800" },
  record: { borderWidth: 1, borderColor: palette.line, backgroundColor: palette.white, borderRadius: 17, marginBottom: 9, overflow: "hidden" },
  recordWide: { width: "48.8%", marginBottom: 0 },
  recordHead: { padding: 13, flexDirection: "row", alignItems: "center", gap: 11 },
  recordIcon: { width: 39, height: 39, borderRadius: 13, backgroundColor: palette.sage, alignItems: "center", justifyContent: "center" },
  recordName: { color: palette.ink, fontSize: 13, fontWeight: "800" },
  recordMeta: { color: palette.muted, fontSize: 10, marginTop: 4 },
  expanded: { paddingHorizontal: 14, paddingBottom: 14, paddingTop: 2 },
  ingredientsLabel: { fontSize: 9, letterSpacing: 0.9, fontWeight: "800", color: palette.muted },
  ingredientsText: { color: palette.text, fontSize: 12, lineHeight: 18, marginTop: 6 },
  allergenText: { color: "#813F36", fontSize: 11, lineHeight: 16, marginTop: 8 },
  detailsLink: { marginTop: 11, flexDirection: "row", alignItems: "center", gap: 6 },
  detailsText: { color: palette.ink, fontSize: 11, fontWeight: "800" },
  empty: { marginHorizontal: 20, marginTop: 8 },
  emptyIcon: { width: 46, height: 46, borderRadius: 15, backgroundColor: palette.sage, alignItems: "center", justifyContent: "center", marginBottom: 13 },
  emptyTitle: { color: palette.ink, fontSize: 17, fontWeight: "800" },
  emptyCopy: { color: palette.muted, fontSize: 12, lineHeight: 18, marginTop: 6 },
  note: { marginHorizontal: 22, marginTop: 18, flexDirection: "row", gap: 8, alignItems: "flex-start" },
  noteText: { flex: 1, color: palette.muted, fontSize: 10, lineHeight: 15 },
});
