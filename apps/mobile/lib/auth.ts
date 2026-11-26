import * as SecureStore from "expo-secure-store";

const REFRESH_TOKEN_KEY = "thclinic.mobile.refresh-token";
const DISPLAY_NAME_KEY = "thclinic.mobile.display-name";

export async function getRefreshToken() { return SecureStore.getItemAsync(REFRESH_TOKEN_KEY); }
export async function saveRefreshToken(token: string) { await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, token); }
export async function clearRefreshToken() { await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY); }

export async function getDisplayName() { return SecureStore.getItemAsync(DISPLAY_NAME_KEY); }
export async function saveDisplayName(name: string) { await SecureStore.setItemAsync(DISPLAY_NAME_KEY, name); }
export async function clearDisplayName() { await SecureStore.deleteItemAsync(DISPLAY_NAME_KEY); }

const API_BASE_KEY = "thclinic.mobile.api-base";
export async function getSavedApiBase() { return SecureStore.getItemAsync(API_BASE_KEY); }
export async function saveApiBase(base: string) { await SecureStore.setItemAsync(API_BASE_KEY, base); }
export async function clearApiBase() { await SecureStore.deleteItemAsync(API_BASE_KEY); }

/** Phiên "người" của tài khoản hệ thống (Ecosystem, 8 giờ): đổi phòng khám không phải gõ lại mật khẩu. */
const PERSON_TOKEN_KEY = "thclinic.mobile.person-token";
export async function getPersonToken() { return SecureStore.getItemAsync(PERSON_TOKEN_KEY); }
export async function savePersonToken(token: string) { await SecureStore.setItemAsync(PERSON_TOKEN_KEY, token); }
export async function clearPersonToken() { await SecureStore.deleteItemAsync(PERSON_TOKEN_KEY); }
