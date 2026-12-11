# QLHH — Quản lý hàng hóa LAVIPCO / Đại Châu (PWA + Google Sheets/Apps Script)

Trạng thái: **v0.6.0 — đợt 4A (hiệu năng & kế toán)**. Thiết kế: `QLHH-thiet-ke.md` (Project Software).

| Thư mục | Nội dung |
|---|---|
| `core/` | Lõi nghiệp vụ thuần JS (chạy Node + Apps Script): `auth.js`, `idem.js`, `schema.js`, `validate.js`, `perm.js` (vai trò Xem / Nhập liệu / Kế toán / Quản trị), `stock.js` (sổ kho), `serial.js`, `sx.js`, `bh.js`, `acc.js` (sổ sách kế toán: thẻ kho S09, sổ chi tiết S07, TK kho, bút toán TT133) |
| `backend/` | Apps Script: `Code.gs`, `Kho.gs`, `SanXuat.gs`, `BaoHanh.gs`, `KeToan.gs`, `appsscript.json` |
| `docs/` | Trang PWA (GitHub Pages phục vụ từ thư mục /docs) |
| `test/` | `node --test test/*.test.js` (unit + backend giả lập) · `node test/app.e2e.js`, `test/kho.e2e.js`, `test/sx.e2e.js`, `test/dot2.e2e.js`, `test/dot3.e2e.js`, `test/dot4.e2e.js` (Playwright) · hiệu năng: `test/dot4.perf.test.js` (PERF_TU=2000) |

Đóng gói backend: `./build.sh` → `dist/Code.gs` (lõi chép nguyên văn) + chép lõi sang `docs/core/`. Cài đặt: `HUONG-DAN-SPIKE.md`.

## Nâng cấp phiên bản (bắt buộc theo thứ tự)
1. Dán `dist/Code.gs` mới vào Apps Script của **từng** công ty.
2. **Chạy `setup()` một lần TRƯỚC khi triển khai** (Deploy → Manage deployments → phiên bản mới): setup nối các cột mới vào cuối sheet (vd v0.6.0: `NhomHang.tk`, `SoDuKhoaSo.tk`). Triển khai trước khi chạy setup thì mọi lệnh ghi báo "Sheet sai cấu trúc".
3. Đẩy `docs/` lên GitHub Pages (service worker đổi tên cache → máy người dùng tự tải bản mới).
