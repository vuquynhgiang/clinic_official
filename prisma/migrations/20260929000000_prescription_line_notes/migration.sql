-- Ghi chú tự do cho từng dòng toa thuốc (vd: cách dùng, liều lượng chi tiết).
ALTER TABLE "prescription_lines" ADD COLUMN "notes" TEXT NOT NULL DEFAULT '';
