import { BeVietnamPro_400Regular, BeVietnamPro_500Medium, BeVietnamPro_600SemiBold, BeVietnamPro_700Bold } from "@expo-google-fonts/be-vietnam-pro";
import { FiraCode_700Bold } from "@expo-google-fonts/fira-code";
import { useFonts } from "expo-font";

/** Cùng bộ chữ với TH Clinic: Be Vietnam Pro cho nội dung, Fira Code đậm cho mã phiếu và thương hiệu. */
export const FONT = { regular: "BeVietnamPro_400Regular", medium: "BeVietnamPro_500Medium", semibold: "BeVietnamPro_600SemiBold", bold: "BeVietnamPro_700Bold", mono: "FiraCode_700Bold" } as const;

export const useAppFonts = () => useFonts({ BeVietnamPro_400Regular, BeVietnamPro_500Medium, BeVietnamPro_600SemiBold, BeVietnamPro_700Bold, FiraCode_700Bold });
