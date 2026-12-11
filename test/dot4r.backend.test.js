// Đợt 4A — duyệt vòng 1: tái hiện phát hiện của chuyên gia kế toán (A1, B1–B4, C1–C6) và kỹ thuật (B1, B2) thành test cố định — viết TRƯỚC khi sửa.
const test = require('node:test'), assert = require('node:assert');
const { rid } = require('./gas-mock.js');
const { plant, built } = require('./sx-fixture.js');
const QStock = require('../core/stock.js'), QAcc = require('../core/acc.js'), QSX = require('../core/sx.js');

const KT = 'ketoan@gmail.com';
function withKT(x) { x.W('user.upsert', { user: { email: KT, hoTen: 'KT', vaiTro: 'KE_TOAN', trangThai: 'HOAT_DONG' } }); x.kt = x.a.login(KT); return x; }
const VW = (x, v, who) => { const r = x.P('voucher.create', { voucher: v }, who || x.s); assert.equal(r.ok, true, JSON.stringify(r)); return r.data.soPhieu; };
const ver = x => x.a.post({ action: 'sync.ver', session: x.s }).data.version;
const cfgv = x => x.pull().data.config;
const H = 'HOAN_TAT', tk156 = () => '156';
// khách trả hàng từ phiếu xuất bảo hành (lõi — phiếu XB chỉ lập được từ phiếu bảo hành)
const VS = [
  { soPhieu: 'PN1', stt: 1, loai: 'NHAP_MUA', ngay: '2026-11-01', kho: 'KHO', maNCC: 'N', trangThai: H, lines: [{ dong: 1, maHang: 'DEN', soLuong: 10, donGia: 100000, thanhTien: 1000000 }] },
  { soPhieu: 'XB1', stt: 2, loai: 'XUAT_BH', ngay: '2026-11-02', kho: 'KHO', maKH: 'TN', maCongTrinh: 'PDG', trangThai: H, lines: [{ dong: 1, maHang: 'DEN', soLuong: 2 }] },
  { soPhieu: 'KT1', stt: 3, loai: 'KHACH_TRA', ngay: '2026-11-03', kho: 'KHO', phieuGoc: 'XB1', trangThai: H, lines: [{ dong: 1, maHang: 'DEN', soLuong: 1, dongGoc: 1 }] },
  { soPhieu: 'XR1', stt: 4, loai: 'XUAT_SUA', ngay: '2026-11-04', kho: 'KHO', maKH: 'TN', maCongTrinh: 'PDG', trangThai: H, lines: [{ dong: 1, maHang: 'DEN', soLuong: 1 }] },
  { soPhieu: 'XH1', stt: 5, loai: 'XUAT_HUY', ngay: '2026-11-05', kho: 'KHO', trangThai: H, lines: [{ dong: 1, maHang: 'DEN', soLuong: 1 }] },
  { soPhieu: 'PX1', stt: 6, loai: 'XUAT_BAN', ngay: '2026-11-06', kho: 'KHO', maKH: 'TN', maCongTrinh: 'PDG', trangThai: H, lines: [{ dong: 1, maHang: 'DEN', soLuong: 2 }] }
];
const O = { kho: [{ maKho: 'KHO', loai: 'THUONG' }] };

test('KT-A1 khách trả từ phiếu xuất bảo hành: không vào giá vốn theo khách; Nợ 15x / Có 6421', () => {
  const L = QAcc.ledger(VS, O), eff = QStock.effDates(VS, O), g = QAcc.giaVon(L, '2026-11-01', '2026-11-30', p => eff[p.soPhieu]);
  const tn = g.rows.find(r => r.maKH === 'TN');
  assert.deepEqual([tn.xuatBan, tn.khachTra, tn.thuan, tn.xuatSua], [200000, 0, 200000, 100000]);
  assert.ok(!tn.phieu.some(p => p.soPhieu === 'KT1'), 'KT từ XB không nằm trong giá vốn theo khách');
  const kt = QAcc.soChiTiet(L, 'DEN', '2026-11-01', '2026-11-30', {}).rows.find(r => r.soPhieu === 'KT1');
  assert.equal(kt.tkDu, '6421');
  assert.deepEqual(QAcc.entries('KHACH_TRA', [{ maHang: 'DEN', giaTriKho: 100000 }], tk156, 1, false, 'XUAT_BH').map(e => [e.no, e.co, e.soTien]), [['156', '6421', 100000]]);
  assert.deepEqual(QAcc.entries('KHACH_TRA', [{ maHang: 'DEN', giaTriKho: 100000 }], tk156, 1, false, 'XUAT_BAN').map(e => [e.no, e.co]), [['156', '632']]);
});

test('KT-B1/C1 bảng Nợ/Có theo TT133 + ghi chú đã chốt: XB Nợ 6421; CS Có 711; NN/CS ghi giảm chi phí BH; XH 1381/811; NK 3381', () => {
  const H2 = QAcc.HT;
  assert.equal(H2.XUAT_BH.no, '6421'); assert.match(H2.XUAT_BH.ghiChu, /352/); assert.doesNotMatch(JSON.stringify(H2), /641[^0-9]/);
  assert.equal(H2.CHUYEN_SUA.co, '711'); assert.match(H2.CHUYEN_SUA.ghiChu, /6421/); assert.match(H2.NHAN_NCC.ghiChu, /6421/);
  assert.match(H2.XUAT_HUY.ghiChu, /1381/); assert.match(H2.XUAT_HUY.ghiChu, /811/); assert.match(H2.NHAP_KHAC.ghiChu, /3381/);
  const L = QAcc.ledger(VS, O); assert.equal(QAcc.soChiTiet(L, 'DEN', '2026-11-01', '2026-11-30', {}).rows.find(r => r.soPhieu === 'XB1').tkDu, '6421');
});

test('KT-C2 trả NCC chênh lệch âm: in Nợ 632 / Có 15x (số dương), không phải Nợ 331 / Có 632 số âm', () => {
  const e = QAcc.entries('TRA_NCC', [{ maHang: 'DEN', giaTriKho: 1000, chenhLechGV: -200 }], tk156, 1, false).map(z => [z.no, z.co, z.soTien]);
  assert.deepEqual(e, [['331', '156', 800], ['632', '156', 200]]);
  assert.deepEqual(QAcc.entries('TRA_NCC', [{ maHang: 'DEN', giaTriKho: 1000, chenhLechGV: 300 }], tk156, 1, false).map(z => [z.no, z.co, z.soTien]), [['331', '156', 1000], ['331', '632', 300]]);
  assert.ok(QAcc.entries('TRA_NCC', [{ maHang: 'DEN', giaTriKho: 1000, chenhLechGV: -200 }], tk156, -1, false).every(z => z.soTien < 0), 'phiếu đảo: ghi âm cả bút toán');
});

test('KT-C5 giá vốn: dòng đối chiếu TK 632 = thuần + xuất sửa + chuyển hàng hỏng + xuất huỷ', () => {
  const L = QAcc.ledger(VS, O), eff = QStock.effDates(VS, O), t = QAcc.giaVon(L, '2026-11-01', '2026-11-30', p => eff[p.soPhieu]).tong;
  assert.equal(t.xuatHuy, 100000); assert.equal(t.chuyenLoi, 0);
  assert.equal(t.tong632, t.thuan + t.xuatSua + t.chuyenLoi + t.xuatHuy);
  assert.equal(t.tong632, 400000);
});

test('KT-B2 N-X-T theo kho: tồn 0 thì giá trị 0, không âm; giá trị kho = SL × BQ cuối kỳ (lệch làm tròn dồn 1 kho)', () => {
  const x = withKT(plant());
  x.W('warehouse.upsert', { isNew: true, warehouse: { maKho: 'KHO2', ten: 'K2', loai: 'THUONG', trangThai: 'HOAT_DONG' } });
  VW(x, { loai: 'NHAP_MUA', ngay: '2026-11-01', kho: 'KHO', maNCC: 'NCC1', lines: [{ maHang: 'DEN', soLuongCT: 10, gia: 100000 }] });
  VW(x, { loai: 'CHUYEN_KHO', ngay: '2026-11-02', kho: 'KHO', khoDen: 'KHO2', lines: [{ maHang: 'DEN', soLuongCT: 10 }] });
  VW(x, { loai: 'NHAP_MUA', ngay: '2026-11-03', kho: 'KHO', maNCC: 'NCC1', lines: [{ maHang: 'DEN', soLuongCT: 10, gia: 200000 }] });
  VW(x, { loai: 'XUAT_BAN', ngay: '2026-11-04', kho: 'KHO2', maKH: 'TN', maCongTrinh: 'PDG', lines: [{ maHang: 'DEN', soLuongCT: 10 }] });
  VW(x, { loai: 'CHUYEN_KHO', ngay: '2026-11-05', kho: 'KHO', khoDen: 'KHO2', lines: [{ maHang: 'DEN', soLuongCT: 3 }] });
  const r = x.W('report.nxt', { from: '2026-11-01', to: '2026-11-30' }, x.kt), k = r.theoKho.filter(z => z.maHang === 'DEN'), it = r.rows.find(z => z.maHang === 'DEN');
  const g = m => k.find(z => z.kho === m);
  assert.deepEqual([g('KHO').cuoiQ, g('KHO2').cuoiQ], [7, 3]);
  assert.equal(g('KHO').cuoiV + g('KHO2').cuoiV, it.cuoiV);
  assert.equal(g('KHO2').cuoiV, Math.round(it.cuoiV * 3 / 10));
  assert.ok(r.theoKho.every(z => z.cuoiV >= 0 && z.dauV >= 0), 'không có giá trị âm');
  for (const z of k) assert.equal(z.dauV + z.nhapV - z.xuatV + (z.dcKho || 0), z.cuoiV, 'đầu + nhập − xuất + điều chỉnh BQ giữa kho = cuối');
  const r2 = x.W('report.nxt', { from: '2026-11-04', to: '2026-11-04' }, x.kt).theoKho.filter(z => z.maHang === 'DEN');
  assert.equal(r2.find(z => z.kho === 'KHO2').cuoiV, 0, 'KHO2 bán hết: giá trị 0');
});

test('KT-B3 biên bản khoá sổ chia TK theo TK lưu lúc khoá (đổi TK nhóm sau khi khoá không đổi biên bản)', () => {
  const x = withKT(plant());
  VW(x, { loai: 'NHAP_MUA', ngay: '2025-12-10', kho: 'KHO', maNCC: 'NCC1', lines: [{ maHang: 'DEN', soLuongCT: 10, gia: 45000 }] });
  x.W('period.lockYear', { nam: 2025 });
  const b1 = x.W('report.khoaSo', { ngay: '2025-12-31' }, x.kt).theoTk.map(t => [t.tk, t.giaTri]);
  x.W('group.upsert', { group: { maNhom: 'VT', ten: 'Vật tư', tk: '152' } });
  x.W('item.upsert', { item: { maHang: 'DEN', ten: 'Đèn', dvt: 'cái', nhom: 'VT' } });
  assert.equal(x.W('report.nxt', { from: '2026-01-01', to: '2026-01-31' }, x.kt).rows.find(r => r.maHang === 'DEN').tk, '152', 'báo cáo kỳ mở theo TK mới');
  const b2 = x.W('report.khoaSo', { ngay: '2025-12-31' }, x.kt).theoTk.map(t => [t.tk, t.giaTri]);
  assert.deepEqual(b2, b1); assert.ok(b1.some(([t, v]) => t === '156' && v === 450000));
  const c = require('../core/schema.js').SHEETS.SoDuKhoaSo.cols; assert.equal(c[c.length - 1], 'tk', 'cột tk nối cuối SoDuKhoaSo');
  assert.ok(x.a.sheets.SoDuKhoaSo.d.some(r => r[1] === 'DEN' && r[2] === '*' && r[c.indexOf('tk')] === '156'));
});

test('KT-B4 dòng TK 154: nhập lại linh kiện và kết chuyển huỷ ghi cột Có (xuất), không trừ cột Nợ', () => {
  const w = [{ soLSX: 'L1', dauKy: 0, xuatLK: 1000, nhapLai: 200, linhKien: 800, cp: { NC_TRUC_TIEP: 300 }, kcHuy: -1100, nhapTP: 0, cuoiKy: 0 }];
  const t = QAcc.nxtTk([], tk156, w).find(z => z.tk === '154');
  assert.deepEqual([t.dauV, t.nhapV, t.xuatV, t.cuoiV], [0, 1300, 1300, 0]);
  const x = built(), r = x.W('report.wip', { from: '2026-11-01', to: '2026-11-30' }).rows[0];
  assert.ok(r.xuatLK > 0 && r.nhapLai === 0 && r.linhKien === r.xuatLK - r.nhapLai, JSON.stringify(r));
});

test('KT-C6 Kế toán xem nhật ký và lịch sử khoá sổ (chỉ đọc); Nhập liệu không', () => {
  const x = withKT(plant()); x.buy('2025-11-01', 1); x.W('period.lockYear', { nam: 2025 });
  const n = x.W('report.nhatKy', {}, x.kt);
  assert.ok(n.khoaSo.some(e => e.loai === 'KHOA_NAM') && n.logs.some(l => l.action === 'period.lockYear'));
  assert.ok(n.logs.every(l => !/"gia":/.test(l.sau || '')), 'nhật ký giá nhập không lộ số tiền');
  assert.equal(x.P('report.nhatKy', {}, x.nv).code, 'FORBIDDEN');
});

test('KTH-B1 lệnh chết sau khi đã ghi bền ngoài phiếu (ngày khoá) vẫn tăng dataVersion; gửi lại khoá năm làm nốt', () => {
  const x = plant(); x.buy('2025-11-01', 1);
  const v0 = ver(x), sh = x.a.sheets.CauHinh, orig = sh.appendRow;
  sh.appendRow = function (r) { if (String(r[0]) === 'khoaNam') { sh.appendRow = orig; throw new Error('timeout'); } return orig.call(this, r); };
  const id = rid(), r = x.a.post({ action: 'period.lockYear', session: x.s, requestId: id, nam: 2025 });
  sh.appendRow = orig;
  assert.equal(r.code, 'INTERNAL'); assert.ok(ver(x) > v0, 'đã đổi ngày khoá → máy khách phải tải lại');
  assert.equal(x.a.post({ action: 'period.lockYear', session: x.s, requestId: id, nam: 2025 }).ok, true);
  assert.deepEqual([cfgv(x).ngayKhoaSo, cfgv(x).khoaNam], ['2025-12-31', '2025']);
  assert.equal(x.a.sheets.LichSuKhoaSo.d.length - 1, 1, 'không ghi lịch sử 2 lần');
});

test('KTH-B2 mở lại năm N vẫn giữ khoá các năm trước (khoaNam = N−1); khoá năm đã nằm trong kỳ khoá → báo rõ', () => {
  const x = withKT(plant()); x.buy('2025-11-01', 1);
  x.W('period.lockYear', { nam: 2025 });
  const lk = x.P('period.lockYear', { nam: 2024 }); assert.equal(lk.code, 'VALIDATION'); assert.match(lk.error, /đã khoá/);
  x.W('period.reopenYear', { nam: 2025, lyDo: 'Điều chỉnh theo kiểm toán độc lập 2025', xacNhan: '2025' });
  assert.equal(cfgv(x).khoaNam, '2024');
  assert.equal(x.P('period.lock', { ngay: '2024-06-30', lyDo: 'Lùi về năm 2024 để sửa' }).code, 'PERIOD_LOCKED');
  x.W('period.lockYear', { nam: 2025 }); assert.equal(cfgv(x).khoaNam, '2025');
});
