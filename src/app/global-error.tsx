"use client";

// global-error thay thế toàn bộ root layout khi lỗi xảy ra ngay trong layout.tsx (hiếm,
// vd AntdRegistry/ThemeProvider throw) — không có global.css, AntdRegistry hay theme context
// ở đây (Next.js không áp global styles cho file này), nên style inline và không phụ thuộc
// design token nào. error.tsx (bắt lỗi trong các trang con) mới là nơi UI lỗi chính hiển thị
// hàng ngày; file này chỉ là lưới an toàn cuối cùng.
export default function GlobalError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <html lang="vi">
      <body style={{ margin: 0, fontFamily: "system-ui, -apple-system, sans-serif", background: "#f5f5f5", color: "#1a1a1a" }}>
        <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
          <div style={{ maxWidth: 420, textAlign: "center" }}>
            <h1 style={{ fontSize: 20, fontWeight: 700, marginBottom: 8 }}>Đã có lỗi xảy ra</h1>
            <p style={{ color: "#595959", marginBottom: 24 }}>
              Hệ thống gặp sự cố không mong muốn. Vui lòng thử lại hoặc tải lại trang.
              {error.digest && <><br /><span style={{ fontSize: 12, color: "#8c8c8c" }}>Mã lỗi: {error.digest}</span></>}
            </p>
            <button
              onClick={() => retry()}
              style={{ padding: "8px 20px", borderRadius: 8, border: "none", background: "#0e8a7b" /* global-error thay cả root layout nên không có token CSS; khớp --primary */, color: "#fff", fontSize: 14, fontWeight: 600, cursor: "pointer" }}
            >
              Thử lại
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
