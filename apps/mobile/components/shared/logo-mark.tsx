import { Image } from "react-native";

const LOGO = require("../../assets/logo/logo-mark.png");
const RATIO = 364 / 295; // rộng / cao của ảnh logo

/** Biểu tượng TH Clinic (chữ TH ghép khớp gối) theo chiều rộng cho trước. */
export function LogoMark({ width }: { width: number }) {
  return <Image source={LOGO} style={{ width, height: width / RATIO }} resizeMode="contain" accessibilityLabel="TH Clinic" />;
}
