import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from "react";
import { Platform } from "react-native";
import { createApiClient, type ApiClient } from "./api";
import { patientApi, type PatientApi, type Profile } from "./patient-api";
import { deviceStore } from "./storage";

const BASE_URL = process.env.EXPO_PUBLIC_PATIENT_API_URL ?? "http://localhost:3003";
const PROFILE_KEY = "thhealth.profile";
const PHONE_KEY = "thhealth.phone";

type Status = "loading" | "signedOut" | "signedIn";
type Session = {
  status: Status; api: ApiClient; patient: PatientApi; phone: string | null; profiles: Profile[]; profile: Profile | null;
  signedIn: (phone: string) => Promise<void>; signOut: () => Promise<void>; selectProfile: (id: string) => void; reloadProfiles: () => Promise<Profile[]>;
};
const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: PropsWithChildren) {
  const [status, setStatus] = useState<Status>("loading");
  const [phone, setPhone] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [profileId, setProfileId] = useState<string | null>(null);
  const lost = useRef<() => void>(() => undefined);
  const api = useMemo(() => createApiClient({ baseUrl: BASE_URL, store: deviceStore, onSessionLost: () => lost.current(), deviceLabel: `${Platform.OS}` }), []);
  const patient = useMemo(() => patientApi(api), [api]);

  const reloadProfiles = useCallback(async () => {
    const items = await patient.profiles();
    setProfiles(items);
    const saved = await deviceStore.get(PROFILE_KEY);
    setProfileId((current) => items.find((item) => item.id === current)?.id ?? items.find((item) => item.id === saved)?.id ?? items[0]?.id ?? null);
    return items;
  }, [patient]);

  useEffect(() => {
    lost.current = () => { setStatus("signedOut"); setProfiles([]); setProfileId(null); };
    let active = true;
    (async () => {
      const restored = await api.restore();
      if (!active) return;
      if (!restored) { setStatus("signedOut"); return; }
      setPhone(await deviceStore.get(PHONE_KEY));
      try { await reloadProfiles(); } catch { /* mất mạng: vào app, màn hình tự báo lỗi */ }
      if (active) setStatus("signedIn");
    })();
    return () => { active = false; };
  }, [api, reloadProfiles]);

  const value = useMemo<Session>(() => ({
    status, api, patient, phone, profiles, profile: profiles.find((item) => item.id === profileId) ?? null,
    async signedIn(nextPhone) { await deviceStore.set(PHONE_KEY, nextPhone); setPhone(nextPhone); await reloadProfiles(); setStatus("signedIn"); },
    async signOut() { await api.logout(); await deviceStore.remove(PHONE_KEY); await deviceStore.remove(PROFILE_KEY); setPhone(null); setProfiles([]); setProfileId(null); setStatus("signedOut"); },
    selectProfile(id) { setProfileId(id); void deviceStore.set(PROFILE_KEY, id); },
    reloadProfiles,
  }), [status, api, patient, phone, profiles, profileId, reloadProfiles]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession must be used inside SessionProvider");
  return value;
}
