// TDD máy chủ đợt 4A (v0.6.0) — viết TRƯỚC khi code: vai trò Kế toán, dataVersion khi lệnh lỗi, thẻ kho S09, sổ chi tiết S07,
// N-X-T theo tài khoản / theo kho, giá vốn theo khách/công trình, khoá năm + mở lại năm, biên bản khoá sổ (§20).
const test = require('node:test'), assert = require('node:assert');
const { rid, ready } = require('./gas-mock.js');
const { plant, built } = require('./sx-fixture.js');
const QPerm = require('../core/perm.js');

const KT = 'ketoan@gmail.com';
const V = (x, v, who) => x.P('voucher.create', { voucher: v }, who || x.nv);
const VW = (x, v, who) => { const r = V(x, v, who); assert.equal(r.ok, true, JSON.stringify(r)); return r.data.soPhieu; };
const tonK = (x, ma, kho) => { const t = x.pull().data.stock.find(z => z.maHang === ma && z.kho === kho); return t ? Number(t.soLuong) : 0; };
const ver = x => x.a.post({ action: 'sync.ver', session: x.s }).data.version;
const col = (n, c) => require('../core/schema.js').SHEETS[n].cols.indexOf(c);
function withKT(x) { x.W('user.upsert', { user: { email: KT, hoTen: 'Kế toán', vaiTro: 'KE_TOAN', trangThai: 'HOAT_DONG' } }); x.kt = x.a.login(KT); return x; }
/* Dữ liệu chung: DEN 10 @45.000 (11-01) → bán 3 (11-03) → đảo bán (11-04, hiệu lực ngày gốc) → chuyển 2 sang KHO2 (11-04) → kiểm kê KHO thiếu 1 (11-05). */
function lamps() {
  const x = withKT(plant());
  x.W('warehouse.upsert', { isNew: true, warehouse: { maKho: 'KHO2', ten: 'Kho công trình', loai: 'THUONG', trangThai: 'HOAT_DONG' } });
  const pn = VW(x, { loai: 'NHAP_MUA', ngay: '2026-11-01', kho: 'KHO', maNCC: 'NCC1', lines: [{ maHang: 'DEN', soLuongCT: 10, gia: 45000 }] }, x.s);
  const px = VW(x, { loai: 'XUAT_BAN', ngay: '2026-11-03', kho: 'KHO', maKH: 'TN', maCongTrinh: 'PDG', lines: [{ maHang: 'DEN', soLuongCT: 3 }] });
  const da = x.W('voucher.reverse', { phieuGoc: px, ngay: '2026-11-04', lyDo: 'Ghi nhầm khách' }).soPhieu;
  const ck = VW(x, { loai: 'CHUYEN_KHO', ngay: '2026-11-04', kho: 'KHO', khoDen: 'KHO2', lines: [{ maHang: 'DEN', soLuongCT: 2 }] });
  const kk = VW(x, { loai: 'KIEM_KE', ngay: '2026-11-05', kho: 'KHO', lyDo: 'Kiểm kê tháng', lines: [{ maHang: 'DEN', slThucTe: 7 }] });
  return { ...x, pn, px, da, ck, kk };
}

// ---------- D4-3 vai trò Kế toán ----------
test('D4-3 Kế toán: chỉ đọc — mọi lệnh ghi bị chặn, thấy giá vốn / giá nhập / tổng tiền / giá trị kho; Xem & Nhập liệu vẫn không thấy', () => {
  const x = withKT(built()); x.W('price.add', { price: { maHang: 'VO', loai: 'NHAP', maNCC: 'NCC1', gia: 3100000, tuNgay: '2026-11-01' } });
  const writes = QPerm.ACT.QUAN_TRI.filter(a => !/^report\.|^sync\.|^auth\.|^voucher\.(get|list)$|^sx\.get$|^serial\.get$|^feedback\.add$/.test(a));
  assert.ok(writes.length >= 30, 'đủ lệnh ghi');
  for (const a of writes) assert.equal(x.P(a, {}, x.kt).code, 'FORBIDDEN', a);
  for (const a of ['period.lockYear', 'period.reopenYear']) { assert.equal(x.P(a, { nam: 2025 }, x.kt).code, 'FORBIDDEN', a); assert.equal(x.P(a, { nam: 2025 }, x.nv).code, 'FORBIDDEN', a); }
  const d = x.pull(x.kt).data;
  assert.ok(d.items.find(i => i.maHang === 'VO').giaVon > 0, 'giá vốn');
  assert.ok(d.prices.some(p => p.loai === 'NHAP'), 'giá nhập');
  assert.ok(d.vouchers.every(p => 'tongTien' in p), 'tổng tiền phiếu');
  assert.ok(d.stock.some(t => t.kho === '*' && 'giaTri' in t), 'giá trị kho');
  assert.deepEqual([d.users.length, d.logs.length], [0, 0], 'không thấy người dùng / nhật ký');
  const vg = x.W('voucher.get', { soPhieu: x.xs }, x.kt); assert.ok('tongTien' in vg.phieu && 'giaTriKho' in vg.lines[0]);
  const sx = x.W('sx.get', { soLSX: x.so }, x.kt); assert.ok(sx.doDang !== undefined && Array.isArray(sx.chiPhi) && sx.hoSoTu[0].giaThanh > 0, 'giá thành, dở dang');
  assert.ok(x.W('serial.get', { serial: x.tp.serials[0] }, x.kt).giaThanh > 0);
  for (const a of ['report.nxt', 'report.wip', 'report.bh', 'report.giaVon', 'report.soChiTiet']) assert.equal(x.P(a, { from: '2026-11-01', to: '2026-11-30', maHang: 'VO' }, x.kt).ok, true, a);
  // Xem / Nhập liệu: như cũ
  for (const who of [x.nv, x.xem]) {
    const z = x.pull(who).data;
    assert.ok(z.items.every(i => !('giaVon' in i)) && z.prices.every(p => p.loai !== 'NHAP') && z.vouchers.every(p => !('tongTien' in p)) && z.stock.every(t => !('giaTri' in t)));
    for (const a of ['report.nxt', 'report.soChiTiet', 'report.giaVon', 'report.khoaSo']) assert.equal(x.P(a, { from: '2026-11-01', to: '2026-11-30', maHang: 'VO', ngay: '2026-11-30' }, who).code, 'FORBIDDEN', a);
    const v2 = x.W('voucher.get', { soPhieu: x.xs }, who); assert.ok(!('tongTien' in v2.phieu) && !('giaTriKho' in v2.lines[0]));
    assert.equal(x.W('sx.get', { soLSX: x.so }, who).doDang, undefined);
  }
  assert.equal(x.P('user.upsert', { user: { email: 'z@gmail.com', vaiTro: 'KE_TOAN_X', trangThai: 'HOAT_DONG' } }).code, 'VALIDATION');
});

// ---------- D4-2 dataVersion ----------
test('D4-2 lệnh lỗi (nghiệp vụ / chết giữa chừng) không tăng dataVersion; lệnh sau dọn phiếu dở và tăng', () => {
  const x = plant(); x.buy('2026-11-01', 1);
  const v0 = ver(x);
  assert.equal(V(x, { loai: 'XUAT_BAN', ngay: '2026-11-02', kho: 'KHO', maKH: 'TN', maCongTrinh: 'PDG', lines: [{ maHang: 'DEN', soLuongCT: 999 }] }).ok, false);
  assert.equal(ver(x), v0, 'lỗi nghiệp vụ');
  const sh = x.a.sheets.Phieu, orig = sh.appendRow; sh.appendRow = function () { sh.appendRow = orig; throw new Error('mất kết nối giữa chừng'); };
  const r = V(x, { loai: 'XUAT_BAN', ngay: '2026-11-02', kho: 'KHO', maKH: 'TN', maCongTrinh: 'PDG', lines: [{ maHang: 'DEN', soLuongCT: 2 }] });
  assert.equal(r.code, 'INTERNAL'); assert.equal(ver(x), v0, 'chết sau khi ghi dòng phiếu, trước đầu phiếu');
  VW(x, { loai: 'XUAT_BAN', ngay: '2026-11-02', kho: 'KHO', maKH: 'TN', maCongTrinh: 'PDG', lines: [{ maHang: 'DEN', soLuongCT: 1 }] });
  assert.equal(ver(x), v0 + 1);
  assert.ok(sh.d.some(r => r[col('Phieu', 'trangThai')] === 'LOI_GHI'), 'phiếu dở đã dọn');
  assert.equal(tonK(x, 'DEN', 'KHO'), 4);
});

// ---------- D4-4 thẻ kho ----------
test('D4-4 thẻ kho S09: tồn đầu, từng chứng từ, tồn chạy, đảo ghi âm tại ngày hiệu lực; không có tiền; mọi vai trò xem', () => {
  const x = lamps();
  const t = x.W('report.theKho', { maHang: 'DEN', kho: 'KHO', from: '2026-11-01', to: '2026-11-30' }, x.xem);
  assert.equal(t.dauKy, 0);
  assert.deepEqual(t.rows.map(r => [r.soNhap || r.soXuat, r.nhap, r.xuat, r.ton]), [[x.pn, 10, 0, 10], [x.px, 0, 3, 7], [x.da, 0, -3, 10], [x.ck, 0, 2, 8], [x.kk, 0, 1, 7]]);
  assert.equal(t.rows[2].ngay, '2026-11-03', 'đảo: ngày ghi = ngày hiệu lực (ngày phiếu gốc)'); assert.equal(t.rows[2].ngayNX, '2026-11-04');
  assert.equal(t.cuoiKy, tonK(x, 'DEN', 'KHO')); assert.deepEqual([t.tongNhap, t.tongXuat], [10, 3]);
  assert.ok(t.rows.every(r => r.dienGiai), 'có diễn giải');
  assert.doesNotMatch(JSON.stringify(t), /giaTri|donGia|thanhTien/);
  const t2 = x.W('report.theKho', { maHang: 'DEN', kho: 'KHO', from: '2026-11-04', to: '2026-11-30' }, x.nv);
  assert.equal(t2.dauKy, 10); assert.equal(t2.rows.length, 2);
  const k2 = x.W('report.theKho', { maHang: 'DEN', kho: 'KHO2', from: '2026-11-01', to: '2026-11-30' });
  assert.deepEqual(k2.rows.map(r => [r.soNhap, r.nhap, r.ton]), [[x.ck, 2, 2]]);
  assert.equal(x.P('report.theKho', { maHang: 'DEN', kho: 'KHO', from: '2026-11-30', to: '2026-11-01' }).code, 'VALIDATION');
});

// ---------- D4-5 sổ chi tiết ----------
test('D4-5 sổ chi tiết S07: đơn giá, thành tiền, TK đối ứng; tồn cuối khớp N-X-T; chuyển kho không lên sổ', () => {
  const x = lamps();
  const s = x.W('report.soChiTiet', { maHang: 'DEN', from: '2026-11-01', to: '2026-11-30' }, x.kt);
  assert.equal(s.tk, '156'); assert.deepEqual([s.dau.q, s.dau.v], [0, 0]);
  assert.deepEqual(s.rows.map(r => [r.soPhieu, r.tkDu, r.donGia, r.nhapQ, r.nhapV, r.xuatQ, r.xuatV, r.tonQ, r.tonV]), [
    [x.pn, '331', 45000, 10, 450000, 0, 0, 10, 450000],
    [x.px, '632', 45000, 0, 0, 3, 135000, 7, 315000],
    [x.da, '632', 45000, 0, 0, -3, -135000, 10, 450000],
    [x.kk, '1381', 45000, 0, 0, 1, 45000, 9, 405000]]);
  const n = x.W('report.nxt', { from: '2026-11-01', to: '2026-11-30' }, x.kt).rows.find(r => r.maHang === 'DEN');
  assert.deepEqual([s.cuoi.q, s.cuoi.v], [n.cuoiQ, n.cuoiV]);
  assert.deepEqual([s.cong.nhapV, s.cong.xuatV], [n.nhapV, n.xuatV]);
});

// ---------- D4-6 N-X-T theo tài khoản / theo kho ----------
test('D4-6 TK kho theo nhóm (kế thừa nhóm cha; mặc định 155 thành phẩm / 156); N-X-T theo TK và theo kho khớp tổng', () => {
  const x = withKT(built());
  assert.equal(x.P('group.upsert', { group: { maNhom: 'VT', ten: 'Vật tư', tk: '999' } }).code, 'VALIDATION');
  x.W('group.upsert', { group: { maNhom: 'VT', ten: 'Vật tư', tk: '152' } });
  x.W('group.upsert', { group: { maNhom: 'VT-DIEN', ten: 'Vật tư điện', cha: 'VT' } });
  x.W('group.upsert', { group: { maNhom: 'CCDC', ten: 'Công cụ', tk: '153' } });
  x.W('item.upsert', { item: { maHang: 'CONT', ten: 'Contactor', dvt: 'cái', nhom: 'VT-DIEN' } });
  x.W('item.upsert', { item: { maHang: 'PK', ten: 'Phụ kiện', dvt: 'cái', nhom: 'CCDC' } });
  assert.equal(x.pull().data.groups.find(g => g.maNhom === 'VT').tk, '152');
  const r = x.W('report.nxt', { from: '2026-11-01', to: '2026-11-30' }, x.kt), tk = m => r.rows.find(z => z.maHang === m).tk;
  assert.deepEqual([tk('CONT'), tk('PK'), tk('VO'), tk('TU-DKCS-2N')], ['152', '153', '156', '155']);
  for (const f of ['dauV', 'nhapV', 'xuatV', 'cuoiV']) assert.equal(r.theoTk.filter(t => t.tk !== '154').reduce((a, t) => a + t[f], 0), r.rows.reduce((a, z) => a + z[f], 0), f);
  const w = r.theoTk.find(t => t.tk === '154'); assert.ok(w, 'dòng 154 dở dang');
  assert.equal(w.cuoiV, x.W('report.wip', { from: '2026-11-01', to: '2026-11-30' }).rows.reduce((a, z) => a + z.cuoiKy, 0));
  for (const row of r.rows) {
    const ks = r.theoKho.filter(k => k.maHang === row.maHang && k.kho !== 'KHO-LOI');
    assert.equal(Math.round(ks.reduce((a, k) => a + k.cuoiQ, 0) * 1000) / 1000, row.cuoiQ, row.maHang + ' SL');
    assert.equal(ks.reduce((a, k) => a + k.cuoiV, 0), row.cuoiV, row.maHang + ' GT');
  }
});

test('D4-6b setup() nối cột NhomHang.tk vào sheet cũ, dữ liệu cũ giữ nguyên', () => {
  const a = ready(); const nh = a.sheets.NhomHang; nh.d = [['maNhom', 'ten', 'cha'], ['DEN', 'Đèn', '']];
  a.setup(); assert.deepEqual(nh.d[0], ['maNhom', 'ten', 'cha', 'tk']); assert.deepEqual(nh.d[1].slice(0, 2), ['DEN', 'Đèn']);
});

// ---------- D4-7 giá vốn theo khách / công trình ----------
test('D4-7 giá vốn theo khách hàng / công trình = xuất bán + xuất công trình − khách trả (± đảo), khớp N-X-T theo loại', () => {
  const x = withKT(plant());
  x.W('customer.upsert', { isNew: true, customer: { maKH: 'HCM', ten: 'Khách HCM' } }); x.W('project.upsert', { isNew: true, project: { maCongTrinh: 'Q1', ten: 'Đường Q1', maKH: 'HCM' } });
  VW(x, { loai: 'NHAP_MUA', ngay: '2026-11-01', kho: 'KHO', maNCC: 'NCC1', lines: [{ maHang: 'DEN', soLuongCT: 20, gia: 45000 }] }, x.s);
  const px = VW(x, { loai: 'XUAT_BAN', ngay: '2026-11-03', kho: 'KHO', maKH: 'TN', maCongTrinh: 'PDG', lines: [{ maHang: 'DEN', soLuongCT: 3 }] });
  VW(x, { loai: 'XUAT_CONG_TRINH', ngay: '2026-11-04', kho: 'KHO', maKH: 'TN', maCongTrinh: 'PDG', lines: [{ maHang: 'DEN', soLuongCT: 2 }] });
  VW(x, { loai: 'KHACH_TRA', ngay: '2026-11-05', kho: 'KHO', phieuGoc: px, lyDo: 'Trả 1', lines: [{ maHang: 'DEN', soLuongCT: 1, dongGoc: 1 }] });
  const p2 = VW(x, { loai: 'XUAT_BAN', ngay: '2026-11-06', kho: 'KHO', maKH: 'HCM', maCongTrinh: 'Q1', lines: [{ maHang: 'DEN', soLuongCT: 4 }] });
  x.W('voucher.reverse', { phieuGoc: p2, ngay: '2026-11-07', lyDo: 'Huỷ đơn hàng HCM' });
  const g = x.W('report.giaVon', { from: '2026-11-01', to: '2026-11-30' }, x.kt);
  const tn = g.rows.find(r => r.maKH === 'TN' && r.maCongTrinh === 'PDG');
  assert.deepEqual([tn.xuatBan, tn.xuatCT, tn.khachTra, tn.thuan], [135000, 90000, 45000, 180000]);
  const hcm = g.rows.find(r => r.maKH === 'HCM'); assert.deepEqual([hcm.xuatBan, hcm.thuan], [0, 0], 'đảo trong kỳ triệt tiêu');
  const n = x.W('report.nxt', { from: '2026-11-01', to: '2026-11-30' }, x.kt).rows.find(r => r.maHang === 'DEN').theoLoai;
  assert.equal(g.rows.reduce((a, r) => a + r.xuatBan, 0), n.XUAT_BAN.v); assert.equal(g.rows.reduce((a, r) => a + r.khachTra, 0), n.KHACH_TRA.v);
  assert.equal(g.tong.thuan, 180000);
  assert.ok(tn.phieu.length >= 3, 'chi tiết phiếu');
});

// ---------- D4-9 khoá năm ----------
function year() {
  const x = withKT(plant());
  VW(x, { loai: 'NHAP_MUA', ngay: '2025-12-10', kho: 'KHO', maNCC: 'NCC1', lines: [{ maHang: 'DEN', soLuongCT: 10, gia: 45000 }, { maHang: 'VO', soLuongCT: 2, gia: 3200000 }] }, x.s);
  const p1 = VW(x, { loai: 'XUAT_BAN', ngay: '2025-12-11', kho: 'KHO', maKH: 'TN', maCongTrinh: 'PDG', lines: [{ maHang: 'DEN', soLuongCT: 2 }] });
  const d1 = x.W('voucher.reverse', { phieuGoc: p1, ngay: '2025-12-12', lyDo: 'Xuất nhầm mã' }).soPhieu;
  VW(x, { loai: 'XUAT_BAN', ngay: '2026-01-05', kho: 'KHO', maKH: 'TN', maCongTrinh: 'PDG', lines: [{ maHang: 'DEN', soLuongCT: 1 }] });
  return { ...x, p1, d1 };
}
const evs = x => x.a.sheets.LichSuKhoaSo.d.slice(1).map(r => r[col('LichSuKhoaSo', 'loai')]);
test('D4-9 khoá năm: KHOA_NAM + số dư chốt 31/12; gửi lại không ghi 2 lần; chặn lùi khoá về trong năm đã khoá & mở khoá toàn bộ', () => {
  const x = year();
  assert.equal(x.P('period.lockYear', { nam: 2026 }).code, 'VALIDATION', 'năm chưa kết thúc');
  const rq = rid(), r1 = x.a.post({ action: 'period.lockYear', session: x.s, requestId: rq, nam: 2025 });
  assert.equal(r1.ok, true, JSON.stringify(r1));
  const r2 = x.a.post({ action: 'period.lockYear', session: x.s, requestId: rq, nam: 2025 }); assert.equal(r2.ok, true);
  assert.deepEqual(evs(x), ['KHOA_NAM']);
  const c = x.pull().data.config; assert.deepEqual([c.ngayKhoaSo, c.khoaNam], ['2025-12-31', '2025']);
  assert.ok(x.a.sheets.SoDuKhoaSo.d.some(r => r[0] === '2025-12-31' && r[1] === 'DEN' && r[2] === '*' && r[3] === 10), 'DEN 10 (bán 2 đã đảo)');
  assert.equal(V(x, { loai: 'NHAP_MUA', ngay: '2025-12-20', kho: 'KHO', maNCC: 'NCC1', lines: [{ maHang: 'DEN', soLuongCT: 1, gia: 1 }] }, x.s).code, 'PERIOD_LOCKED');
  x.W('period.lock', { ngay: '2026-01-31' });
  assert.equal(x.P('period.lock', { ngay: '2025-11-30', lyDo: 'Sửa hoá đơn tháng 11 theo yêu cầu KTT' }).code, 'PERIOD_LOCKED', 'LUI vào năm đã khoá');
  assert.equal(x.P('period.lock', { ngay: '', lyDo: 'Mở khoá toàn bộ để làm lại' }).ok, false);
  x.W('period.lock', { ngay: '2026-01-10', lyDo: 'Sửa phiếu tháng 1 theo hoá đơn' });
  assert.match(x.P('period.lockYear', { nam: 2025 }).error, /đã khoá/, 'đã khoá năm → báo rõ');
  assert.equal(x.pull().data.config.ngayKhoaSo, '2026-01-10');
});
test('D4-9b khoá năm khi ngày khoá đã qua 31/12: chỉ chốt số dư 31/12, không lùi ngày khoá', () => {
  const x = year(); x.W('period.lock', { ngay: '2026-01-31' });
  x.W('period.lockYear', { nam: 2025 });
  const c = x.pull().data.config; assert.deepEqual([c.ngayKhoaSo, c.khoaNam], ['2026-01-31', '2025']);
  assert.ok(x.a.sheets.SoDuKhoaSo.d.some(r => r[0] === '2025-12-31' && r[1] === 'DEN'));
  assert.deepEqual(evs(x), ['KHOA', 'KHOA_NAM']);
});
test('D4-9c mở lại năm: chỉ QT, lý do ≥ 20 ký tự, gõ đúng năm, chỉ năm khoá gần nhất; ghi MO_NAM; ngày khoá lùi về 31/12 năm trước', () => {
  const x = year(); x.W('period.lockYear', { nam: 2025 });
  const L = 'Điều chỉnh giá vốn theo biên bản kiểm toán 2025';
  assert.equal(x.P('period.reopenYear', { nam: 2025, lyDo: 'ngắn quá', xacNhan: '2025' }).code, 'VALIDATION');
  assert.equal(x.P('period.reopenYear', { nam: 2025, lyDo: L, xacNhan: '2024' }).code, 'VALIDATION', 'xác nhận sai năm');
  assert.equal(x.P('period.reopenYear', { nam: 2024, lyDo: L, xacNhan: '2024' }).code, 'VALIDATION', 'không phải năm khoá gần nhất');
  assert.equal(x.P('period.reopenYear', { nam: 2025, lyDo: L, xacNhan: '2025' }, x.kt).code, 'FORBIDDEN');
  const rq = rid(); assert.equal(x.a.post({ action: 'period.reopenYear', session: x.s, requestId: rq, nam: 2025, lyDo: L, xacNhan: '2025' }).ok, true);
  assert.equal(x.a.post({ action: 'period.reopenYear', session: x.s, requestId: rq, nam: 2025, lyDo: L, xacNhan: '2025' }).ok, true, 'gửi lại');
  assert.deepEqual(evs(x), ['KHOA_NAM', 'MO_NAM']);
  const c = x.pull().data.config; assert.deepEqual([c.ngayKhoaSo, c.khoaNam], ['2024-12-31', '2024'], 'các năm trước vẫn khoá');
  assert.equal(V(x, { loai: 'NHAP_MUA', ngay: '2025-12-20', kho: 'KHO', maNCC: 'NCC1', lines: [{ maHang: 'DEN', soLuongCT: 1, gia: 45000 }] }, x.nv).code, 'PERIOD_LOCKED', 'khoảng mở lại: chỉ QT');
  VW(x, { loai: 'NHAP_MUA', ngay: '2025-12-20', kho: 'KHO', maNCC: 'NCC1', lines: [{ maHang: 'DEN', soLuongCT: 1, gia: 45000 }] }, x.s);
  x.W('period.lockYear', { nam: 2025, lyDo: 'Khoá lại sau điều chỉnh kiểm toán' });
  assert.equal(x.pull().data.config.khoaNam, '2025');
});
test('D4-9d biên bản khoá sổ: lần khoá, số dư theo tài khoản, phiếu đảo trong kỳ khoá; Nhập liệu không xem', () => {
  const x = year(); x.W('period.lockYear', { nam: 2025 });
  const b = x.W('report.khoaSo', { ngay: '2025-12-31' }, x.kt);
  assert.equal(b.lan.loai, 'KHOA_NAM'); assert.ok(b.lan.email && b.lan.thoiGian);
  const t156 = b.theoTk.find(t => t.tk === '156'); assert.equal(t156.giaTri, 10 * 45000 + 2 * 3200000);
  assert.deepEqual(b.daoTrongKy.map(d => [d.soPhieu, d.phieuGoc]), [[x.d1, x.p1]]);
  assert.equal(x.P('report.khoaSo', { ngay: '2025-12-31' }, x.nv).code, 'FORBIDDEN');
  assert.equal(x.P('report.khoaSo', { ngay: '2025-11-30' }, x.kt).code, 'NOT_FOUND', 'ngày chưa khoá');
});
