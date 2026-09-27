import * as SecureStore from "expo-secure-store";

const REFRESH_TOKEN_KEY = "thclinic.mobile.refresh-token";

export async function getRefreshToken() { return SecureStore.getItemAsync(REFRESH_TOKEN_KEY); }
export async function saveRefreshToken(token: string) { await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, token); }
export async function clearRefreshToken() { await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY); }
