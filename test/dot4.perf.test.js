// D4-1 hiệu năng (đợt 4A): 2.000 tủ + phiếu / serial / bảo hành thực tế — "Tính lại tồn" và báo cáo bảo hành phải tuyến tính.
// Ngưỡng trên Node (máy giả lập): mỗi lệnh < 5 s. Số đo in ra để ghi vào §20 (trước/sau).
const test = require('node:test'), assert = require('node:assert');
const { bigPlant } = require('./perf-fixture.js');
const N = Number(process.env.PERF_TU || 2000), LIMIT = Number(process.env.PERF_MS || 5000);
const timed = (x, action, o) => { const t0 = Date.now(), r = x.P(action, o); const ms = Date.now() - t0; assert.equal(r.ok, true, action + ': ' + JSON.stringify(r).slice(0, 500)); return { ms, d: r.data }; };

test(`D4-1 ${N} tủ: stock.rebuild, report.bh, report.nxt, sync.pull nhanh (< ${LIMIT} ms mỗi lệnh)`, { timeout: 600000 }, () => {
  const t0 = Date.now(), x = bigPlant(N), lines = x.a.sheets.ChiTietPhieu.d.length - 1, heads = x.a.sheets.Phieu.d.length - 1;
  console.log(`# dữ liệu: ${N} tủ, ${heads} phiếu, ${lines} dòng phiếu, ${x.a.sheets.LichSuSerial.d.length - 1} lịch sử serial, ${x.a.sheets.PhieuBaoHanh.d.length - 1} phiếu BH (dựng ${Date.now() - t0} ms)`);
  const r1 = timed(x, 'stock.rebuild', {}); console.log(`# stock.rebuild lần 1 (điền giá trị mọi dòng): ${r1.ms} ms, sửa ${r1.d.tinhLai} dòng`);
  assert.deepEqual(r1.d.loiTonAm, []);
  const r2 = timed(x, 'stock.rebuild', {}); console.log(`# stock.rebuild lần 2 (ổn định): ${r2.ms} ms`); assert.equal(r2.d.tinhLai, 0);
  const bh = timed(x, 'report.bh', { from: '2026-01-01', to: '2026-12-10' }); console.log(`# report.bh: ${bh.ms} ms, ${bh.d.rows.length} dòng, tủ còn BH ${bh.d.tuConBH}`);
  assert.equal(bh.d.tuConBH, N); assert.ok(bh.d.rows.length > 0);
  const nxt = timed(x, 'report.nxt', { from: '2026-01-01', to: '2026-12-10' }); console.log(`# report.nxt: ${nxt.ms} ms`);
  const acc = [['report.theKho', { maHang: 'CONT', kho: 'KHO' }], ['report.soChiTiet', { maHang: 'CONT' }], ['report.giaVon', {}], ['report.wip', {}]].map(([a, o]) => { const r = timed(x, a, { from: '2026-01-01', to: '2026-12-10', ...o }); console.log(`# ${a}: ${r.ms} ms`); return [a, r.ms]; });
  const sp = Date.now(); const p = x.a.post({ action: 'sync.pull', session: x.s }); const spm = Date.now() - sp; assert.equal(p.ok, true); console.log(`# sync.pull: ${spm} ms`);
  const v = Date.now(); x.W('voucher.create', { voucher: { loai: 'XUAT_BAN', ngay: '2026-12-10', kho: 'KHO', maKH: 'TN', maCongTrinh: 'PDG', lines: [{ maHang: 'CONT', soLuongCT: 1 }] } }); const vm = Date.now() - v; console.log(`# voucher.create (đường nhanh): ${vm} ms`);
  for (const [n, ms] of [['rebuild1', r1.ms], ['rebuild2', r2.ms], ['report.bh', bh.ms], ['report.nxt', nxt.ms], ['sync.pull', spm], ['voucher.create', vm], ...acc]) assert.ok(ms < LIMIT, n + ' ' + ms + ' ms');
});
