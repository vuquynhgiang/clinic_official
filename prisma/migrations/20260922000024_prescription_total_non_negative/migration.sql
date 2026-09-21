-- Giữ tổng toa thuốc là số tiền VND không âm để công thức tổng phiếu luôn hợp lệ.
ALTER TABLE "prescriptions"
    ADD CONSTRAINT "prescriptions_total_amount_vnd_non_negative_check" CHECK ("total_amount_vnd" >= 0);
