import * as SecureStore from "expo-secure-store";

const REFRESH_TOKEN_KEY = "thclinic.mobile.refresh-token";
const DISPLAY_NAME_KEY = "thclinic.mobile.display-name";

export async function getRefreshToken() { return SecureStore.getItemAsync(REFRESH_TOKEN_KEY); }
export async function saveRefreshToken(token: string) { await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, token); }
export async function clearRefreshToken() { await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY); }

export async function getDisplayName() { return SecureStore.getItemAsync(DISPLAY_NAME_KEY); }
export async function saveDisplayName(name: string) { await SecureStore.setItemAsync(DISPLAY_NAME_KEY, name); }
export async function clearDisplayName() { await SecureStore.deleteItemAsync(DISPLAY_NAME_KEY); }
