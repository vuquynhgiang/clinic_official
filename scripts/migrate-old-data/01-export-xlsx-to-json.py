"""
Xuất old_data/Ultrasound.xlsx ra JSON trung gian để script Node (02..06) đọc,
tránh phải thêm dependency đọc xlsx vào package.json chỉ cho migrate 1 lần.
Chạy: python scripts/migrate-old-data/01-export-xlsx-to-json.py
"""
import json
import pandas as pd
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "old_data" / "Ultrasound.xlsx"
OUT_DIR = Path(__file__).resolve().parent / "_data"
OUT_DIR.mkdir(exist_ok=True)


def to_jsonable(value):
    if pd.isna(value):
        return None
    if isinstance(value, pd.Timestamp):
        return value.strftime("%Y-%m-%d")
    return value


def fix_phone(value):
    """Excel lưu Phone là số nguyên nên số 0 đầu SĐT VN đã mất trước khi đọc
    được (vd "0376013814" -> 376013814). Không thể khôi phục số chữ số đã
    mất nói chung, nhưng nếu phần còn lại đúng 9 chữ số (đúng độ dài SĐT VN
    sau khi bỏ số 0 đầu), thêm lại '0' là khôi phục chính xác. Số khác độ dài
    (vd "1", "842385060" - đã có dạng 84xxxxxxxxx) giữ nguyên, không đoán."""
    if value is None:
        return None
    digits = str(int(value)) if isinstance(value, float) else str(value)
    if len(digits) == 9 and digits.isdigit():
        return f"0{digits}"
    return digits


def sheet_to_records(xl, name):
    df = xl.parse(name)
    records = []
    for _, row in df.iterrows():
        record = {col: to_jsonable(row[col]) for col in df.columns}
        if name == "Patients" and "Phone" in record:
            record["Phone"] = fix_phone(record["Phone"])
        records.append(record)
    return records


def main():
    xl = pd.ExcelFile(SRC)
    for sheet in ["Medicines", "Patients", "Transactions", "MedicineTrans", "Reports"]:
        records = sheet_to_records(xl, sheet)
        out_path = OUT_DIR / f"{sheet}.json"
        out_path.write_text(json.dumps(records, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"{sheet}: {len(records)} rows -> {out_path}")


if __name__ == "__main__":
    main()
