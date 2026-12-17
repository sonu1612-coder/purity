import { Tabs } from "expo-router";
import { Platform, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { DesktopTopNav, palette, useResponsiveLayout } from "@/components/labelens-ui";

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  const { showDesktopNav } = useResponsiveLayout();
  const bottomPadding = Platform.OS === "web" ? 10 : Math.max(insets.bottom, 8);

  return (
    <View style={{ flex: 1, backgroundColor: palette.paper }}>
      {showDesktopNav ? <DesktopTopNav /> : null}
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: palette.ink,
          tabBarInactiveTintColor: "#829087",
          tabBarLabelStyle: { fontSize: 10, fontWeight: "700", marginTop: 1 },
          tabBarStyle: showDesktopNav
            ? { display: "none" }
            : {
                height: 58 + bottomPadding,
                paddingTop: 7,
                paddingBottom: bottomPadding,
                backgroundColor: "#FBFCF8",
                borderTopColor: "#DFE6DE",
                borderTopWidth: 1,
              },
        }}
      >
        <Tabs.Screen name="index" options={{ title: "Today", tabBarIcon: ({ color, size }) => <Ionicons name="leaf-outline" size={size} color={color as string | undefined} /> }} />
        <Tabs.Screen name="scan" options={{ title: "Scan", tabBarIcon: ({ color, size }) => <Ionicons name="scan-outline" size={size} color={color as string | undefined} /> }} />
        <Tabs.Screen name="history" options={{ title: "History", tabBarIcon: ({ color, size }) => <Ionicons name="time-outline" size={size} color={color as string | undefined} /> }} />
        <Tabs.Screen name="profile" options={{ title: "Profile", tabBarIcon: ({ color, size }) => <Ionicons name="person-circle-outline" size={size} color={color as string | undefined} /> }} />
      </Tabs>
    </View>
  );
}
