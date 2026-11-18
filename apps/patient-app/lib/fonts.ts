import { BeVietnamPro_400Regular, BeVietnamPro_500Medium, BeVietnamPro_600SemiBold, BeVietnamPro_700Bold } from "@expo-google-fonts/be-vietnam-pro";
import { useFonts } from "expo-font";

/** Một bộ chữ duy nhất, Be Vietnam Pro (kể cả mã phiếu khám, mã toa, mã đơn thuốc quốc gia: dùng chữ đậm cùng bộ). */
export const FONT = { regular: "BeVietnamPro_400Regular", medium: "BeVietnamPro_500Medium", semibold: "BeVietnamPro_600SemiBold", bold: "BeVietnamPro_700Bold" } as const;

export const useAppFonts = () => useFonts({ BeVietnamPro_400Regular, BeVietnamPro_500Medium, BeVietnamPro_600SemiBold, BeVietnamPro_700Bold });
