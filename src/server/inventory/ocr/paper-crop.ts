import sharp from "sharp";

const PROBE_WIDTH = 240;

function longestRun(flags: boolean[]): [number, number] | null {
  let best: [number, number] | null = null;
  let start = -1;
  for (let index = 0; index <= flags.length; index += 1) {
    if (flags[index]) { if (start < 0) start = index; }
    else if (start >= 0) { if (!best || index - start > best[1] - best[0]) best = [start, index]; start = -1; }
  }
  return best;
}

/**
 * Cắt vùng tờ giấy trắng khỏi nền (bàn, hộp, tay…) trong ảnh chụp: thu nhỏ, ngưỡng sáng, lấy đoạn dài nhất của
 * các hàng/cột có nhiều điểm sáng. Không tìm được vùng đủ lớn thì trả nguyên ảnh.
 */
export async function cropToPaper(image: Buffer): Promise<Buffer> {
  const oriented = sharp(image).rotate();
  const meta = await oriented.metadata();
  if (!meta.width || !meta.height) return image;
  const probe = await oriented.clone().resize({ width: PROBE_WIDTH }).grayscale().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = probe.info;
  const values = [...probe.data].sort((a, b) => a - b);
  const threshold = Math.max(140, values[Math.floor(values.length * 0.6)] - 10);
  const bright = (x: number, y: number) => probe.data[y * width + x] >= threshold;
  const rowFlags = Array.from({ length: height }, (_, y) => { let count = 0; for (let x = 0; x < width; x += 1) if (bright(x, y)) count += 1; return count / width > 0.3; });
  const rows = longestRun(rowFlags);
  if (!rows) return image;
  const columnFlags = Array.from({ length: width }, (_, x) => { let count = 0; for (let y = rows[0]; y < rows[1]; y += 1) if (bright(x, y)) count += 1; return count / (rows[1] - rows[0]) > 0.4; });
  const columns = longestRun(columnFlags);
  if (!columns) return image;
  const scale = meta.width / width;
  const pad = 6;
  const left = Math.max(0, Math.floor((columns[0] - pad) * scale));
  const top = Math.max(0, Math.floor((rows[0] - pad) * scale));
  const cropWidth = Math.min(meta.width - left, Math.ceil((columns[1] - columns[0] + 2 * pad) * scale));
  const cropHeight = Math.min(meta.height - top, Math.ceil((rows[1] - rows[0] + 2 * pad) * scale));
  if (cropWidth * cropHeight < meta.width * meta.height * 0.25) return image;
  return oriented.extract({ left, top, width: cropWidth, height: cropHeight }).png().toBuffer();
}
