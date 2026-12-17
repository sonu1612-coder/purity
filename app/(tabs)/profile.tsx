import { useState } from "react";
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { AppFrame, Brand, PageHeader, palette, PrimaryButton, SectionHeading, Surface, useResponsiveLayout } from "@/components/labelens-ui";
import { useLabelens } from "@/lib/labelens-state";
import type { LocalProfile } from "@/shared/label-analysis";

function toTerms(value: string) {
  return [...new Set(value.split(/[,\n]/).map((item) => item.trim()).filter(Boolean).slice(0, 20))];
}

export default function ProfileScreen() {
  const { profile, saveProfile } = useLabelens();
  const { isDesktop, showDesktopNav } = useResponsiveLayout();
  const [allergiesText, setAllergiesText] = useState(profile.allergies.join(", "));
  const [sensitivityText, setSensitivityText] = useState(profile.sensitivities.join(", "));
  const [notesText, setNotesText] = useState(profile.healthNotes);
  const [frequency, setFrequency] = useState<LocalProfile["frequency"]>(profile.frequency);
  const [saved, setSaved] = useState(false);

  function save() {
    saveProfile({ allergies: toTerms(allergiesText), sensitivities: toTerms(sensitivityText), healthNotes: notesText.trim().slice(0, 600), frequency });
    setSaved(true);
    setTimeout(() => setSaved(false), 2400);
  }

  function clearProfile() {
    const clear = () => {
      setAllergiesText(""); setSensitivityText(""); setNotesText(""); setFrequency("occasional");
      saveProfile({ allergies: [], sensitivities: [], healthNotes: "", frequency: "occasional" });
      setSaved(false);
    };
    if (Platform.OS === "web") {
      if (typeof window !== "undefined" && window.confirm("Clear your saved Purity profile from this device?")) clear();
    } else {
      Alert.alert("Clear your local profile?", "This removes the allergy, sensitivity and usage notes saved on this device.", [
        { text: "Cancel", style: "cancel" }, { text: "Clear profile", style: "destructive", onPress: clear },
      ]);
    }
  }

  const isSaved = saved;
  const localBadge = (
    <View style={styles.localBadge}><Ionicons name="phone-portrait-outline" size={12} color={palette.ink} /><Text style={styles.localBadgeText}>LOCAL ONLY</Text></View>
  );

  const formColumn = (
    <View style={isDesktop ? styles.desktopColMain : undefined}>
      <View style={[styles.formSection, isDesktop && styles.formSectionFirstDesktop]}>
        <SectionHeading title="Allergies" note="Separate entries with commas. We’ll flag possible label matches." />
        <TextInput value={allergiesText} onChangeText={setAllergiesText} placeholder="e.g. peanuts, milk, sesame" placeholderTextColor="#A3ADA4" style={styles.input} multiline accessibilityLabel="Allergies" />
      </View>
      <View style={[styles.formSection, isDesktop && styles.noHorizontalMargin]}>
        <SectionHeading title="Sensitivities" note="Optional terms you want the scan to look for." />
        <TextInput value={sensitivityText} onChangeText={setSensitivityText} placeholder="e.g. caffeine, artificial sweeteners" placeholderTextColor="#A3ADA4" style={styles.input} multiline accessibilityLabel="Sensitivities" />
      </View>
      <View style={[styles.formSection, isDesktop && styles.noHorizontalMargin]}>
        <SectionHeading title="How often do you have it?" note="Frequency is context only; quantities aren’t known from the label." />
        <View style={styles.frequencyRow}>
          {(["occasional", "weekly", "daily"] as const).map((item) => {
            const selected = frequency === item;
            return <Pressable key={item} onPress={() => setFrequency(item)} style={[styles.frequencyOption, selected && styles.frequencySelected]}><Text style={[styles.frequencyText, selected && styles.frequencyTextSelected]}>{item[0].toUpperCase() + item.slice(1)}</Text></Pressable>;
          })}
        </View>
      </View>
      <View style={[styles.formSection, isDesktop && styles.noHorizontalMargin]}>
        <SectionHeading title="Private health notes" note="Stored locally for your reference; not evaluated by the scanner." />
        <TextInput value={notesText} onChangeText={setNotesText} placeholder="Anything you’d like to keep in mind…" placeholderTextColor="#A3ADA4" style={[styles.input, styles.notesInput]} multiline textAlignVertical="top" maxLength={600} accessibilityLabel="Private health notes" />
        <Text style={styles.characterCount}>{notesText.length}/600</Text>
      </View>

      <View style={[styles.actions, isDesktop && styles.noHorizontalMargin]}><PrimaryButton title={isSaved ? "Saved on this device" : "Save profile"} icon={isSaved ? "checkmark" : "lock-closed-outline"} onPress={save} light={isSaved} /></View>
      <Pressable onPress={clearProfile} style={styles.clear}><Text style={styles.clearText}>Clear local profile</Text></Pressable>
    </View>
  );

  const infoColumn = (
    <View style={isDesktop ? styles.desktopColSide : undefined}>
      <View style={[styles.privacyCard, isDesktop && styles.noHorizontalMargin]}>
        <View style={styles.privacyIcon}><Ionicons name="lock-closed-outline" size={18} color={palette.ink} /></View>
        <View style={{ flex: 1 }}><Text style={styles.privacyTitle}>Your health details stay here</Text><Text style={styles.privacyCopy}>This profile is saved on this device. It is not sent to the AI or evidence sources. Only allergy/sensitivity terms and use frequency are matched locally against label findings.</Text></View>
      </View>
      {isDesktop ? (
        <Surface style={[styles.limitCard, styles.limitCardDesktop]}><Ionicons name="information-circle-outline" size={18} color={palette.ink} /><Text style={styles.limitText}>A profile match is a prompt to verify the package, not a diagnosis. No match does not guarantee safety. Talk with a qualified clinician about medical concerns.</Text></Surface>
      ) : null}
    </View>
  );

  return (
    <AppFrame>
      <SafeAreaView edges={["top"]} style={styles.safe}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {!showDesktopNav ? <View style={styles.topbar}><Brand compact />{localBadge}</View> : null}
          <PageHeader eyebrow="OPTIONAL PERSONAL CONTEXT" title="Make checks your own." right={showDesktopNav ? localBadge : undefined} />
          {isDesktop ? (
            <View style={styles.desktopGrid}>
              {formColumn}
              {infoColumn}
            </View>
          ) : (
            <>
              {infoColumn}
              {formColumn}
              <Surface style={styles.limitCard}><Ionicons name="information-circle-outline" size={18} color={palette.ink} /><Text style={styles.limitText}>A profile match is a prompt to verify the package, not a diagnosis. No match does not guarantee safety. Talk with a qualified clinician about medical concerns.</Text></Surface>
            </>
          )}
        </ScrollView>
      </SafeAreaView>
    </AppFrame>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 }, content: { paddingBottom: 30 },
  desktopGrid: { flexDirection: "row", gap: 24, paddingHorizontal: 22, alignItems: "flex-start" },
  desktopColMain: { flex: 1.3 },
  desktopColSide: { flex: 0.9 },
  noHorizontalMargin: { marginHorizontal: 0 },
  formSectionFirstDesktop: { marginHorizontal: 0, marginTop: 0 },
  limitCardDesktop: { marginHorizontal: 0, marginTop: 14 },
  topbar: { paddingHorizontal: 22, paddingTop: 10, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  localBadge: { flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 17, paddingHorizontal: 9, paddingVertical: 7, backgroundColor: palette.sage },
  localBadgeText: { fontSize: 9, color: palette.ink, fontWeight: "800", letterSpacing: 0.7 },
  privacyCard: { marginHorizontal: 20, padding: 14, borderRadius: 17, backgroundColor: palette.sage, flexDirection: "row", gap: 10, alignItems: "flex-start" },
  privacyIcon: { width: 33, height: 33, borderRadius: 11, backgroundColor: "#F8FAF6", alignItems: "center", justifyContent: "center" },
  privacyTitle: { color: palette.ink, fontSize: 13, fontWeight: "800" },
  privacyCopy: { color: "#506158", fontSize: 11, lineHeight: 16, marginTop: 4 },
  formSection: { marginHorizontal: 20, marginTop: 21 },
  input: { minHeight: 54, padding: 13, borderRadius: 14, borderWidth: 1, borderColor: palette.line, backgroundColor: palette.white, color: palette.text, fontSize: 13, lineHeight: 18, textAlignVertical: "top" },
  notesInput: { minHeight: 100 },
  frequencyRow: { flexDirection: "row", gap: 8 },
  frequencyOption: { flex: 1, minHeight: 43, alignItems: "center", justifyContent: "center", backgroundColor: palette.white, borderColor: palette.line, borderWidth: 1, borderRadius: 13 },
  frequencySelected: { backgroundColor: palette.ink, borderColor: palette.ink },
  frequencyText: { color: palette.muted, fontSize: 12, fontWeight: "700" },
  frequencyTextSelected: { color: palette.white },
  characterCount: { color: palette.muted, fontSize: 10, textAlign: "right", marginTop: 4 },
  actions: { marginHorizontal: 20, marginTop: 23 },
  clear: { alignSelf: "center", padding: 13, marginTop: 3 },
  clearText: { color: palette.coral, fontSize: 12, fontWeight: "800" },
  limitCard: { marginHorizontal: 20, marginTop: 9, flexDirection: "row", gap: 9, backgroundColor: "#EEF1E9" },
  limitText: { flex: 1, color: "#53625A", fontSize: 11, lineHeight: 16 },
});
