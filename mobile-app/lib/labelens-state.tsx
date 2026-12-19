import AsyncStorage from "@react-native-async-storage/async-storage";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type PropsWithChildren } from "react";
import type { LocalProfile, ScanResult } from "@/shared/label-analysis";

const PROFILE_KEY = "labelens.profile.v1";
const HISTORY_KEY = "labelens.history.v1";

export interface ScanRecord {
  id: string;
  result: ScanResult;
}

interface LabelensState {
  profile: LocalProfile;
  history: ScanRecord[];
  loaded: boolean;
  saveProfile: (profile: LocalProfile) => void;
  addScan: (result: ScanResult) => void;
  clearHistory: () => void;
}

const emptyProfile: LocalProfile = { allergies: [], sensitivities: [], healthNotes: "", frequency: "occasional" };
const LabelensContext = createContext<LabelensState | null>(null);

export function LabelensProvider({ children }: PropsWithChildren) {
  const [profile, setProfile] = useState<LocalProfile>(emptyProfile);
  const [history, setHistory] = useState<ScanRecord[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([AsyncStorage.getItem(PROFILE_KEY), AsyncStorage.getItem(HISTORY_KEY)])
      .then(([savedProfile, savedHistory]) => {
        if (!active) return;
        if (savedProfile) {
          const parsed = JSON.parse(savedProfile) as Partial<LocalProfile>;
          setProfile({
            allergies: Array.isArray(parsed.allergies) ? parsed.allergies.filter((item): item is string => typeof item === "string") : [],
            sensitivities: Array.isArray(parsed.sensitivities) ? parsed.sensitivities.filter((item): item is string => typeof item === "string") : [],
            healthNotes: typeof parsed.healthNotes === "string" ? parsed.healthNotes : "",
            frequency: parsed.frequency === "daily" || parsed.frequency === "weekly" ? parsed.frequency : "occasional",
          });
        }
        if (savedHistory) {
          const parsed = JSON.parse(savedHistory) as unknown;
          if (Array.isArray(parsed)) {
            setHistory(parsed.filter((item): item is ScanRecord => Boolean(item && typeof item === "object" && "id" in item && "result" in item)).slice(0, 30));
          }
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => { active = false; };
  }, []);

  const saveProfile = useCallback((next: LocalProfile) => {
    setProfile(next);
    void AsyncStorage.setItem(PROFILE_KEY, JSON.stringify(next)).catch(() => undefined);
  }, []);

  const addScan = useCallback((result: ScanResult) => {
    const record: ScanRecord = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, result };
    setHistory((current) => {
      const next = [record, ...current].slice(0, 30);
      void AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(next)).catch(() => undefined);
      return next;
    });
  }, []);

  const clearHistory = useCallback(() => {
    setHistory([]);
    void AsyncStorage.removeItem(HISTORY_KEY).catch(() => undefined);
  }, []);

  const value = useMemo(() => ({ profile, history, loaded, saveProfile, addScan, clearHistory }), [profile, history, loaded, saveProfile, addScan, clearHistory]);
  return <LabelensContext.Provider value={value}>{children}</LabelensContext.Provider>;
}

export function useLabelens() {
  const context = useContext(LabelensContext);
  if (!context) throw new Error("useLabelens must be used within LabelensProvider");
  return context;
}
