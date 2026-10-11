export type OcrSymbol = { char: string; x0: number; x1: number };
/** Một "từ" do engine OCR trả về, kèm tọa độ pixel và tọa độ từng ký tự (để tách cột bị dính nhau). */
export type OcrWord = { text: string; x0: number; y0: number; x1: number; y1: number; symbols: OcrSymbol[] };
