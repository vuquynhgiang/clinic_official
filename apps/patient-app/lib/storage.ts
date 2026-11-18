import { Platform } from "react-native";
import type { KeyValueStore } from "./kv";

/** Token lưu ở Keychain/Keystore trên máy; bản web (chỉ để thử) dùng localStorage. */
function webStore(): KeyValueStore {
  const ls = () => (typeof localStorage === "undefined" ? null : localStorage);
  return {
    get: async (key) => ls()?.getItem(key) ?? null,
    set: async (key, value) => { ls()?.setItem(key, value); },
    remove: async (key) => { ls()?.removeItem(key); },
  };
}

function secureStore(): KeyValueStore {
  // Nạp muộn để bản web và test không cần module native.
  const mod = () => require("expo-secure-store") as typeof import("expo-secure-store");
  return {
    get: (key) => mod().getItemAsync(key),
    set: (key, value) => mod().setItemAsync(key, value),
    remove: (key) => mod().deleteItemAsync(key),
  };
}

export const deviceStore: KeyValueStore = Platform.OS === "web" ? webStore() : secureStore();
