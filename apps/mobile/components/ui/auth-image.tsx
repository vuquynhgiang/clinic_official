import { useEffect, useState } from "react";
import { ActivityIndicator, Image, View, type ImageProps } from "react-native";
import { fetchImageAsDataUri } from "../../lib/api";

/**
 * <Image source={{uri, headers}}> không gửi được header Authorization trên
 * Android — native image loader (OkHttp) bỏ qua headers dù JS truyền đúng
 * chuẩn (xác nhận qua log server: request chỉ có header mặc định OkHttp).
 * Phải tự tải ảnh qua XHR (có header đúng) rồi nhúng base64 vào <Image>.
 */
function AuthImageInner({ path, style, ...props }: Omit<ImageProps, "source"> & { path: string }) {
  const [dataUri, setDataUri] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchImageAsDataUri(path)
      .then((result) => { if (!cancelled) setDataUri(result); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [path]);

  if (!dataUri) {
    return (
      <View style={[style, { alignItems: "center", justifyContent: "center" }]}>
        {!failed ? <ActivityIndicator size="small" /> : null}
      </View>
    );
  }

  return <Image {...props} source={{ uri: dataUri }} style={style} />;
}

// key={path} buộc remount thay vì reset state thủ công trong effect khi path đổi.
export function AuthImage({ path, ...props }: Omit<ImageProps, "source"> & { path: string }) {
  return <AuthImageInner key={path} path={path} {...props} />;
}
