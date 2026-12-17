import type { PropsWithChildren, ReactNode } from "react";
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { usePathname, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

export const palette = {
  paper: "#F4F5EF",
  white: "#FFFFFF",
  ink: "#173C33",
  text: "#20342E",
  muted: "#74817A",
  line: "#DFE6DE",
  green: "#D8E88D",
  sage: "#E8EFE5",
  pale: "#EEF2E9",
  coral: "#C95F4D",
  coralPale: "#FFF0EC",
  amber: "#9A6A19",
  amberPale: "#FBF3DA",
};

export function useResponsiveLayout() {
  const { width } = useWindowDimensions();
  const isCompact = width < 380;
  const isWide = width >= 768;
  const isTablet = width >= 768 && width < 1024;
  const isDesktop = width >= 1024;
  const showDesktopNav = Platform.OS === "web" && isWide;
  const maxContentWidth = isDesktop ? 1120 : isWide ? 820 : 540;
  const horizontalPadding = isDesktop ? 28 : isWide ? 20 : 0;

  return {
    width,
    isCompact,
    isWide,
    isTablet,
    isDesktop,
    showDesktopNav,
    maxContentWidth,
    horizontalPadding,
  };
}

export function AppFrame({ children }: PropsWithChildren) {
  const { maxContentWidth, horizontalPadding } = useResponsiveLayout();
  return (
    <View style={styles.outer}>
      <View style={[styles.inner, { maxWidth: maxContentWidth, paddingHorizontal: horizontalPadding }]}>
        {children}
      </View>
    </View>
  );
}

const DESKTOP_TABS = [
  { href: "/(tabs)", match: "/", label: "Today", icon: "leaf-outline" as const },
  { href: "/(tabs)/scan", match: "/scan", label: "Scan", icon: "scan-outline" as const },
  { href: "/(tabs)/history", match: "/history", label: "History", icon: "time-outline" as const },
  { href: "/(tabs)/profile", match: "/profile", label: "Profile", icon: "person-circle-outline" as const },
];

export function DesktopTopNav() {
  const router = useRouter();
  const pathname = usePathname();
  const { maxContentWidth, horizontalPadding } = useResponsiveLayout();

  return (
    <View style={styles.desktopNavBar}>
      <View style={[styles.desktopNavInner, { maxWidth: maxContentWidth, paddingHorizontal: horizontalPadding + 18 }]}>
        <Pressable onPress={() => router.push("/(tabs)")} style={styles.desktopBrandPress}>
          <Brand compact />
        </Pressable>
        <View style={styles.desktopNavLinks}>
          {DESKTOP_TABS.map((tab) => {
            const active =
              tab.match === "/"
                ? pathname === "/" || pathname === "/index" || pathname === "/(tabs)"
                : pathname.startsWith(tab.match) || pathname.startsWith(`/(tabs)${tab.match}`);
            return (
              <Pressable
                key={tab.href}
                onPress={() => router.push(tab.href as any)}
                style={({ pressed }) => [
                  styles.desktopNavLink,
                  active && styles.desktopNavLinkActive,
                  pressed && { opacity: 0.8 },
                ]}
              >
                <Ionicons
                  name={tab.icon}
                  size={16}
                  color={active ? palette.green : palette.muted}
                />
                <Text style={[styles.desktopNavText, active && styles.desktopNavTextActive]}>
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <View style={styles.brandRow}>
      <View style={styles.brandMark}>
        <View style={styles.scanCornerTL} />
        <View style={styles.scanCornerBR} />
        <Ionicons name="leaf" size={compact ? 18 : 20} color={palette.green} />
      </View>
      <View>
        <Text style={styles.brandName}>Purity</Text>
        {!compact && <Text style={styles.brandKicker}>A CLOSER LOOK AT THE LABEL</Text>}
      </View>
    </View>
  );
}

export function PageHeader({
  eyebrow,
  title,
  right,
}: {
  eyebrow?: string;
  title: string;
  right?: ReactNode;
}) {
  const { showDesktopNav, isCompact } = useResponsiveLayout();
  return (
    <View style={[styles.pageHeader, showDesktopNav && styles.pageHeaderDesktop]}>
      <View style={{ flex: 1 }}>
        {eyebrow ? <Text style={styles.eyebrow}>{eyebrow}</Text> : null}
        <Text style={[styles.pageTitle, isCompact && styles.pageTitleCompact]}>{title}</Text>
      </View>
      {right}
    </View>
  );
}

export function SectionHeading({ title, note, action }: { title: string; note?: string; action?: ReactNode }) {
  return (
    <View style={styles.sectionHeading}>
      <View style={{ flex: 1 }}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {note ? <Text style={styles.sectionNote}>{note}</Text> : null}
      </View>
      {action}
    </View>
  );
}

export function PrimaryButton({
  title,
  onPress,
  icon,
  disabled = false,
  light = false,
}: {
  title: string;
  onPress: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
  disabled?: boolean;
  light?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.primaryButton,
        light && styles.lightButton,
        disabled && styles.disabledButton,
        pressed && !disabled && styles.pressedButton,
      ]}
    >
      <Text style={[styles.primaryButtonText, light && styles.lightButtonText]}>{title}</Text>
      {icon ? <Ionicons name={icon} size={18} color={light ? palette.ink : palette.white} /> : null}
    </Pressable>
  );
}

export function Surface({ children, style }: PropsWithChildren<{ style?: object }>) {
  return <View style={[styles.surface, style]}>{children}</View>;
}

export function SmallLabel({ children }: PropsWithChildren) {
  return <Text style={styles.smallLabel}>{children}</Text>;
}

export function InlineArrow({ color = palette.ink }: { color?: string }) {
  return <Ionicons name="arrow-forward" size={16} color={color} />;
}

export function Divider() {
  return <View style={styles.divider} />;
}

const styles = StyleSheet.create({
  outer: { flex: 1, backgroundColor: palette.paper, alignItems: "center" },
  inner: { flex: 1, width: "100%", maxWidth: 540, backgroundColor: palette.paper },
  desktopNavBar: {
    width: "100%",
    backgroundColor: "#FBFCF8",
    borderBottomWidth: 1,
    borderBottomColor: palette.line,
    alignItems: "center",
  },
  desktopNavInner: {
    width: "100%",
    height: 64,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
  },
  desktopBrandPress: {
    ...(Platform.OS === "web" ? { cursor: "pointer" as const } : {}),
  },
  desktopNavLinks: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  desktopNavLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 12,
    ...(Platform.OS === "web" ? { cursor: "pointer" as const } : {}),
  },
  desktopNavLinkActive: {
    backgroundColor: palette.ink,
  },
  desktopNavText: {
    fontSize: 13,
    fontWeight: "700",
    color: palette.muted,
  },
  desktopNavTextActive: {
    color: palette.white,
  },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  brandMark: { width: 38, height: 38, borderRadius: 13, backgroundColor: palette.ink, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  scanCornerTL: { position: "absolute", left: 6, top: 6, width: 8, height: 8, borderLeftWidth: 1.4, borderTopWidth: 1.4, borderColor: palette.green },
  scanCornerBR: { position: "absolute", right: 6, bottom: 6, width: 8, height: 8, borderRightWidth: 1.4, borderBottomWidth: 1.4, borderColor: palette.green },
  brandName: { fontSize: 18, lineHeight: 20, letterSpacing: -0.6, fontWeight: "800", color: palette.ink },
  brandKicker: { fontSize: 8, lineHeight: 12, letterSpacing: 1.2, color: palette.muted, fontWeight: "700" },
  pageHeader: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 12, paddingHorizontal: 22, paddingTop: 18, paddingBottom: 14 },
  pageHeaderDesktop: { paddingTop: 26, paddingBottom: 18 },
  eyebrow: { fontSize: 10, letterSpacing: 1.5, fontWeight: "800", color: palette.muted, textTransform: "uppercase", marginBottom: 5 },
  pageTitle: { color: palette.ink, fontSize: 28, lineHeight: 33, letterSpacing: -0.8, fontWeight: "800" },
  pageTitleCompact: { fontSize: 24, lineHeight: 29 },
  sectionHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 12 },
  sectionTitle: { fontSize: 18, lineHeight: 23, fontWeight: "800", letterSpacing: -0.35, color: palette.ink },
  sectionNote: { marginTop: 3, color: palette.muted, fontSize: 12, lineHeight: 17 },
  primaryButton: { minHeight: 52, backgroundColor: palette.ink, borderRadius: 17, paddingHorizontal: 18, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  primaryButtonText: { color: palette.white, fontWeight: "800", fontSize: 15, letterSpacing: 0.1 },
  lightButton: { backgroundColor: palette.green },
  lightButtonText: { color: palette.ink },
  disabledButton: { opacity: 0.48 },
  pressedButton: { opacity: 0.82, transform: [{ scale: 0.99 }] },
  surface: { backgroundColor: palette.white, borderRadius: 22, borderWidth: 1, borderColor: palette.line, padding: 17 },
  smallLabel: { fontSize: 10, letterSpacing: 1.25, fontWeight: "800", color: palette.muted, textTransform: "uppercase" },
  divider: { height: 1, backgroundColor: palette.line, marginVertical: 13 },
});
