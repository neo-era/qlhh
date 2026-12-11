/** QLHH — kế toán (đợt 4A, §20): thẻ kho S09, sổ chi tiết S07, giá vốn theo khách / công trình, biên bản khoá sổ, khoá năm / mở lại năm.
 *  Báo cáo CHỈ ĐỌC (không qua write(), không ghi sheet). Lõi: core/acc.js (QAcc). Ghép sau BaoHanh.gs bởi build.sh. */

function period(req) {
  var from = String(req.from || ''), to = String(req.to || '');
  if (!QValidate.isoDate(from) || !QValidate.isoDate(to) || from > to) throw fail('VALIDATION', 'Kỳ báo cáo không hợp lệ', { from: 'YYYY-MM-DD', to: 'YYYY-MM-DD' });
  return { from: from, to: to };
}
/** Bộ dữ liệu kế toán của 1 lệnh đọc: sổ ghi từng dòng (cùng bộ máy N-X-T), TK kho theo mã, tên khách / NCC. */
function accCtx() {
  var o = stockOpts(), all = loadVouchers(null), L = QAcc.ledger(all.vouchers, o);
  var tkOf = QAcc.tkMap(readRO('HangHoa').rows, readRO('NhomHang').rows, readRO('MauSanPham').rows);
  var names = { kh: {}, ncc: {} }; readRO('KhachHang').rows.forEach(function (c) { names.kh[c.maKH] = c.ten; }); readRO('NhaCungCap').rows.forEach(function (c) { names.ncc[c.maNCC] = c.ten; });
  return { o: o, all: all, L: L, tkOf: tkOf, names: names, items: mapBy(readRO('HangHoa').rows, 'maHang') };
}
function itemHead(c, ma) { var it = c.items[ma]; if (!it) throw fail('VALIDATION', 'Không có mã hàng ' + ma, { maHang: 'Chọn mã có sẵn' }); return { maHang: ma, ten: it.ten, dvt: it.dvt, quyCach: it.quyCach || '' }; }
function wrapRead(fn) { return function (u, req) { try { return fn(u, req); } catch (e) { if (e && e.qlhh) return e.qlhh; throw e; } }; }

/** Thẻ kho (Mẫu S09-DNN): 1 mã × 1 kho, chỉ số lượng — mọi vai trò. */
function reportTheKho(u, req) {
  var p = period(req), ma = up(req.maHang), kho = up(req.kho), c = accCtx(), h = itemHead(c, ma);
  if (!c.o.kho.some(function (k) { return k.maKho === kho; })) throw fail('VALIDATION', 'Không có kho ' + kho, { kho: 'Chọn kho' });
  var r = QAcc.theKho(c.L, ma, kho, p.from, p.to, c.names);
  r.rows.forEach(function (x) { delete x.dao; });
  return Object.assign({ from: p.from, to: p.to, kho: kho }, h, r);
}
/** Sổ chi tiết vật liệu, dụng cụ, sản phẩm, hàng hoá (Mẫu S07-DNN): 1 mã, toàn công ty (không gồm kho lỗi). */
function reportSoChiTiet(u, req) {
  var p = period(req), ma = up(req.maHang), c = accCtx(), h = itemHead(c, ma);
  return Object.assign({ from: p.from, to: p.to, tk: c.tkOf(ma) }, h, QAcc.soChiTiet(c.L, ma, p.from, p.to, c.names));
}
/** Giá vốn theo khách hàng / công trình. */
function reportGiaVon(u, req) {
  var p = period(req), c = accCtx(), eff = QStock.effDates(c.all.vouchers, c.o);
  var r = QAcc.giaVon(c.L, p.from, p.to, function (x) { return eff[x.soPhieu]; });
  r.rows.forEach(function (x) { x.tenKH = c.names.kh[x.maKH] || ''; });
  return Object.assign({ from: p.from, to: p.to }, r);
}

// ---------- khoá năm ----------
var LYDO_NAM = 20;
function kind(loai) { return loai === 'KHOA_NAM' ? 'KHOA' : loai === 'MO_NAM' ? 'LUI' : loai; }
/** Đã khoá ĐẾN HẾT năm nào (duyệt vòng 1 B2): khoá năm N = khoá mọi năm ≤ N; mở lại năm N chỉ mở năm N (các năm trước vẫn khoá → khoaNam = N − 1). */
function closedYear() {
  var k = 0;
  readRO('LichSuKhoaSo').rows.slice().sort(function (a, b) { return String(a.thoiGian) < String(b.thoiGian) ? -1 : 1; }).forEach(function (e) {
    var y = Number(String(e.ngayMoi).slice(0, 4));
    if (e.loai === 'KHOA_NAM') k = Math.max(k, y);
    else if (e.loai === 'MO_NAM') { var y0 = String(e.ngayMoi).slice(5) === '12-31' ? y + 1 : y; k = Math.min(k, y0 - 1); }
  });
  return k > 0 ? String(k) : '';
}
function syncKhoaNam() { var k = closedYear(); if (cfg('khoaNam') !== k) setCfg('khoaNam', k); return k; }
function namOf(req) { var nam = String(req.nam === undefined || req.nam === null ? '' : req.nam).trim(); if (!/^\d{4}$/.test(nam) || nam < '2000') throw fail('VALIDATION', 'Năm không hợp lệ', { nam: 'VD 2025' }); return nam; }
/** Khoá năm N (Quản trị): khoá sổ đến 31/12/N theo cơ chế §17; ngày khoá đã qua 31/12/N thì chỉ chốt số dư 31/12/N. Ghi LichSuKhoaSo KHOA_NAM. */
function periodLockYear(u, req, logs) {
  var nam = namOf(req), d = nam + '-12-31', rid = String(req.requestId), lyDo = txt(req.lyDo, 300);
  if (d >= today()) throw fail('VALIDATION', 'Năm ' + nam + ' chưa kết thúc — khoá năm sau ngày 31/12/' + nam, { nam: 'Năm đã qua' });
  var ev = readRO('LichSuKhoaSo').rows.filter(function (e) { return e.requestId === rid; })[0], ky = cfg('khoaNam');
  if (!ev && ky && Number(ky) >= Number(nam)) throw fail('VALIDATION', 'Năm ' + nam + ' đã khoá (đang khoá đến hết năm ' + ky + ') — không cần khoá lại', { nam: 'Đã khoá đến năm ' + ky });
  var old = cfg('ngayKhoaSo'), res = { khoaNam: nam, ngayKhoaSo: old };
  if (old && old >= d) {   // đã khoá quá 31/12/N: chốt số dư tại 31/12/N (kỳ đã khoá — không tính lại, không lùi ngày khoá)
    if (!ev) {
      var lv = lockDiff(old);
      if (lv.length) throw fail('PERIOD_LOCKED', 'Chưa khoá năm được: kỳ đã khoá có ' + lv.length + ' số dư / dòng phiếu khác lúc chốt (sửa tay trên Google Sheet?)', lv.slice(0, 50));
      var b = balancesAt(d);
      if (b.errors.length) throw fail('VALIDATION', 'Chưa khoá năm được: đến 31/12/' + nam + ' còn ' + b.errors.length + ' chỗ tồn/giá trị âm', b.errors.slice(0, 20));
      appendBlock('LichSuKhoaSo', [{ thoiGian: nowIso(), email: u.email, loai: 'KHOA_NAM', ngayCu: old, ngayMoi: d, lyDo: lyDo, soDuLech: 0, requestId: rid, bam: b.bal['#DONG|#'].ghiChu }]);
      snapRows(b, d); res.soDuChot = Object.keys(b.bal).length;
    } else if (!snapshotAt(d)) snapRows(balancesAt(d), d);   // gửi lại sau khi chết giữa chừng
  } else {
    var r = periodLock(u, { ngay: d, lyDo: lyDo, requestId: rid }, logs, { tag: 'KHOA_NAM', quiet: true });
    res.ngayKhoaSo = r.ngayKhoaSo; res.tinhLai = r.tinhLai; res.soDuChot = r.soDuChot; res.daoGoc = r.daoGoc;
  }
  syncKhoaNam(); res.ngayKhoaSo = cfg('ngayKhoaSo');
  if (!ev || !prevLog(req)) logs.push({ action: 'period.lockYear', doiTuong: 'CauHinh', id: 'khoaNam', truoc: { khoaNam: ky, ngayKhoaSo: old }, sau: { khoaNam: nam, ngayKhoaSo: res.ngayKhoaSo, lyDo: lyDo || undefined } });
  return res;
}
function snapRows(b, d) { var t = nowIso(); appendBlock('SoDuKhoaSo', Object.keys(b.bal).sort().map(function (k) { var x = b.bal[k]; return { ngayKhoa: d, maHang: x.maHang, kho: x.kho, soLuong: x.soLuong, giaTri: x.giaTri, thoiGian: t, ghiChu: x.ghiChu || '', tk: x.tk || '' }; })); }
/** Mở lại năm N (Quản trị): chỉ năm khoá gần nhất, lý do ≥ 20 ký tự, gõ lại đúng số năm. Ghi MO_NAM rồi lùi ngày khoá (mặc định 31/12/N−1) như lần lùi khoá §17. */
function periodReopenYear(u, req, logs) {
  var nam = namOf(req), rid = String(req.requestId), lyDo = txt(req.lyDo, 300), ky = cfg('khoaNam');
  var ev = readRO('LichSuKhoaSo').rows.filter(function (e) { return e.requestId === rid; })[0];
  if (ev && ev.loai === 'MO_NAM') {   // gửi lại: làm nốt
    if (cfg('ngayKhoaSo') !== ev.ngayMoi) periodLock(u, { ngay: ev.ngayMoi, lyDo: ev.lyDo, requestId: rid }, logs, { tag: 'MO_NAM', ignoreYear: true, quiet: true });
    syncKhoaNam(); return { ngayKhoaSo: cfg('ngayKhoaSo'), khoaNam: cfg('khoaNam'), lapLai: true };
  }
  if (!ky) throw fail('VALIDATION', 'Chưa có năm nào được khoá', { nam: 'Chưa khoá năm' });
  if (nam !== ky) throw fail('VALIDATION', 'Chỉ mở lại năm khoá gần nhất (' + ky + ')', { nam: 'Năm ' + ky });
  if (lyDo.length < LYDO_NAM) throw fail('VALIDATION', 'Mở lại năm ' + nam + ' phải ghi lý do ít nhất ' + LYDO_NAM + ' ký tự (căn cứ, ai yêu cầu)', { lyDo: 'Ít nhất ' + LYDO_NAM + ' ký tự' });
  if (String(req.xacNhan === undefined || req.xacNhan === null ? '' : req.xacNhan).trim() !== nam) throw fail('VALIDATION', 'Gõ lại đúng số năm ' + nam + ' để xác nhận mở lại năm', { xacNhan: 'Gõ ' + nam });
  var lo = (Number(nam) - 1) + '-12-31', hi = nam + '-12-31', d = String(req.ngay || lo);
  if (!QValidate.isoDate(d) || d < lo || d >= hi) throw fail('VALIDATION', 'Ngày khoá sau khi mở lại phải từ ' + lo + ' đến trước ' + hi, { ngay: 'Trong năm ' + nam });
  var old = cfg('ngayKhoaSo');
  var r = periodLock(u, { ngay: d, lyDo: lyDo, requestId: rid }, logs, { tag: 'MO_NAM', ignoreYear: true, quiet: true });
  var k = syncKhoaNam();
  logs.push({ action: 'period.reopenYear', doiTuong: 'CauHinh', id: 'khoaNam', truoc: { khoaNam: ky, ngayKhoaSo: old }, sau: { khoaNam: k, ngayKhoaSo: d, lyDo: lyDo } });
  return { ngayKhoaSo: r.ngayKhoaSo, khoaNam: k };
}
/** Nhật ký thao tác (300 dòng cuối) + lịch sử khoá sổ — Quản trị & Kế toán, chỉ đọc (duyệt vòng 1 C6). */
function reportNhatKy(u, req) {
  var ls = readRO('LichSuKhoaSo').rows.map(function (e) { var x = strip(e); delete x.requestId; delete x.bam; return x; }).reverse();
  var lg = readTail('NhatKy', 300).rows.map(function (l) { var x = strip(l); delete x.requestId; return x; }).reverse();
  return { khoaSo: ls, logs: lg };
}
/** Biên bản khoá sổ tại ngày khoá d: lần khoá, số dư chốt theo TK, phiếu đảo trong kỳ. */
function reportKhoaSo(u, req) {
  var d = String(req.ngay || ''); if (!QValidate.isoDate(d)) return { ok: false, code: 'VALIDATION', error: 'Ngày khoá không hợp lệ' };
  var sn = snapshotAt(d); if (!sn) return { ok: false, code: 'NOT_FOUND', error: 'Ngày ' + d + ' chưa có số dư chốt (chưa khoá sổ đến ngày này)' };
  var evs = readRO('LichSuKhoaSo').rows.filter(function (e) { return e.ngayMoi === d && ['KHOA', 'KHOA_NAM', 'CHOT', 'LUI', 'MO_NAM'].indexOf(e.loai) >= 0; })
    .sort(function (a, b) { return String(a.thoiGian) < String(b.thoiGian) ? -1 : 1; }), e = evs[evs.length - 1] || {};
  var prev = uniq(readRO('SoDuKhoaSo').rows.map(function (r) { return r.ngayKhoa; }).filter(function (x) { return x && x < d; })).sort().pop() || '';
  var tkOf = QAcc.tkMap(readRO('HangHoa').rows, readRO('NhomHang').rows, readRO('MauSanPham').rows), T = {};
  QAcc.TKS.concat(['154']).forEach(function (k) { T[k] = { tk: k, ten: QAcc.TK_TEN[k], soMa: 0, giaTri: 0 }; });
  Object.keys(sn).forEach(function (k) { var r = sn[k];
    if (r.kho === '*') { var k0 = r.tk || tkOf(r.maHang), t = T[k0] || (T[k0] = { tk: k0, ten: '', soMa: 0, giaTri: 0 }); /* TK lưu lúc khoá; số chốt cũ chưa có cột tk: theo TK hiện tại */ if (Number(r.soLuong) || Number(r.giaTri)) { t.soMa++; t.giaTri += Number(r.giaTri) || 0; } }
    else if (r.kho === '154') { T['154'].soMa++; T['154'].giaTri += Number(r.giaTri) || 0; } });
  var by = mapBy(readRO('Phieu').rows, 'soPhieu');
  var dao = readRO('Phieu').rows.filter(function (h) { return h.loai === 'DAO' && h.trangThai === 'HOAN_TAT' && h.ngay <= d && (!prev || h.ngay > prev); })
    .map(function (h) { var g = by[h.phieuGoc] || {}; return { soPhieu: h.soPhieu, ngay: h.ngay, phieuGoc: h.phieuGoc, loaiGoc: g.loai || '', ngayGoc: g.ngay || '', lyDo: h.lyDo, tongTien: Number(h.tongTien) || 0, hieuLuc: h.hieuLuc }; });
  var sau = daoGoc(d).filter(function (x) { return !prev || x.ngayGoc > prev; });
  var theoTk = ['152', '153', '154', '155', '156'].concat(Object.keys(T).filter(function (k) { return ['152', '153', '154', '155', '156'].indexOf(k) < 0; })).map(function (k) { return T[k]; });
  return { ngay: d, tuNgay: prev ? new Date(Date.parse(prev + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10) : '', lan: { thoiGian: String(e.thoiGian || ''), email: e.email || '', loai: e.loai || '', lyDo: e.lyDo || '', ngayCu: e.ngayCu || '' },
    theoTk: theoTk, tong: theoTk.reduce(function (a, t) { return a + t.giaTri; }, 0), daoTrongKy: dao, daoSauKy: sau, khoaNam: cfg('khoaNam'), maCongTy: congTy() };
}
