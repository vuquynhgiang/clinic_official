"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Form, Input, Alert, Typography } from "antd";

const { Title, Text } = Typography;

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState("");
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
    <main
      style={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        padding: 24,
        background: "var(--canvas)",
      }}
    >
      <Card style={{ width: "min(100%, 420px)", borderRadius: 16, background: "var(--surface)", borderColor: "var(--line)" }} styles={{ body: { padding: 40 } }}>
        <Text style={{ display: "block", marginBottom: 8, color: "#b65947", fontFamily: '"Fira Code", monospace', fontSize: 11, fontWeight: 700, letterSpacing: "0.13em" }}>
          TH CLINIC
        </Text>
        <Title level={2} style={{ marginTop: 0, marginBottom: 4 }}>Đăng nhập phòng khám</Title>
        <Text type="secondary" style={{ display: "block", marginBottom: 28 }}>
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
      </Card>
    </main>
  );
}
