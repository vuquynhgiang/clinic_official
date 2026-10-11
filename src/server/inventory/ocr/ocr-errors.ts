import OpenAI from "openai";
import { OllamaError } from "./ollama-ocr-engine";

/** Mô tả lỗi của một nhà cung cấp OCR/LLM bằng tiếng Việt dễ hiểu; trả null nếu không phải lỗi nhà cung cấp đã biết. */
export function describeOcrError(error: unknown): string | null {
  if (error instanceof OllamaError) {
    return error.status === null ? "không kết nối được máy chủ Ollama (kiểm tra OLLAMA_URL và máy đang chạy)" : `Ollama báo lỗi ${error.status} (kiểm tra model trong OLLAMA_MODEL đã được pull)`;
  }
  if (error instanceof OpenAI.APIError) {
    if (error.status === 429 && error.code === "insufficient_quota") return "tài khoản OpenAI đã hết credit";
    if (error.status === 401) return "OpenAI từ chối API key";
    return `OpenAI báo lỗi ${error.status ?? "không rõ"}`;
  }
  const record = error as { name?: string; status?: unknown } | null;
  if (record?.name === "GoogleGenerativeAIFetchError" && typeof record.status === "number") {
    if (record.status === 429) return "Gemini đã hết hạn mức (theo phút hoặc theo ngày)";
    if (record.status === 404) return "model Gemini không còn khả dụng (đặt GEMINI_MODEL sang model hiện hành)";
    if (record.status === 400 || record.status === 401 || record.status === 403) return "Gemini từ chối yêu cầu (kiểm tra GEMINI_API_KEY)";
    if (record.status === 503) return "Gemini đang quá tải";
    return `Gemini báo lỗi ${record.status}`;
  }
  if (record?.name === "ZodError" || record?.name === "SyntaxError") return "kết quả trả về không đúng định dạng";
  if (record?.name === "TimeoutError" || record?.name === "AbortError") return "quá thời gian chờ";
  return null;
}
