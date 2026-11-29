"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Divider, Form, Input, Alert, Typography } from "antd";
import { UserAddOutlined, InboxOutlined, BarChartOutlined } from "@ant-design/icons";

const { Title, Text } = Typography;

const features = [
  { icon: <UserAddOutlined />, title: "Hồ sơ bệnh nhân", description: "Tra cứu và cập nhật nhanh trước mỗi lượt khám." },
  { icon: <InboxOutlined />, title: "Quản lý kho thuốc", description: "Theo dõi tồn kho, hạn dùng và phiếu nhập/xuất theo thời gian thực." },
  { icon: <BarChartOutlined />, title: "Báo cáo vận hành", description: "Nắm tình hình phòng khám qua báo cáo tồn kho và cảnh báo." },
];

function BrandMark({ size = 40, fontSize = 14 }: { size?: number; fontSize?: number }) {
  return (
    <div style={{ display: "grid", width: size, height: size, placeItems: "center", flexShrink: 0, borderRadius: size / 3.5, background: "var(--primary)", color: "var(--on-primary)", fontFamily: '"Fira Code", monospace', fontSize, fontWeight: 700 }}>TH</div>
  );
}

/** `ssoEnabled`: phòng khám đã nối Ecosystem, hiện nút đăng nhập bằng tài khoản hệ thống. `initialError`: lỗi SSO vừa quay về. */
export function LoginView({ ssoEnabled, initialError }: { ssoEnabled: boolean; initialError: string }) {
  const router = useRouter();
  const [error, setError] = useState(initialError);
  const [busy, setBusy] = useState(false);

  async function onFinish(values: { username: string; password: string }) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(values),
      });
      if (response.status === 429) {
        setError("Bạn đã thử đăng nhập quá nhiều lần. Vui lòng thử lại sau ít phút.");
        return;
      }
      if (!response.ok) {
        setError(response.status >= 500 ? "Hệ thống đăng nhập đang gặp sự cố. Vui lòng thử lại sau." : "Tên đăng nhập hoặc mật khẩu không hợp lệ.");
        return;
      }
      router.push("/");
      router.refresh();
    } catch {
      setError("Không thể kết nối đến máy chủ. Kiểm tra mạng rồi thử lại.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-shell">
      <div className="login-brand-panel">
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <BrandMark size={48} fontSize={15} />
          <div>
            <Text style={{ display: "block", color: "var(--on-primary)", fontFamily: '"Fira Code", monospace', fontSize: 12, fontWeight: 700, letterSpacing: "0.13em" }}>TH CLINIC</Text>
            <Text style={{ color: "var(--on-primary-muted)", fontSize: 13 }}>Clinical workspace</Text>
          </div>
        </div>
        <div>
          <Title level={2} style={{ color: "var(--on-primary)", marginBottom: 12 }}>Vận hành phòng khám gọn nhẹ, chính xác</Title>
          <Text style={{ color: "var(--on-primary-soft)", fontSize: 15 }}>
            Quản lý hồ sơ bệnh nhân, tồn kho thuốc và báo cáo vận hành trong một hệ thống duy nhất.
          </Text>
        </div>
        <div className="login-feature-list">
          {features.map((feature) => (
            <div className="login-feature-item" key={feature.title}>
              <span className="login-feature-icon">{feature.icon}</span>
              <div>
                <Text strong style={{ display: "block", color: "var(--on-primary)" }}>{feature.title}</Text>
                <Text style={{ color: "var(--on-primary-muted)", fontSize: 13 }}>{feature.description}</Text>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="login-form-panel">
        <Card style={{ width: "min(100%, 380px)", borderRadius: 16, background: "var(--surface)", borderColor: "var(--line)", boxShadow: "var(--shadow-md)" }} styles={{ body: { padding: 40 } }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 28 }}>
            <BrandMark size={44} fontSize={16} />
            <div>
              <Text style={{ display: "block", color: "var(--ink)", fontFamily: '"Fira Code", monospace', fontSize: 19, fontWeight: 800, letterSpacing: "0.04em", lineHeight: 1.1 }}>
                TH CLINIC
              </Text>
              <Text style={{ color: "var(--muted)", fontSize: 12, letterSpacing: "0.04em" }}>Clinical workspace</Text>
            </div>
          </div>
          <Title level={3} style={{ marginTop: 0, marginBottom: 6 }}>Đăng nhập phòng khám</Title>
          <Text type="secondary" style={{ display: "block", marginBottom: 24 }}>
            Truy cập an toàn vào hồ sơ, kho thuốc và báo cáo.
          </Text>
          {error && <Alert type="error" title={error} showIcon style={{ marginBottom: 16 }} />}
          <Form layout="vertical" onFinish={onFinish} autoComplete="off">
            <Form.Item label="Tên đăng nhập" name="username" rules={[{ required: true, message: "Vui lòng nhập tên đăng nhập." }]}>
              <Input id="username" autoComplete="username" size="large" placeholder="Tên đăng nhập" />
            </Form.Item>
            <Form.Item label="Mật khẩu" name="password" rules={[{ required: true, message: "Vui lòng nhập mật khẩu." }]}>
              <Input.Password id="password" autoComplete="current-password" size="large" placeholder="Mật khẩu" />
            </Form.Item>
            <Form.Item style={{ marginBottom: 0, marginTop: 8 }}>
              <Button type="primary" htmlType="submit" loading={busy} size="large" block>
                {busy ? "Đang xác thực…" : "Đăng nhập"}
              </Button>
            </Form.Item>
          </Form>
          {ssoEnabled && (
            <>
              <Divider plain style={{ color: "var(--muted)", fontSize: 12 }}>hoặc</Divider>
              <Button size="large" block href="/api/auth/sso/start">Đăng nhập bằng tài khoản hệ thống</Button>
              <Text type="secondary" style={{ display: "block", marginTop: 8, fontSize: 12 }}>Dùng email và mật khẩu chung cho mọi phòng khám bạn làm việc.</Text>
            </>
          )}
        </Card>
      </div>
    </main>
  );
}
