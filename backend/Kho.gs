/** QLHH — máy chủ đợt ②: kho, khách hàng, công trình, quy đổi ĐVT, phiếu kho, phiếu đảo, khoá sổ, tính lại tồn, báo cáo N-X-T.
 *  Dùng lõi đã test: core/stock.js (QStock), core/serial.js (QSerial). Ghép sau Code.gs bởi build.sh. */

// ---------- cấu hình & đọc ----------
function cfg(k) { var r = readRO('CauHinh').rows.filter(function (x) { return x.key === k; })[0]; return r ? String(r.value) : ''; }   // đọc qua bộ đệm
function setCfg(k, v) { var r = findByKey('CauHinh', k); putRow('CauHinh', { key: k, value: String(v) }, r && r._row); COMMITTED = true; }
function stockOpts() {
  var kho = readTable('Kho').rows;
  return { khoLoi: kho.filter(function (k) { return k.loai === 'HANG_LOI'; }).map(function (k) { return k.maKho; }), ngayKhoaSo: cfg('ngayKhoaSo'), kho: kho, lsx: lsxOpts() };
}
/** Lệnh SX cho bộ máy sổ kho: số tủ + chi phí khác theo ngày (giá thành nhập TP tính từ đây). */
function lsxOpts() {
  var o = {}; readTable('LenhSX').rows.forEach(function (l) { o[l.soLSX] = { n: Number(l.soLuong) || 0, chiPhi: [] }; });
  readTable('ChiPhiLSX').rows.forEach(function (c) { if (o[c.soLSX]) o[c.soLSX].chiPhi.push({ ngay: c.ngay, soTien: Number(c.soTien) || 0, loai: c.loai }); });
  return o;
}
function mapBy(rows, k) { var m = {}; rows.forEach(function (r) { m[r[k]] = r; }); return m; }
function pad(n, w) { n = String(n); while (n.length < w) n = '0' + n; return n; }
function parseSerials(v) { if (!v) return []; try { var a = JSON.parse(v); return Array.isArray(a) ? a : []; } catch (e) { return []; } }

function readTon() {
  var t = readTable('TonKho').rows, ton = {};
  t.forEach(function (r) {
    var m = ton[r.maHang] || (ton[r.maHang] = { pool: { q: 0, v: 0 }, kho: {}, last: null });
    if (r.kho === '*') { m.pool = { q: Number(r.soLuong) || 0, v: Number(r.giaTri) || 0 }; if (r.ngayCuoi) m.last = { ngay: r.ngayCuoi, stt: Number(r.sttCuoi) || 0 }; }
    else m.kho[r.kho] = Number(r.soLuong) || 0;
  });
  return ton;
}
/** Ghi lại TonKho cho các mã `mas` (dòng '*' = tổng giá vốn toàn công ty, mỗi kho 1 dòng số lượng). Ghi 1 khối setValues. */
function writeTon(ton, mas) {
  var s = sheet('TonKho'), cols = QSchema.SHEETS.TonKho.cols, cur = readTable('TonKho').rows, idx = {}, rows = cur.map(function (r) { idx[r.maHang + '|' + r.kho] = r; return r; });
  guardTable('TonKho');
  mas.forEach(function (m) {
    var t = ton[m] || { pool: { q: 0, v: 0 }, kho: {}, last: null };
    var set = function (k, o) { var x = idx[m + '|' + k]; if (!x) { x = { maHang: m, kho: k }; idx[m + '|' + k] = x; rows.push(x); } for (var f in o) x[f] = o[f]; };
    set('*', { soLuong: t.pool.q, giaTri: t.pool.v, ngayCuoi: t.last ? t.last.ngay : '', sttCuoi: t.last ? t.last.stt : '' });
    Object.keys(idx).forEach(function (key) { if (key.indexOf(m + '|') === 0 && key !== m + '|*' && !(key.slice(m.length + 1) in t.kho)) idx[key].soLuong = 0; });
    Object.keys(t.kho).forEach(function (k) { set(k, { soLuong: t.kho[k], giaTri: '' }); });
  });
  // ghi đúng vị trí từng dòng (dòng trống xen giữa giữ trống), dòng mới nối sau dòng cuối
  var top = Math.max(1, s.getLastRow()), byRow = {}; rows.forEach(function (r) { if (!r._row) r._row = ++top; byRow[r._row] = r; });
  if (rows.length) { var vals = []; for (var i = 2; i <= top; i++) vals.push(byRow[i] ? QSchema.toRow('TonKho', byRow[i]) : cols.map(function () { return ''; })); s.getRange(2, 1, vals.length, cols.length).setValues(vals); }
  dirty('TonKho'); mark('write TonKho');
  writeThrough('TonKho', rows.map(function (r) { var o = {}; cols.forEach(function (c) { o[c] = r[c] === undefined ? '' : r[c]; }); o._row = r._row; return o; }));
  VERIFIED.TonKho = true;
}
/** Đọc phiếu HOÀN TẤT có dòng thuộc `mas` (chỉ giữ các dòng của `mas` → tính lại riêng các mã đó). mas=null → tất cả. */
function loadVouchers(mas, lsxs) {   // lsxs: lệnh SX của phiếu sắp ghi (chưa có trên sheet) → mở bao đóng từ đó
  var heads = readTable('Phieu').rows, lines = readTable('ChiTietPhieu').rows, by = {}, rowOf = {}, want = null;
  heads.forEach(function (h) { h.lines = []; by[h.soPhieu] = h; });
  if (mas) {   // bao đóng theo lệnh SX: giá thành tủ phụ thuộc MỌI linh kiện của lệnh → mã nào chạm lệnh thì kéo cả lệnh (và các mã của nó)
    want = {}; mas.forEach(function (m) { want[m] = 1; });
    var maL = {}, lM = {}, seen = {}, q = mas.slice();
    (lsxs || []).forEach(function (x) { maL['\u0000' + x] = mk(x, 1); q.push('\u0000' + x); });
    lines.forEach(function (l) { var h = by[l.soPhieu]; if (!h || !h.soLSX) return; (maL[l.maHang] = maL[l.maHang] || {})[h.soLSX] = 1; (lM[h.soLSX] = lM[h.soLSX] || {})[l.maHang] = 1; });
    while (q.length) { var m = q.pop(); Object.keys(maL[m] || {}).forEach(function (x) { if (seen[x]) return; seen[x] = 1; Object.keys(lM[x] || {}).forEach(function (m2) { if (!want[m2]) { want[m2] = 1; q.push(m2); } }); }); }
  }
  lines.forEach(function (l) {
    var h = by[l.soPhieu]; if (!h) return;
    rowOf[l.soPhieu + '#' + l.dong] = l._row;
    if (want && !want[l.maHang]) return;
    l.serials = parseSerials(l.serials); h.lines.push(l);
  });
  var out = heads.filter(function (h) {
    if (h.loai === 'DAO') { var g = by[h.phieuGoc]; return g && (!want || g.lines.length); }
    return !want || h.lines.length;
  });
  return { vouchers: out, rowOf: rowOf, by: by, mas: want ? Object.keys(want) : null };
}
function loadVoucher(so) {
  var h = findByKey('Phieu', so); if (!h) return null;
  h.lines = readTable('ChiTietPhieu').rows.filter(function (l) { return l.soPhieu === so; }).map(function (l) { l.serials = parseSerials(l.serials); l.serialsDoi = parseSerials(l.serialsDoi); return l; });
  return h;
}
function engineMsg(r) {
  var e = (r.errors || [])[0] || {};
  if (e.code === 'NEG') return (r.code === 'NEGATIVE_STOCK_LATER' ? 'Phiếu làm tồn âm về sau: ' : 'Không đủ tồn: ') + 'mã ' + e.maHang + ' tại kho ' + e.kho + ' ngày ' + e.ngay + ' còn ' + e.ton;
  return (e.dong ? 'Dòng ' + e.dong + ': ' : '') + (e.msg || 'Phiếu không hợp lệ');
}

// ---------- ghi phiếu (dùng chung tạo & đảo) ----------
var CT_COL = QSchema.SHEETS.ChiTietPhieu.cols.indexOf('giaTriKho') + 1, CL_COL = QSchema.SHEETS.ChiTietPhieu.cols.indexOf('chenhLechGV') + 1, TT_COL = QSchema.SHEETS.Phieu.cols.indexOf('tongTien') + 1;
function appendBlock(n, objs) {
  if (!objs.length) return;
  var s = sheet(n), cols = QSchema.SHEETS[n].cols;
  if (objs.length === 1) s.appendRow(QSchema.toRow(n, objs[0]));   // 1 dòng: 1 lệnh gọi (không cần getLastRow)
  else s.getRange(s.getLastRow() + 1, 1, objs.length, cols.length).setValues(objs.map(function (o) { return QSchema.toRow(n, o); }));
  dirty(n); mark('append ' + n);
}
function applySerials(changes, so) {
  if (!changes.length) return;
  var t = nowIso(), cur = mapBy(readTable('Serial').rows, 'key'), add = [], upd = [];
  appendBlock('LichSuSerial', changes.map(function (c) { return { soPhieu: so, key: c.key, maHang: c.maHang, from: c.from || '', to: c.to, khoTu: c.khoTu || '', khoDen: c.kho || '', thoiGian: t }; }));
  changes.forEach(function (c) {
    var rec = { key: c.key, hang: c.hang, serial: c.serial, maHang: c.maHang, trangThai: c.to, kho: c.kho || '', capNhat: t };
    if (cur[c.key]) { rec._row = cur[c.key]._row; upd.push(rec); } else add.push(rec);
  });
  putMany('Serial', upd);   // đợt 4A: ghi theo khối thay cho 1 lệnh mỗi serial
  appendBlock('Serial', add); dirty('Serial');
}
function applyChanges(changes, rowOf, mas) {
  var n = 0, want = mapBy(mas.map(function (m) { return { m: m }; }), 'm'), sos = {}, gt = {}, cl = {};
  changes.forEach(function (c) { if (!want[c.maHang]) return; var row = rowOf[c.soPhieu + '#' + c.dong]; if (row) { gt[row] = c.new; cl[row] = c.adj || ''; n++; sos[c.soPhieu] = 1; } });
  if (n) { patchCol('ChiTietPhieu', CT_COL, gt, 'giaTriKho'); patchCol('ChiTietPhieu', CL_COL, cl, 'chenhLechGV'); refreshTotals(Object.keys(sos)); }   // tổng tiền đầu phiếu theo giá vốn mới
  return n;
}
/** Ghi 1 cột cho nhiều dòng theo khối (đợt 4A — trước đây 1 lệnh setValues mỗi ô): gom các dòng gần nhau (cách ≤ 200 dòng) thành 1 khối,
 *  đọc cột hiện tại của khối rồi thay các ô cần đổi → mỗi khối 1 lần đọc + 1 lần ghi, ô không đổi giữ nguyên giá trị đang có trên sheet. */
function patchCol(n, col, byRow, field) {   // field: cập nhật luôn bảng trong bộ nhớ của lệnh (khỏi đọc lại cả sheet; chỉ cho bảng KHÔNG có bộ đệm giữa các lệnh)
  var rows = Object.keys(byRow).map(Number).sort(function (a, b) { return a - b; }); if (!rows.length) return;
  var s = sheet(n), i = 0;
  while (i < rows.length) {
    var lo = rows[i], hi = lo; while (i + 1 < rows.length && rows[i + 1] - hi <= 200) hi = rows[++i]; i++;
    var r = s.getRange(lo, col, hi - lo + 1, 1), v = r.getValues();
    for (var k = lo; k <= hi; k++) if (k in byRow) v[k - lo][0] = byRow[k] === undefined || byRow[k] === null ? '' : byRow[k];
    r.setValues(v);
  }
  if (field && !cachedT(n)) { WROTE = true; Object.keys(MEMO).forEach(function (k) { if (k.indexOf(n + '#') === 0) delete MEMO[k]; });
    if (MEMO[n]) MEMO[n].rows.forEach(function (o) { if (o._row in byRow) o[field] = byRow[o._row] === null || byRow[o._row] === undefined ? '' : byRow[o._row]; }); }
  else dirty(n);
  mark('patch ' + n);
}
/** Tổng tiền đầu phiếu = Σ thành tiền (phiếu có đơn giá) hoặc Σ (giá trị kho + chênh lệch GV) — tính lại sau khi giá vốn dòng đổi. sos=null → mọi phiếu. */
function refreshTotals(sos) {
  var want = sos ? mapBy(sos.map(function (x) { return { s: x }; }), 's') : null; if (want && !sos.length) return 0;
  var sum = {}, n = 0, tt = {};
  readRO('ChiTietPhieu').rows.forEach(function (l) { if (want && !want[l.soPhieu]) return; (sum[l.soPhieu] = sum[l.soPhieu] || []).push(l); });
  readRO('Phieu').rows.forEach(function (h) {
    if (want && !want[h.soPhieu]) return; var L = sum[h.soPhieu]; if (!L || h.trangThai !== 'HOAN_TAT') return;   // đầu phiếu bỏ số giữ tổng 0
    var priced = QStock.TYPES[h.loai] && QStock.TYPES[h.loai].cost === 'PRICE';
    var t = L.reduce(function (a, l) { return a + (priced ? Number(l.thanhTien) || 0 : (Number(l.giaTriKho) || 0) + (Number(l.chenhLechGV) || 0)); }, 0);
    if (t !== Number(h.tongTien)) { tt[h._row] = t; n++; }
  });
  if (n) patchCol('Phieu', TT_COL, tt, 'tongTien');
  return n;
}
function updateCost(ton, mas) {
  var tb = readTable('HangHoa'), items = tb.rows, s = sheet('HangHoa'), cols = QSchema.SHEETS.HangHoa.cols, ch = false, inM = {}; mas.forEach(function (m) { inM[m] = 1; });
  if (items.some(function (it) { var t = inM[it.maHang] && ton[it.maHang]; return t && t.pool.q > 0 && Math.round(t.pool.v / t.pool.q) !== it.giaVon; })) guardTable('HangHoa');
  items.forEach(function (it) {
    if (!inM[it.maHang]) return; var t = ton[it.maHang]; if (!t) return;
    var g = t.pool.q > 0 ? Math.round(t.pool.v / t.pool.q) : it.giaVon;
    if (g !== it.giaVon) { var x = strip(it); x.giaVon = g; s.getRange(it._row, 1, 1, cols.length).setValues([QSchema.toRow('HangHoa', x)]); it.giaVon = g; ch = true; }
  });
  if (ch) { dirty('HangHoa'); if (!tb.warnings.length) { writeThrough('HangHoa', items); VERIFIED.HangHoa = true; } }
}
function setVoucherState(so, st, extra, known) {   // known = {row, obj}: phiếu vừa ghi, khỏi tìm lại
  var h = known ? Object.assign({ _row: known.row }, known.obj) : findByKey('Phieu', so); if (!h) return; var x = strip(h); x.trangThai = st; for (var k in (extra || {})) x[k] = extra[k];
  delete x.lines; putRow('Phieu', x, h._row);
}
/* Phiếu đang ghi dở: đánh dấu BỀN trong ScriptProperties ('pend:<số phiếu>') để lệnh sau biết có phiếu mồ côi mà KHÔNG phải quét sheet Phieu mỗi lần.
   (Không dùng CacheService: bộ đệm có thể bị đẩy ra bất cứ lúc nào.) Mỗi lệnh ghi đã đọc toàn bộ ScriptProperties 1 lần (vers()) → tra không tốn thêm.
   info = {loai, phieuGoc, mas}: đủ để dọn phiếu mồ côi khi đầu phiếu CHƯA kịp ghi (đầu phiếu ghi cuối cùng, 1 lần, trạng thái HOAN_TAT). */
function markPending(so, info) {
  var v = JSON.stringify(info || {}); if (v.length > 8000) v = JSON.stringify({ loai: info.loai, phieuGoc: info.phieuGoc });   // giới hạn 9 KB/giá trị; mã hàng đọc lại từ dòng phiếu
  props().setProperty('pend:' + so, v); vers()['pend:' + so] = v; OPEN[so] = 1;
}
function clearPending(so) { props().deleteProperty('pend:' + so); if (VERS) delete VERS['pend:' + so]; delete OPEN[so]; COMMITTED = true; }   // xoá dấu = 1 phiếu đã ghi TRỌN (hoặc phiếu dở đã dọn xong) → lệnh lỗi sau đó vẫn tăng dataVersion
function pendingList() { return Object.keys(vers()).filter(function (k) { return k.indexOf('pend:') === 0; }).map(function (k) { return k.slice(5); }); }
function pendingInfo(so) { try { return JSON.parse(vers()['pend:' + so] || '{}'); } catch (e) { return {}; } }

/** Đầu lệnh ghi: phiếu NHAP_DO còn lại chắc chắn mồ côi (đang giữ khoá) → đánh dấu LOI_GHI, trả serial, tính lại tồn các mã của nó. */
function revertSerials(so) {
  var hist = readTable('LichSuSerial').rows.filter(function (h) { return h.soPhieu === so; }); if (!hist.length) return;
  var cur = mapBy(readTable('Serial').rows, 'key'), ss = sheet('Serial'), cols = QSchema.SHEETS.Serial.cols;
  hist.reverse().forEach(function (h) { var c = cur[h.key]; if (!c) return; var x = strip(c); x.trangThai = h.from || 'HUY'; x.kho = h.from ? h.khoTu : ''; x.capNhat = nowIso(); ss.getRange(c._row, 1, 1, cols.length).setValues([QSchema.toRow('Serial', x)]); });
  dirty('Serial');
}
function cleanupOrphans(logs, full) {
  var pend = pendingList();
  if (!pend.length && !full) { mark('orphans none'); return; }
  pend.forEach(function (so) { try { cleanOne(so, logs); } catch (e) {   // 1 dấu dọn lỗi không được chặn mọi lệnh ghi khác
      if (e && e.qlhh && e.qlhh.code === 'STALE') throw e;
      logs.push({ action: 'voucher.orphanLoi', doiTuong: 'Phieu', id: so, truoc: null, sau: { loi: String(e && (e.qlhh ? e.qlhh.error : e.message) || e).slice(0, 300) } }); } });
  cleanupFull(logs, full);
}
function cleanOne(so, logs) {
  {
    var info = pendingInfo(so);
    if (info.loai === 'CHI_PHI') {   // ghi chi phí lệnh SX dở: đã tính lại giá thành nhưng chưa có dòng chi phí → tính lại về như cũ
      if (!readTable('ChiPhiLSX').rows.some(function (c) { return c.requestId === info.rid; })) { var mx = lsxMas(info.soLSX); if (mx.length) rebuildFor(mx);
        logs.push({ action: 'lsx.chiPhi.orphan', doiTuong: 'ChiPhiLSX', id: info.soLSX, truoc: { requestId: info.rid }, sau: { tinhLaiVe: 'chưa có chi phí' } }); }
      clearPending(so); return;
    }
    var h = findByKey('Phieu', so);
    if (h && h.trangThai === 'HOAN_TAT') { clearPending(so); return; }   // chết sau khi ghi đầu phiếu: phiếu đã đủ
    if (h) setVoucherState(so, 'LOI_GHI');
    else appendBlock('Phieu', [{ soPhieu: so, stt: '', loai: info.loai || '', ngay: info.ngay || today(), kho: info.kho || '', khoDen: '', maNCC: '', maKH: '', maCongTrinh: '', phieuGoc: info.phieuGoc || '', daDao: false, trangThai: 'LOI_GHI',
      nguoiGiaoNhan: '', lyDo: 'Lỗi ghi hệ thống — bỏ số (lệnh ghi dở đã được dọn)', soCTGoc: '', ngayCTGoc: '', tongTien: 0, ghiChu: '', nguoiTao: info.email || '', thoiGian: nowIso(), requestId: info.rid || '', hieuLuc: '', soLSX: '' }]);   // đầu phiếu "bỏ số": số phiếu nhảy có giải thích; quét đầy đủ không coi là mồ côi nữa
    revertSerials(so);
    if (info.loai === 'NHAP_TP') cabinetsVoid(so);   // hồ sơ tủ của phiếu nhập TP dở dang
    if (info.loai === 'KHACH_TRA' && typeof cabReturnUndo === 'function') cabReturnUndo(so);   // tủ khách trả ghi dở: khôi phục KCS, PXX, phiếu BH
    var mas = (info.mas || []).concat(readTable('ChiTietPhieu').rows.filter(function (l) { return l.soPhieu === so; }).map(function (l) { return l.maHang; }));
    if (info.loai === 'DAO' && info.phieuGoc) { var g = loadVoucher(info.phieuGoc); if (g) { mas = mas.concat(g.lines.map(function (l) { return l.maHang; })); if (g.daDao) setVoucherState(g.soPhieu, g.trangThai, { daDao: false }); } }
    if (mas.length) rebuildFor(uniq(mas));   // dòng phiếu không có đầu phiếu bị bỏ qua khi tính → TonKho, giá vốn về đúng
    clearPending(so); CLEANED = true;
    logs.push({ action: 'voucher.orphan', doiTuong: 'Phieu', id: so, truoc: { trangThai: h ? h.trangThai : 'CHUA_GHI_DAU_PHIEU' }, sau: { trangThai: 'LOI_GHI' } });
  }
}
function cleanupFull(logs, full) {
  if (full) {   // bộ đệm "đang ghi" mất: dòng phiếu / lịch sử serial / hồ sơ tủ không có đầu phiếu = phiếu ghi dở → trả serial, huỷ hồ sơ tủ
    var hd = {}; readTable('Phieu').rows.forEach(function (p) { hd[p.soPhieu] = 1; });
    var orf = uniq(readTable('ChiTietPhieu').rows.map(function (l) { return l.soPhieu; }).concat(readTable('LichSuSerial').rows.map(function (l) { return l.soPhieu; }), readTable('HoSoTu').rows.filter(function (c) { return c.trangThai !== 'HUY'; }).map(function (c) { return c.soPhieuNhap; })).filter(function (so) { return so && !hd[so]; }));
    var lsAll = readTable('LichSuSerial').rows, lastOf = {}; lsAll.forEach(function (h, i) { lastOf[h.key] = i; });
    var bySo = {}; lsAll.forEach(function (h, i) { (bySo[h.soPhieu] = bySo[h.soPhieu] || []).push(i); });
    orf.forEach(function (so) {
      var sk = mapBy(readTable('Serial').rows, 'key'), ss = sheet('Serial'), scol = QSchema.SHEETS.Serial.cols, rv = false;
      (bySo[so] || []).forEach(function (i) { var h = lsAll[i]; if (lastOf[h.key] !== i) return;   // chỉ khi phiếu dở là lần dịch chuyển CUỐI của serial (không có phiếu nào dùng lại serial sau nó)
        var c = sk[h.key]; if (!c || c.trangThai !== h.to) return;
        var x = strip(c); x.trangThai = h.from || 'HUY'; x.kho = h.from ? h.khoTu : ''; x.capNhat = nowIso(); ss.getRange(c._row, 1, 1, scol.length).setValues([QSchema.toRow('Serial', x)]); rv = true; });
      if (rv) dirty('Serial');
      if (cabinetsVoid(so) || rv) logs.push({ action: 'voucher.orphan', doiTuong: 'Phieu', id: so, truoc: { trangThai: 'KHONG_DAU_PHIEU' }, sau: { trangThai: 'DA_DON' } });
    });
  }
  if (full) readTail('Phieu', 300).rows.filter(function (p) { return p.trangThai === 'NHAP_DO'; }).forEach(function (p) {   // phiếu dở dang kiểu cũ / bộ đệm mất
    setVoucherState(p.soPhieu, 'LOI_GHI'); revertSerials(p.soPhieu);
    logs.push({ action: 'voucher.orphan', doiTuong: 'Phieu', id: p.soPhieu, truoc: { trangThai: 'NHAP_DO' }, sau: { trangThai: 'LOI_GHI' } });
  });
}
function uniq(a) { var s = {}; return a.filter(function (x) { if (s[x]) return false; s[x] = 1; return true; }); }
function rebuildFor(mas) {
  var o = stockOpts(), all = loadVouchers(mas), r = QStock.replay(all.vouchers, o), changes = [], locked = []; mas = all.mas;
  all.vouchers.forEach(function (p) { if (p.loai === 'DAO' || p.trangThai !== 'HOAN_TAT') return; p.lines.forEach(function (l) {
    var nv = r.lines[p.soPhieu + '#' + l.dong], na = r.adj[p.soPhieu + '#' + l.dong] || 0; if (nv === undefined || (Number(l.giaTriKho) === nv && (Number(l.chenhLechGV) || 0) === na)) return;
    if (o.ngayKhoaSo && p.ngay <= o.ngayKhoaSo) locked.push({ soPhieu: p.soPhieu, dong: l.dong, cu: l.giaTriKho, moi: nv });   // kỳ đã khoá: chỉ báo, không ghi
    else changes.push({ soPhieu: p.soPhieu, dong: l.dong, maHang: l.maHang, new: nv, adj: na });
  }); });
  var n = applyChanges(changes, all.rowOf, mas); syncKcHuy(r.lsx);
  writeTon(r.ton, mas); updateCost(r.ton, mas);
  refreshTotals(all.vouchers.filter(function (p) { return !(o.ngayKhoaSo && p.ngay <= o.ngayKhoaSo); }).map(function (p) { return p.soPhieu; }));   // sửa cả tổng tiền bị sửa tay (trừ kỳ đã khoá)
  return { changes: n, errors: r.errors, lechKyKhoa: locked };
}

// ---------- lập phiếu ----------
var SX_ONLY = ['NHAP_TP', 'NHAP_LAI_SX', 'XUAT_SX'], GOC_OK = ['KHACH_TRA', 'TRA_NCC', 'NHAN_NCC', 'TRA_KHACH_SUA'];
var SERIAL_RE = /^[A-Z0-9][A-Z0-9._\/\-]{0,59}$/;
/** Phiếu đã HOÀN TẤT với cùng requestId của cùng người (lỗi xảy ra sau khi ghi phiếu, trước khi ghi Request) → trả lại kết quả cũ. */
function doneByRequest(id, email) {   // ghi ở cache NGAY khi phiếu HOÀN TẤT (trước NhatKy/Request) — tra O(1), không quét sheet
  var v = CacheService.getScriptCache().get('done:' + email + ':' + id); if (!v) return null;
  var r = JSON.parse(v); r.lapLai = true; r.tinhLai = 0; return r;
}
/** Đầu phiếu đã ghi với requestId này (lệnh trước chết SAU khi ghi đầu phiếu, kết quả chưa kịp lưu). Phiếu ghi gần đây → 300 dòng cuối là đủ. */
function headByReq(req, email, dao) {
  var id = String(req.requestId);
  return readTail('Phieu', 300).rows.filter(function (h) { return h.requestId === id && String(h.nguoiTao).toLowerCase() === String(email).toLowerCase() && h.trangThai === 'HOAN_TAT' && (dao ? h.loai === 'DAO' : h.loai !== 'DAO'); })[0] || null;
}
/** Gửi lại sau khi phiếu đã ghi đủ: làm lại các bước SAU đầu phiếu (đều làm lại được an toàn) rồi trả kết quả cũ. */
function voucherReplay(h, logs, act) {
  var ks = uniq(readTable('LichSuSerial').rows.filter(function (x) { return x.soPhieu === h.soPhieu; }).map(function (x) { return x.key; }));
  if (act === 'voucher.reverse') { var g = findByKey('Phieu', h.phieuGoc); if (g && g.loai === 'NHAP_TP') cabinetsVoid(g.soPhieu); if (g && g.soLSX) lsxRefresh(g.soLSX); if (g && g.loai === 'KHACH_TRA' && typeof cabReturnUndo === 'function') cabReturnUndo(g.soPhieu); }
  if (act === 'voucher.create' && h.loai === 'KHACH_TRA' && ks.length && typeof cabReturn === 'function') cabReturn(h.soPhieu, h, ks);
  if (ks.length && typeof cabExitSync === 'function') cabExitSync(ks);
  logs.push({ action: act, doiTuong: 'Phieu', id: h.soPhieu, truoc: null, sau: { lapLai: true } });
  return { soPhieu: h.soPhieu, stt: h.stt, tinhLai: 0, lapLai: true };
}
function markDone(id, email, so, stt) { CacheService.getScriptCache().put('done:' + email + ':' + id, JSON.stringify({ soPhieu: so, stt: stt }), 21600); }
function noFuture(h) {
  var t = today();
  if (h.ngay > t) throw fail('VALIDATION', 'Ngày phiếu không được sau hôm nay (' + t + ')', { ngay: 'Không quá hôm nay' });
  if (h.ngayCTGoc && h.ngayCTGoc > t) throw fail('VALIDATION', 'Ngày chứng từ gốc không được sau hôm nay', { ngayCTGoc: 'Không quá hôm nay' });
}
/* Chuẩn bị NGOÀI khoá: kiểm đầu phiếu, danh mục, quy đổi dòng — chỉ đọc bảng danh mục, không đụng tồn kho. */
function voucherPrep(u, req, sx) {
  if (!sx) { var dup = doneByRequest(req.requestId, u.email); if (dup) return { done: dup }; }
  var x = req.voucher || {}, h = need(QValidate.voucherHead(x));
  if (!QStock.TYPES[h.loai] || h.loai === 'DAO') throw fail('VALIDATION', 'Loại phiếu không hợp lệ', { loai: 'Chọn loại phiếu' });
  if (!sx && SX_ONLY.indexOf(h.loai) >= 0) throw fail('VALIDATION', 'Phiếu sản xuất được lập từ Lệnh sản xuất', { loai: 'Không lập trực tiếp' });
  if (h.loai === 'TON_DAU' && u.vaiTro !== 'QUAN_TRI') throw fail('FORBIDDEN', 'Chỉ Quản trị lập phiếu tồn đầu kỳ');
  if (!sx && h.loai === 'XUAT_BH') throw fail('VALIDATION', 'Phiếu xuất bảo hành được lập từ Phiếu bảo hành (nút "Thay linh kiện") — linh kiện bán cho khách thì lập Phiếu xuất bán', { loai: 'Lập từ phiếu bảo hành' });
  if (!sx && h.loai === 'XUAT_SUA') throw fail('VALIDATION', 'Phiếu xuất sửa chữa được lập từ Phiếu bảo hành (Thay linh kiện — sửa có thu tiền)', { loai: 'Lập từ phiếu bảo hành' });
  if (!sx && h.loai === 'NHAP_HANG_LOI' && /BH-\d{4}-\d+/i.test(String(h.soCTGoc || '') + ' ' + String(h.lyDo || ''))) throw fail('VALIDATION', 'Linh kiện thu hồi khi bảo hành được nhận về kho lỗi qua Phiếu bảo hành (nút "Thay linh kiện")', { soCTGoc: 'Không ghi số phiếu bảo hành' });
  if (h.loai === 'TRA_NCC' && !h.maNCC) throw fail('VALIDATION', 'Chọn nhà cung cấp nhận hàng trả', { maNCC: 'Bắt buộc' });
  noFuture(h);
  if (GOC_OK.indexOf(h.loai) < 0) h.phieuGoc = '';
  var o = stockOpts(), kho = mapBy(o.kho, 'maKho');
  [['kho', h.kho], ['khoDen', h.khoDen]].forEach(function (k) {
    if (!k[1]) return; var w = kho[k[1]];
    if (!w || w.trangThai !== 'HOAT_DONG') throw fail('VALIDATION', 'Kho ' + k[1] + ' không có hoặc đã ngừng', mk(k[0], 'Chọn kho đang hoạt động'));
  });
  var gG = h.phieuGoc && (h.loai === 'NHAN_NCC' || h.loai === 'TRA_KHACH_SUA') ? findByKey('Phieu', h.phieuGoc) : null;
  if (h.loai === 'NHAN_NCC' && gG && gG.maNCC && gG.maNCC !== h.maNCC) throw fail('VALIDATION', 'Phiếu gửi ' + h.phieuGoc + ' là của NCC ' + gG.maNCC, { maNCC: 'Nhận đúng NCC đã gửi' });
  if (h.loai === 'TRA_KHACH_SUA' && gG) { h.maKH = gG.maKH; h.maCongTrinh = gG.maCongTrinh; }   // hàng của khách nào trả đúng khách đó
  if (h.loai === 'NHAN_NCC' && gG) { h.maKH = gG.maKH || ''; h.maCongTrinh = '';   // hàng của khách gửi NCC: nhận về kho lỗi (giá 0) rồi trả khách — không vào tồn công ty
    if (gG.maKH && !(kho[h.kho] && kho[h.kho].loai === 'HANG_LOI')) throw fail('VALIDATION', 'Phiếu gửi ' + h.phieuGoc + ' là hàng của khách ' + gG.maKH + ' — nhận về kho hàng lỗi rồi lập phiếu Trả khách hàng đã sửa', { kho: 'Kho hàng lỗi' }); }
  var zeroP = h.loai === 'NHAN_NCC' && kho[h.kho] && kho[h.kho].loai === 'HANG_LOI';   // nhận về kho lỗi: giá 0 (kho lỗi không tính giá vốn)
  var has = function (n, k, v) { return v && readTable(n).rows.some(function (r) { return r[k] === v; }); };   // 1 lần đọc bảng nhỏ thay cho tìm từng dòng
  if (h.maNCC && !has('NhaCungCap', 'maNCC', h.maNCC)) throw fail('VALIDATION', 'Nhà cung cấp ' + h.maNCC + ' chưa có', { maNCC: 'Chọn NCC có sẵn' });
  if (h.maKH && !has('KhachHang', 'maKH', h.maKH)) throw fail('VALIDATION', 'Khách hàng ' + h.maKH + ' chưa có', { maKH: 'Chọn khách có sẵn' });
  if (h.maCongTrinh && !has('CongTrinh', 'maCongTrinh', h.maCongTrinh)) throw fail('VALIDATION', 'Công trình ' + h.maCongTrinh + ' chưa có', { maCongTrinh: 'Chọn công trình có sẵn' });
  if (!sx && !((h.loai === 'KHACH_TRA' || h.loai === 'TRA_KHACH_SUA') && h.phieuGoc)) custProj(h.maKH, h.maCongTrinh);   // chỉ khi người dùng tự chọn; phiếu sinh từ lệnh/bảo hành, khách trả theo phiếu gốc thì kế thừa
  if (h.loai === 'TRA_NCC' && h.phieuGoc) { var gN = findByKey('Phieu', h.phieuGoc); if (gN && gN.maNCC && gN.maNCC !== h.maNCC) throw fail('VALIDATION', 'Phiếu gốc ' + h.phieuGoc + ' là của NCC ' + gN.maNCC, { maNCC: 'Trả đúng NCC đã nhập' }); }
  var items = mapBy(readTable('HangHoa').rows, 'maHang'), qd = readTable('QuyDoiDVT').rows, priced = QStock.TYPES[h.loai].cost === 'PRICE';
  var lines = [], le = [];
  x.lines.forEach(function (l, i) {
    var d = i + 1;
    if (!l || typeof l !== 'object' || Array.isArray(l) || typeof l.maHang !== 'string' || (l.dvt !== undefined && l.dvt !== null && typeof l.dvt !== 'string')) { le.push({ dong: d, field: 'maHang', msg: 'Dòng không hợp lệ' }); return; }
    var ma = l.maHang.trim().toUpperCase(), it = items[ma];
    if (!it) { le.push({ dong: d, field: 'maHang', msg: 'Mã ' + (ma || '(trống)') + ' không có' }); return; }
    var ser = [];
    if (it.quanLySerial && l.serials !== undefined && l.serials !== null) {   // hàng không quản lý serial: bỏ qua serial gửi kèm
      if (!Array.isArray(l.serials) || l.serials.length > 1000 || l.serials.some(function (z) { return typeof z !== 'string' || !SERIAL_RE.test(QSerial.norm(z)); })) { le.push({ dong: d, field: 'serials', msg: 'Số serial chỉ gồm chữ không dấu, số, . _ / - (≤ 60 ký tự)' }); return; }
      ser = l.serials.map(QSerial.norm);
    }
    var doi = [];
    if (it.quanLySerial && h.loai === 'NHAN_NCC' && l.serialsDoi !== undefined && l.serialsDoi !== null) {   // serial gửi đi được NCC đổi bằng serial mới
      if (!Array.isArray(l.serialsDoi) || l.serialsDoi.length > 1000 || l.serialsDoi.some(function (z) { return typeof z !== 'string' || !SERIAL_RE.test(QSerial.norm(z)); })) { le.push({ dong: d, field: 'serialsDoi', msg: 'Serial được đổi không hợp lệ' }); return; }
      doi = l.serialsDoi.map(QSerial.norm);
    }
    var y = { dong: d, maHang: ma, dvt: it.dvt, soLuongCT: '', heSo: 1, soLuong: '', donGia: '', thanhTien: '', giaTriKho: '', slSoSach: '', slThucTe: '', dongGoc: Number(l.dongGoc) || '', serials: ser, serialsDoi: doi };
    if (h.loai === 'KIEM_KE') { y.slThucTe = Number(l.slThucTe); y.soLuongCT = y.slThucTe; }
    else {
      if (typeof l.soLuongCT !== 'number' && typeof l.soLuongCT !== 'string' || !(Number(l.soLuongCT) > 0)) { le.push({ dong: d, field: 'soLuongCT', msg: 'Số lượng phải là số > 0' }); return; }
      var lg = zeroP ? 0 : l.gia;
      var c = QStock.convert({ maHang: ma, dvt: String(l.dvt || it.dvt), soLuongCT: l.soLuongCT, gia: priced ? lg : undefined }, it, qd);
      if (c.error) { le.push({ dong: d, field: 'dvt', msg: c.error }); return; }
      y.dvt = c.dvt; y.soLuongCT = Number(l.soLuongCT); y.heSo = c.heSo; y.soLuong = c.soLuong;
      if (priced) {
        var g = (l.gia === undefined || l.gia === null || l.gia === '') && !zeroP ? NaN : Number(lg);
        if (!(g >= 0) || !Number.isInteger(g) || g > 1e12) { le.push({ dong: d, field: 'gia', msg: 'Đơn giá là số nguyên VND từ 0 đến 1.000 tỷ' }); return; }
        y.donGia = c.donGia; y.thanhTien = QStock.money(y.soLuongCT * g);
        if (!Number.isSafeInteger(y.thanhTien)) { le.push({ dong: d, field: 'gia', msg: 'Thành tiền quá lớn' }); return; }
      }
    }
    lines.push(y);
  });
  if (le.length) throw fail('VALIDATION', 'Dòng ' + le[0].dong + ': ' + le[0].msg, le);
  mark('prep');
  return { h: h, o: o, items: items, lines: lines, priced: priced };
}
/* Phần TRONG khoá: tồn kho, kiểm sổ, cấp số, ghi. */
function voucherCreate(u, req, logs, ctx) {
  ctx = ctx || voucherPrep(u, req);
  if (ctx.done) return ctx.done;
  var dup = doneByRequest(req.requestId, u.email); if (dup) return dup;
  var ph = headByReq(req, u.email, false); if (ph) { var rp = voucherReplay(ph, logs, 'voucher.create'); markDone(req.requestId, u.email, rp.soPhieu, rp.stt); return rp; }   // nguồn chắc chắn: cột requestId trên sheet
  cleanupOrphans(logs);
  var r = commitVoucher(u, req, logs, ctx);
  markDone(req.requestId, u.email, r.soPhieu, r.stt);
  return { soPhieu: r.soPhieu, stt: r.stt, tinhLai: r.tinhLai };
}
var BAN_RA = ['XUAT_BAN', 'XUAT_CONG_TRINH', 'XUAT_BH', 'XUAT_SUA'];
var LOI_RA = ['CHUYEN_SUA', 'XUAT_HUY', 'GUI_NCC', 'TRA_NCC', 'CHUYEN_KHO', 'TRA_KHACH_SUA'];   // phiếu đưa hàng ra khỏi kho lỗi
/** Hàng giữ hộ khách (vòng 1 kế toán B1): serial → mã khách (HL có mã khách / NN theo phiếu gửi hàng khách; trả khách, chuyển sửa, huỷ… → hết giữ hộ);
 *  hàng không serial: số lượng theo "khách|mã|kho" = Σ nhận lỗi (có khách) − Σ trả khách − Σ gửi NCC (có khách) + Σ nhận NCC (có khách). Bỏ phiếu đã đảo. */
function custHold() {
  var items = mapBy(readTable('HangHoa').rows, 'maHang'), heads = mapBy(readTable('Phieu').rows.filter(function (h) { return h.trangThai === 'HOAN_TAT' && !h.daDao && h.loai !== 'DAO'; }), 'soPhieu'), owner = {}, qty = {};
  readTable('LichSuSerial').rows.forEach(function (e) { var h = heads[e.soPhieu]; if (!h) return;
    if (h.loai === 'NHAP_HANG_LOI') owner[e.key] = h.maKH || '';
    else if (h.loai === 'NHAN_NCC') owner[e.key] = e.to === 'DA_TRA_NCC' ? '' : h.maKH || '';
    else if (['GUI_NCC', 'CHUYEN_KHO', 'KIEM_KE'].indexOf(h.loai) < 0) owner[e.key] = ''; });
  readTable('ChiTietPhieu').rows.forEach(function (l) { var h = heads[l.soPhieu], it = items[l.maHang]; if (!h || !h.maKH || !it || it.quanLySerial) return;
    var sg = h.loai === 'NHAP_HANG_LOI' || h.loai === 'NHAN_NCC' ? 1 : h.loai === 'TRA_KHACH_SUA' || h.loai === 'GUI_NCC' ? -1 : 0; if (!sg) return;
    var k = h.maKH + '|' + l.maHang + '|' + h.kho; qty[k] = Math.round(((qty[k] || 0) + sg * (Number(l.soLuong) || 0)) * 1000) / 1000; });
  return { owner: owner, qty: qty };
}
function custCheck(h, lines, items, ton, hold) {
  var gk = null;
  lines.forEach(function (l) { var it = items[l.maHang]; if (!it.quanLySerial || h.loai === 'TRA_KHACH_SUA') return;
    l.serials.forEach(function (z) { var ow = hold.owner[QSerial.keyOf(it, z)] || '';
      if (h.loai === 'GUI_NCC') { if (gk === null) gk = ow; else if (gk !== ow) throw fail('VALIDATION', 'Một phiếu gửi NCC chỉ gồm hàng của công ty hoặc hàng của 1 khách — tách phiếu', { dong: l.dong }); return; }
      if (ow) throw fail('VALIDATION', 'Dòng ' + l.dong + ': serial ' + z + ' là hàng của khách ' + ow + ' (giữ hộ) — chỉ trả khách hoặc gửi NCC sửa', { dong: l.dong, serials: 'Hàng của khách' }); }); });
  if (h.loai === 'GUI_NCC' && gk !== null) h.maKH = gk;   // serial: chủ hàng theo serial
  lines.forEach(function (l) { var it = items[l.maHang]; if (it.quanLySerial) return;
    var q = Number(l.soLuong) || 0, cq = 0; Object.keys(hold.qty).forEach(function (k) { var p = k.split('|'); if (p[1] === l.maHang && p[2] === h.kho) cq += hold.qty[k]; });
    if (h.loai === 'TRA_KHACH_SUA' || (h.loai === 'GUI_NCC' && h.maKH)) { var kq = hold.qty[h.maKH + '|' + l.maHang + '|' + h.kho] || 0;
      if (q > kq + 1e-9) throw fail('VALIDATION', 'Dòng ' + l.dong + ': kho lỗi chỉ còn ' + kq + ' ' + it.dvt + ' mã ' + l.maHang + ' của khách ' + h.maKH + ' (phần còn lại đang ở NCC hoặc đã trả)', { dong: l.dong }); return; }
    var mine = Math.round((((ton[l.maHang] && ton[l.maHang].kho[h.kho]) || 0) - cq) * 1000) / 1000;
    if (q > mine + 1e-9) throw fail('VALIDATION', 'Dòng ' + l.dong + ': kho lỗi chỉ có ' + Math.max(0, mine) + ' ' + it.dvt + ' mã ' + l.maHang + ' của công ty (' + cq + ' giữ hộ khách) — hàng của khách chỉ trả khách hoặc gửi NCC có ghi mã khách', { dong: l.dong }); });
}
/** Ghi 1 phiếu (trong khoá). opt.beforeHead(soPhieu): ghi thêm dữ liệu kèm phiếu TRƯỚC khi ghi đầu phiếu (vd hồ sơ tủ). */
function commitVoucher(u, req, logs, ctx, opt) {
  opt = opt || {};
  var h = ctx.h, o = ctx.o, items = ctx.items, lines = ctx.lines, priced = ctx.priced;
  o.ngayKhoaSo = cfg('ngayKhoaSo'); o.lsx = lsxOpts();   // đọc lại trong khoá
  var kmax = cfg('ngayKhoaMax');
  if (kmax && kmax > o.ngayKhoaSo && h.ngay > o.ngayKhoaSo && h.ngay <= kmax && u.vaiTro !== 'QUAN_TRI') throw fail('PERIOD_LOCKED', 'Kỳ đến ' + kmax + ' đang được mở lại để Quản trị điều chỉnh — chỉ Quản trị ghi phiếu ngày này', { ngay: 'Sau ' + kmax });
  var mas = uniq(lines.map(function (l) { return l.maHang; }));
  if (BAN_RA.indexOf(h.loai) >= 0 && lines.some(function (l) { return l.serials.length; })) {   // chỉ bán/giao tủ đã đạt KCS
    var hs = mapBy(readTable('HoSoTu').rows.filter(function (x) { return x.trangThai !== 'HUY'; }), 'serial'), ch = cabHeads();
    lines.forEach(function (l) { l.serials.forEach(function (z) { var c = hs[QSerial.norm(z)];
      if (c && !ch[c.soPhieuNhap]) throw fail('VALIDATION', 'Tủ ' + c.serial + ' thuộc phiếu nhập chưa hoàn tất — Quản trị chạy "Tính lại tồn"', { dong: l.dong });
      if (c && !c.kcsDat) throw fail('VALIDATION', 'Tủ ' + c.serial + ' chưa đạt kiểm tra xuất xưởng (KCS)', { dong: l.dong, serials: 'Kiểm tra xuất xưởng trước' }); }); });
  }
  if (h.loai === 'NHAP_HANG_LOI' && !ctx.choLapDat && lines.some(function (l) { return l.serials.length; })) {   // tủ đã bán chỉ về qua Khách trả / bảo hành
    var hs2 = mapBy(readTable('HoSoTu').rows.filter(function (x) { return x.trangThai !== 'HUY'; }), 'key');
    lines.forEach(function (l) { var it = items[l.maHang]; l.serials.forEach(function (z) { var c = hs2[QSerial.keyOf(it, z)];
      if (c) throw fail('VALIDATION', 'Tủ ' + c.serial + ' đã bán — khách trả cả tủ thì lập phiếu Khách trả; hỏng linh kiện thì lập Phiếu bảo hành', { dong: l.dong, serials: 'Không nhận tủ vào kho lỗi' }); }); });
  }
  var ton = readTon(), sttTry = Number(props().getProperty('seq:stt') || 0) + 1, hold = null;
  if (LOI_RA.indexOf(h.loai) >= 0 && o.khoLoi.indexOf(h.kho) >= 0) { hold = custHold(); custCheck(h, lines, items, ton, hold); }   // hàng giữ hộ khách trong kho lỗi chỉ ra bằng Trả khách / Gửi NCC (ghi mã khách)
  if (h.loai === 'KIEM_KE') lines.forEach(function (l) { l.slSoSach = (ton[l.maHang] && ton[l.maHang].kho[h.kho]) || 0; });
  var cand = { soPhieu: '~MOI', stt: sttTry, loai: h.loai, ngay: h.ngay, kho: h.kho, khoDen: h.khoDen, phieuGoc: h.phieuGoc, soLSX: h.soLSX || '', lines: lines };
  var r = QStock.applyFast(ton, cand, o), all = null;
  if (!r) { all = loadVouchers(mas, h.soLSX ? [h.soLSX] : null); mas = all.mas; r = QStock.check(all.vouchers, cand, o); }   // lùi ngày / trả NCC / kiểm kê khi tồn 0 → tính lại đầy đủ (lõi kiểm 'kiểm kê phải mới nhất')
  if (!r.ok) throw fail(r.code, engineMsg(r), r.errors);
  var sr = { changes: [] };
  if (lines.some(function (l) { return items[l.maHang].quanLySerial; })) {
    var vctx = {}; if (h.phieuGoc) { var g0 = loadVoucher(h.phieuGoc); if (g0) vctx[g0.soPhieu] = g0; }
    sr = QSerial.apply(QSerial.index(readTable('Serial').rows), cand, { items: items, khoLoi: o.khoLoi, vouchers: vctx, choLapDat: !!ctx.choLapDat, owners: hold ? hold.owner : null });
    if (!sr.ok) throw fail(sr.code, engineMsg(sr), sr.errors);
  }
  guardEarly(['TonKho', 'HangHoa'].concat(h.soLSX || lines.some(function (l) { return l.serials.length; }) ? ['HoSoTu', 'LenhSX'] : []));   // sửa tay Sheet → STALE trước khi cấp số
  // cấp số trong khoá: thứ tự toàn cục + số theo loại/năm
  var stt = nextId('stt'), pre = QStock.prefix(h.loai), yr = h.ngay.slice(0, 4), so = pre + '-' + yr + '-' + pad(nextId('PH:' + pre + ':' + yr), 5);
  var tong = 0;
  lines.forEach(function (l) { l.soPhieu = so; l.giaTriKho = r.result.lines['~MOI#' + l.dong]; l.chenhLechGV = (r.result.adj && r.result.adj['~MOI#' + l.dong]) || ''; tong += priced ? Number(l.thanhTien) : Number(l.giaTriKho) || 0; });
  var head = { soPhieu: so, stt: stt, loai: h.loai, ngay: h.ngay, kho: h.kho, khoDen: h.khoDen, maNCC: h.maNCC, maKH: h.maKH, maCongTrinh: h.maCongTrinh, phieuGoc: h.phieuGoc, daDao: false,
    trangThai: 'HOAN_TAT', nguoiGiaoNhan: h.nguoiGiaoNhan, lyDo: h.lyDo, soCTGoc: h.soCTGoc, ngayCTGoc: h.ngayCTGoc, tongTien: tong, ghiChu: h.ghiChu, nguoiTao: u.email, thoiGian: nowIso(), requestId: String(req.requestId), hieuLuc: '', soLSX: h.soLSX || '' };
  if (lines.some(function (l) { return JSON.stringify(l.serials).length > 45000; })) throw fail('VALIDATION', 'Quá nhiều serial trong 1 dòng — tách phiếu', null);
  markPending(so, { loai: h.loai, phieuGoc: h.phieuGoc, mas: mas, ngay: h.ngay, kho: h.kho, email: u.email, rid: String(req.requestId) });
  appendBlock('ChiTietPhieu', lines.map(function (l) { var c = {}; for (var k in l) c[k] = l[k]; c.serials = l.serials.length ? JSON.stringify(l.serials.map(QSerial.norm)) : ''; c.serialsDoi = l.serialsDoi && l.serialsDoi.length ? JSON.stringify(l.serialsDoi) : ''; return c; }));
  applySerials(sr.changes, so);
  var changed = all ? applyChanges(r.changes, all.rowOf, mas) : 0;
  if (all) syncKcHuy(r.result.lsx);
  Object.keys(r.result.ton).forEach(function (m) { var t = r.result.ton[m]; if (t.last && t.last.stt === sttTry) t.last.stt = stt; });
  writeTon(r.result.ton, mas); updateCost(r.result.ton, mas);
  if (h.loai === 'KHACH_TRA' && sr.changes.length && typeof cabReturn === 'function') cabReturn(so, h, sr.changes.map(function (c) { return c.key; }));   // tủ khách trả: KCS lại, gỡ PXX, đóng phiếu BH — TRƯỚC đầu phiếu (chết giữa chừng thì dọn phiếu dở hoàn tác)
  if (opt.beforeHead) opt.beforeHead(so, r);
  appendBlock('Phieu', [head]);   // ĐẦU PHIẾU GHI CUỐI, 1 LẦN: có đầu phiếu = phiếu đủ (thiếu đầu phiếu thì dòng phiếu bị bỏ qua và được dọn)
  clearPending(so);
  if (sr.changes.length && typeof cabExitSync === 'function') cabExitSync(sr.changes.map(function (c) { return c.key; }));
  logs.push({ action: 'voucher.create', doiTuong: 'Phieu', id: so, truoc: null, sau: { loai: h.loai, ngay: h.ngay, kho: h.kho, soLSX: h.soLSX || undefined, soDong: lines.length, tinhLai: changed } });
  return { soPhieu: so, stt: stt, tinhLai: changed, lines: lines, head: head };
}
function mk(k, v) { var o = {}; o[k] = v; return o; }

/** Phiếu do luồng Thay linh kiện của phiếu bảo hành sinh ra (XB / XR / HL) — không đảo riêng (linh kiện gắn với hồ sơ tủ); huỷ cả lần thay bằng bh.replaceVoid. */
function thayBHVoucher(g) {
  if (g.loai === 'XUAT_SUA') return true;   // chỉ lập được từ phiếu bảo hành
  return (g.loai === 'XUAT_BH' || g.loai === 'NHAP_HANG_LOI') && readTable('PhieuBaoHanh').rows.some(function (t) { return t.soPBH === g.soCTGoc && ((String(t.soPhieuXuat) + ',' + String(t.soPhieuLoi)).split(/\s*,\s*/).indexOf(g.soPhieu) >= 0
      || /^(Bảo hành|Linh kiện thu hồi khi bảo hành|Sửa chữa thu tiền) /.test(String(g.lyDo || ''))); });   // kể cả lần thay chết giữa chừng; phiếu lập tay kiểu cũ thì đảo được
}
function voucherReverse(u, req, logs) {
  var dup = doneByRequest(req.requestId, u.email); if (dup) return dup;
  var ph = headByReq(req, u.email, true); if (ph) { var rp = voucherReplay(ph, logs, 'voucher.reverse'); markDone(req.requestId, u.email, rp.soPhieu, rp.stt); return { soPhieu: rp.soPhieu, tinhLai: 0, lapLai: true }; }
  cleanupOrphans(logs);
  var gso = String(req.phieuGoc || '').trim(), ngay = String(req.ngay || today()), lyDo = String(req.lyDo || '').trim().slice(0, 300);
  if (!lyDo) throw fail('VALIDATION', 'Nhập lý do đảo phiếu', { lyDo: 'Bắt buộc' });
  if (!QValidate.isoDate(ngay)) throw fail('VALIDATION', 'Ngày phiếu đảo không hợp lệ', { ngay: 'YYYY-MM-DD' });
  noFuture({ ngay: ngay });
  var g = loadVoucher(gso); if (!g || g.trangThai !== 'HOAN_TAT') throw fail('VALIDATION', 'Không có phiếu ' + gso, { phieuGoc: 'Phiếu không tồn tại' });
  if (thayBHVoucher(g)) throw fail('VALIDATION', 'Phiếu ' + gso + ' là lần thay linh kiện của phiếu bảo hành ' + g.soCTGoc + ' — không đảo riêng; Quản trị dùng "Huỷ lần thay" trên phiếu bảo hành', null);
  if (g.soLSX) {
    var lx = readTable('LenhSX').rows.filter(function (x) { return x.soLSX === g.soLSX; })[0];
    if (lx && lx.trangThai === 'HUY') throw fail('VALIDATION', 'Lệnh ' + g.soLSX + ' đã huỷ — không đảo phiếu của lệnh', null);
    var lp = livePxx(); if (g.loai === 'NHAP_TP') readTable('HoSoTu').rows.forEach(function (c) { if (c.soPhieuNhap === gso && c.trangThai !== 'HUY' && c.soPXX && lp[c.soPXX]) throw fail('VALIDATION', 'Tủ ' + c.serial + ' đã có phiếu xuất xưởng ' + c.soPXX + ' — huỷ PXX trước', null); });
  }
  var r = reverseCore(u, req, logs, g, ngay, lyDo, {});
  markDone(req.requestId, u.email, r.soPhieu, r.stt);   // dấu "xong" đặt SAU mọi bước: chết giữa chừng thì gửi lại đi đường voucherReplay làm nốt
  return { soPhieu: r.soPhieu, tinhLai: r.tinhLai };
}
/** Kiểm phiếu đảo của g (không ghi gì): sổ kho + serial. opt.alt: trạng thái serial thay thế được chấp nhận (huỷ lần thay). */
function reverseCheck(g, ngay, opt) {
  var o = stockOpts(), all = loadVouchers(uniq(g.lines.map(function (l) { return l.maHang; })));
  var cand = { soPhieu: '~MOI', stt: Number(props().getProperty('seq:stt') || 0) + 1, loai: 'DAO', ngay: ngay, kho: g.kho, khoDen: g.khoDen, phieuGoc: g.soPhieu, lines: [] };
  var r = QStock.check(all.vouchers, cand, o);
  if (!r.ok) throw fail(r.code, 'Đảo ' + g.soPhieu + ': ' + engineMsg(r), r.errors);
  var hist = readTable('LichSuSerial').rows.filter(function (x) { return x.soPhieu === g.soPhieu; });
  var sr = QSerial.reverse(QSerial.index(readTable('Serial').rows), hist, '', opt && opt.alt);
  if (!sr.ok) throw fail(sr.code, 'Đảo ' + g.soPhieu + ': ' + engineMsg(sr), sr.errors);
  return { o: o, all: all, cand: cand, r: r, sr: sr };
}
/** Ghi 1 phiếu đảo cho g (trong khoá): kiểm lại ngay trước khi ghi (dữ liệu có thể vừa đổi bởi phiếu đảo trước trong cùng lệnh). */
function reverseCore(u, req, logs, g, ngay, lyDo, opt) {
  var gso = g.soPhieu, c = reverseCheck(g, ngay, opt), r = c.r, sr = c.sr, all = c.all, mas = all.mas;
  guardEarly(['TonKho', 'HangHoa', 'HoSoTu', 'LenhSX']);
  var stt = nextId('stt'), yr = ngay.slice(0, 4), so = 'DA-' + yr + '-' + pad(nextId('PH:DA:' + yr), 5), tong = 0;
  var lines = g.lines.map(function (l) { var v = r.result.lines['~MOI#' + l.dong] || 0; tong += v;
    return { soPhieu: so, dong: l.dong, maHang: l.maHang, dvt: l.dvt, soLuongCT: l.soLuongCT, heSo: l.heSo, soLuong: l.soLuong, donGia: l.donGia, thanhTien: l.thanhTien, giaTriKho: v, slSoSach: l.slSoSach, slThucTe: l.slThucTe, dongGoc: l.dong, serials: l.serials.length ? JSON.stringify(l.serials) : '', chenhLechGV: r.result.adj['~MOI#' + l.dong] || '', serialsDoi: l.serialsDoi && l.serialsDoi.length ? JSON.stringify(l.serialsDoi) : '' }; });
  markPending(so, { loai: 'DAO', phieuGoc: gso, mas: mas, ngay: ngay, kho: g.kho, email: u.email, rid: String(req.requestId) }); var dhead = { soPhieu: so, stt: stt, loai: 'DAO', ngay: ngay, kho: g.kho, khoDen: g.khoDen, maNCC: g.maNCC, maKH: g.maKH, maCongTrinh: g.maCongTrinh, phieuGoc: gso, daDao: false,
    trangThai: 'HOAN_TAT', nguoiGiaoNhan: '', lyDo: lyDo, soCTGoc: gso, ngayCTGoc: g.ngay, tongTien: tong, ghiChu: '', nguoiTao: u.email, thoiGian: nowIso(), requestId: String(req.requestId), hieuLuc: r.hieuLuc };
  appendBlock('ChiTietPhieu', lines);
  applySerials(sr.changes, so);
  var changed = applyChanges(r.changes, all.rowOf, mas); syncKcHuy(r.result.lsx);
  writeTon(r.result.ton, mas); updateCost(r.result.ton, mas);
  setVoucherState(gso, 'HOAN_TAT', { daDao: true });
  appendBlock('Phieu', [dhead]);   // đầu phiếu đảo ghi cuối
  clearPending(so);
  if (g.loai === 'NHAP_TP') cabinetsVoid(gso);
  if (g.soLSX) lsxRefresh(g.soLSX);
  if (g.loai === 'KHACH_TRA' && typeof cabReturnUndo === 'function') cabReturnUndo(gso);
  if (sr.changes.length && typeof cabExitSync === 'function') cabExitSync(sr.changes.map(function (x) { return x.key; }));
  logs.push({ action: 'voucher.reverse', doiTuong: 'Phieu', id: so, truoc: { phieuGoc: gso }, sau: { ngay: ngay, lyDo: lyDo, tinhLai: changed } });
  return { soPhieu: so, stt: stt, tinhLai: changed };
}

/** Báo cáo kho hàng lỗi (mọi vai trò, không có giá): tồn từng kho lỗi theo mã + serial; hàng đang gửi NCC theo phiếu gửi (đã gửi / đã nhận / còn lại). */
function reportLoi(u, req) {
  var loi = {}; readTable('Kho').rows.forEach(function (k) { if (k.loai === 'HANG_LOI') loi[k.maKho] = 1; });
  var items = mapBy(readTable('HangHoa').rows, 'maHang'), rows = {};
  function R0(m) { var it = items[m] || {}; return rows[m] || (rows[m] = { maHang: m, ten: it.ten || '', dvt: it.dvt || '', ton: {}, serials: [], dangGui: [], cuaKhach: [] }); }
  readTable('TonKho').rows.forEach(function (t) { if (loi[t.kho] && Number(t.soLuong)) R0(t.maHang).ton[t.kho] = Number(t.soLuong); });
  var sk = readTable('Serial').rows;
  sk.forEach(function (z) { if (loi[z.kho] && (z.trangThai === 'HANG_LOI' || z.trangThai === 'TRONG_KHO')) R0(z.maHang).serials.push({ serial: z.serial, kho: z.kho }); });
  var at = {}; sk.forEach(function (z) { if (z.trangThai === 'GUI_NCC') at[z.maHang + '|' + z.serial] = 1; });
  var hold = custHold(), kh = {};   // hàng giữ hộ khách (trong kho lỗi)
  sk.forEach(function (z) { var ow = hold.owner[z.key]; if (ow && loi[z.kho] && z.trangThai === 'HANG_LOI') { var r = R0(z.maHang), c = kh[ow + '|' + z.maHang] || (kh[ow + '|' + z.maHang] = { maKH: ow, soLuong: 0, serials: [] }); c.soLuong++; c.serials.push(z.serial); if (r.cuaKhach.indexOf(c) < 0) r.cuaKhach.push(c); } });
  Object.keys(hold.qty).forEach(function (k) { var p = k.split('|'), q = hold.qty[k]; if (!loi[p[2]] || !(q > 0)) return; var r = R0(p[1]), c = kh[p[0] + '|' + p[1]] || (kh[p[0] + '|' + p[1]] = { maKH: p[0], soLuong: 0, serials: [] }); c.soLuong = Math.round((c.soLuong + q) * 1000) / 1000; if (r.cuaKhach.indexOf(c) < 0) r.cuaKhach.push(c); });
  var heads = readTable('Phieu').rows.filter(function (h) { return h.trangThai === 'HOAN_TAT' && !h.daDao && (h.loai === 'GUI_NCC' || h.loai === 'NHAN_NCC'); }), by = mapBy(heads, 'soPhieu'), gui = {};
  var lines = readTable('ChiTietPhieu').rows.filter(function (l) { return by[l.soPhieu]; });
  lines.forEach(function (l) { var h = by[l.soPhieu]; if (h.loai !== 'GUI_NCC') return; var k = h.soPhieu + '|' + l.maHang;
    var x = gui[k] || (gui[k] = { soPhieu: h.soPhieu, ngay: h.ngay, maNCC: h.maNCC, maHang: l.maHang, gui: 0, nhan: 0, serials: [] }); x.gui += Number(l.soLuong) || 0;
    parseSerials(l.serials).forEach(function (z) { if (at[l.maHang + '|' + z]) x.serials.push(z); }); });
  lines.forEach(function (l) { var h = by[l.soPhieu]; if (h.loai !== 'NHAN_NCC') return; var x = gui[h.phieuGoc + '|' + l.maHang]; if (x) x.nhan += Number(l.soLuong) || 0; });
  Object.keys(gui).forEach(function (k) { var x = gui[k]; x.gui = Math.round(x.gui * 1000) / 1000; x.nhan = Math.round(x.nhan * 1000) / 1000; x.con = Math.round((x.gui - x.nhan) * 1000) / 1000; if (x.con > 0) R0(x.maHang).dangGui.push(x); });
  return { rows: Object.keys(rows).sort().map(function (m) { var r = rows[m], t = Object.keys(r.ton).reduce(function (a, k) { return a + r.ton[k]; }, 0);
    r.congTy = Math.max(0, Math.round((t - r.cuaKhach.reduce(function (a, c) { return a + c.soLuong; }, 0)) * 1000) / 1000); return r; }).filter(function (r) { return Object.keys(r.ton).length || r.serials.length || r.dangGui.length; }) };
}

/** Công trình phải thuộc khách đã chọn (công trình chưa gắn khách thì không ràng buộc). */
function custProj(kh, ct) {
  if (!kh || !ct) return; var p = findByKey('CongTrinh', ct);
  if (p && p.maKH && p.maKH !== kh) throw fail('VALIDATION', 'Công trình ' + ct + ' thuộc khách ' + p.maKH + ', không phải ' + kh + ' — chọn lại khách hoặc công trình', { maCongTrinh: 'Công trình của khách ' + p.maKH, maKH: 'Không khớp công trình' });
}
/** Đầu phiếu của 1 tháng (sync chỉ gửi 500 phiếu gần nhất; lọc tháng cũ hơn thì lấy ở đây). */
function voucherList(u, req) {
  var th = String(req.thang || ''); if (!/^\d{4}-\d{2}$/.test(th)) return { ok: false, code: 'VALIDATION', error: 'Tháng dạng YYYY-MM' };
  var rows = readTable('Phieu').rows.filter(function (p) { return p.trangThai === 'HOAN_TAT' && String(p.ngay).slice(0, 7) === th; }).map(strip);
  return { thang: th, vouchers: QPerm.filterForRole(u.vaiTro, u.email, { vouchers: rows }).vouchers };
}
function voucherGet(u, req) {
  var h = loadVoucher(String(req.soPhieu || '').trim());
  if (!h || ['HOAN_TAT'].indexOf(h.trangThai) < 0) return { ok: false, code: 'NOT_FOUND', error: 'Không có phiếu ' + req.soPhieu };
  var head = strip(h); delete head.lines; if (!QPerm.seesPrice(u.vaiTro)) delete head.tongTien;
  return { phieu: head, lines: QPerm.filterLines(u.vaiTro, h.lines) };
}

// ---------- quản trị kho ----------
/** Số dư theo bộ máy sổ kho đến hết ngày d (phiếu có ngày hiệu lực ≤ d), tính với ngày khoá = d:
 *  mỗi mã: dòng '*' (số lượng + giá trị toàn công ty), mỗi kho 1 dòng số lượng; mỗi lệnh SX còn dở dang: dòng kho '154';
 *  1 dòng '#DONG' = số dòng phiếu + mã băm mọi đầu/dòng phiếu có ngày ≤ d (sửa tay dòng phiếu kỳ khoá là lệch). */
function balancesAt(d) {
  var o = stockOpts(); o.ngayKhoaSo = d;
  var all = loadVouchers(null), eff = QStock.effDates(all.vouchers, o), r = QStock.replay(all.vouchers.filter(function (p) { return eff[p.soPhieu] && eff[p.soPhieu] <= d; }), o);
  var m = {}, q3 = function (x) { return Math.round((Number(x) || 0) * 1000) / 1000; };
  var tkOf = QAcc.tkMap(readRO('HangHoa').rows, readRO('NhomHang').rows, readRO('MauSanPham').rows);
  Object.keys(r.ton).forEach(function (ma) { var t = r.ton[ma]; m[ma + '|*'] = { maHang: ma, kho: '*', soLuong: q3(t.pool.q), giaTri: Math.round(t.pool.v), tk: tkOf(ma) };
    Object.keys(t.kho).forEach(function (k) { if (q3(t.kho[k])) m[ma + '|' + k] = { maHang: ma, kho: k, soLuong: q3(t.kho[k]), giaTri: '' }; }); });
  Object.keys(o.lsx || {}).forEach(function (so) { var b = QSX.balance(r.lsx[so], o.lsx[so], d); if (Math.round(b)) m[so + '|154'] = { maHang: so, kho: '154', soLuong: '', giaTri: Math.round(b) }; });
  var heads = readTable('Phieu').rows.filter(function (h) { return h.ngay && h.ngay <= d; }), hs = {}, parts = [];
  heads.forEach(function (h) { hs[h.soPhieu] = 1; parts.push(['H', h.soPhieu, h.stt, h.loai, h.ngay, h.kho, h.khoDen, h.trangThai, h.phieuGoc, h.hieuLuc, h.soLSX, h.maNCC, h.maKH, h.maCongTrinh, h.soCTGoc].join('|')); });
  readTable('ChiTietPhieu').rows.forEach(function (l) { if (hs[l.soPhieu]) parts.push(['L', l.soPhieu, l.dong, l.maHang, l.soLuong, l.donGia, l.thanhTien, l.giaTriKho, l.chenhLechGV, l.serials].join('|')); });
  parts.sort(); m['#DONG|#'] = { maHang: '#DONG', kho: '#', soLuong: parts.length, giaTri: '', ghiChu: sha(parts.join('\n')) };   // SHA-256
  return { bal: m, errors: r.errors.filter(function (e) { return !e.ngay || e.ngay <= d; }) };
}
/** Bộ số dư chốt CÒN HIỆU LỰC của ngày khoá x: bộ mới nhất, ghi sau lần lùi / mở khoá gần nhất về trước ngày x (sau lần đó dữ liệu ≤ x có thể đã được sửa hợp lệ). */
function snapshotAt(x, raw) {
  var reopen = '';
  var snaps = readTable('SoDuKhoaSo').rows;
  readTable('LichSuKhoaSo').rows.forEach(function (e) {   // chỉ lần lùi ĐÃ CÓ HIỆU LỰC (đã chốt lại tại ngày mới sau thời điểm lùi); lệnh lùi chết giữa chừng không tính
    if ((e.loai !== 'LUI' && e.loai !== 'MO_NAM') || !(e.ngayMoi < x) || String(e.thoiGian) <= reopen) return;
    if (snaps.some(function (r) { return r.ngayKhoa === e.ngayMoi && String(r.thoiGian) >= String(e.thoiGian); })) reopen = String(e.thoiGian); });
  var rows = snaps.filter(function (r) { return r.ngayKhoa === x && (raw || String(r.thoiGian) > reopen); }); if (!rows.length) return null;
  var last = rows.reduce(function (mx, r) { return String(r.thoiGian) > mx ? String(r.thoiGian) : mx; }, ''), out = {};
  rows.forEach(function (r) { if (String(r.thoiGian) === last && r.maHang) out[r.maHang + '|' + r.kho] = r; });
  return out;
}
function balDiff(a, b) {   // a: bộ chốt, b: tính lại → [{maHang, kho, luocKhoa, tinhLai}]
  var out = [];
  uniq(Object.keys(a).concat(Object.keys(b))).forEach(function (k) {
    var x = a[k] || { soLuong: 0, giaTri: 0, ghiChu: '' }, y = b[k] || { soLuong: 0, giaTri: 0, ghiChu: '' }, kho = k.split('|')[1];
    var lech = kho === '#' ? String(x.ghiChu || '') !== String(y.ghiChu || '') || Number(x.soLuong) !== Number(y.soLuong)
      : Math.abs((Number(x.soLuong) || 0) - (Number(y.soLuong) || 0)) > 1e-6 || ((kho === '*' || kho === '154') && Math.abs((Number(x.giaTri) || 0) - (Number(y.giaTri) || 0)) > 0.5);
    if (lech) out.push({ maHang: kho === '#' ? '(dòng phiếu)' : k.split('|')[0], kho: kho === '#' ? 'Dòng phiếu' : kho, luocKhoa: { soLuong: Number(x.soLuong) || 0, giaTri: x.giaTri }, tinhLai: { soLuong: y.soLuong, giaTri: y.giaTri } });
  });
  return out;
}
/** Phiếu đảo ghi ngày SAU kỳ khoá nhưng hiệu lực tại ngày phiếu gốc (trong kỳ) → kế toán cần ghi âm vào đúng kỳ. */
function daoGoc(d) {
  var by = mapBy(readTable('Phieu').rows, 'soPhieu');
  return readTable('Phieu').rows.filter(function (h) { var g = by[h.phieuGoc]; return h.loai === 'DAO' && h.trangThai === 'HOAN_TAT' && h.hieuLuc === 'GOC' && h.ngay > d && g && g.ngay <= d; })
    .map(function (h) { return { soPhieu: h.soPhieu, ngay: h.ngay, phieuGoc: h.phieuGoc, ngayGoc: by[h.phieuGoc].ngay }; });
}
var LYDO_MIN = 10;
/** Khoá sổ CHỈ TIẾN: dọn phiếu dở, tính lại mọi dòng kỳ mở cho khớp, chặn nếu còn tồn âm, lưu số dư chốt.
 *  Lùi ngày khoá: Quản trị ghi lý do (≥ 10 ký tự), chốt lại số dư tại ngày mới; trong lúc lùi, chỉ Quản trị ghi phiếu ngày ≤ ngày khoá cao nhất.
 *  Mở khoá toàn bộ chỉ khi chưa từng chốt số dư. Mọi lần đổi ghi LichSuKhoaSo TRƯỚC khi đổi ngày khoá. */
function periodLock(u, req, logs, opt) {   // opt (đợt 4A): {tag: 'KHOA_NAM' | 'MO_NAM' ghi vào LichSuKhoaSo, ignoreYear: bỏ chặn năm đã khoá (mở lại năm), quiet: không ghi nhật ký riêng}
  opt = opt || {};
  var d = String(req.ngay || ''), lyDo = String(req.lyDo || '').trim().slice(0, 300), old = cfg('ngayKhoaSo'), mx = cfg('ngayKhoaMax') || old, rid = String(req.requestId);
  if (d && !QValidate.isoDate(d)) throw fail('VALIDATION', 'Ngày khoá sổ không hợp lệ', { ngay: 'YYYY-MM-DD' });
  if (d && d >= today()) throw fail('VALIDATION', 'Chỉ khoá sổ đến trước hôm nay', { ngay: 'Chọn ngày đã qua' });
  var act = { KHOA: 'period.lock', LUI: 'period.reopen', MO: 'period.unlock', CHOT: 'period.snapshot' };
  var ev = readTable('LichSuKhoaSo').rows.filter(function (e) { return e.requestId === rid; })[0], evK = ev ? kind(ev.loai) : '';
  if (ev && cfg('ngayKhoaSo') === ev.ngayMoi && (evK === 'MO' || evK === 'LUI' || snapshotAt(ev.ngayMoi))) {   // gửi lại sau khi đã xong: bảo đảm có nhật ký
    if (!opt.quiet && !prevLog(req)) logs.push({ action: act[evK], doiTuong: 'CauHinh', id: 'ngayKhoaSo', truoc: { ngay: ev.ngayCu }, sau: { ngay: ev.ngayMoi, lyDo: ev.lyDo || undefined, lapLai: true } });
    return { ngayKhoaSo: ev.ngayMoi, lapLai: true };
  }
  var loai = ev ? evK : !d ? 'MO' : d === old ? 'CHOT' : old && d < old ? 'LUI' : 'KHOA';
  var ky = opt.ignoreYear ? '' : cfg('khoaNam');   // đợt 4A: năm đã khoá chỉ mở lại bằng "Mở lại năm" (Quản trị, lý do ≥ 20 ký tự, xác nhận)
  if (ky && (loai === 'MO' || loai === 'LUI') && (!d || d < ky + '-12-31')) throw fail('PERIOD_LOCKED', 'Năm ' + ky + ' đã khoá — không lùi khoá về trước 31/12/' + ky + '. Cần sửa số năm ' + ky + ' thì Quản trị dùng "Mở lại năm" (ghi lý do ≥ 20 ký tự)', { ngay: 'Sau 31/12/' + ky });
  if (loai === 'CHOT' && snapshotAt(d)) return { ngayKhoaSo: d };
  if (loai === 'MO' && readTable('SoDuKhoaSo').rows.length) throw fail('VALIDATION', 'Đã có số dư chốt — không mở khoá toàn bộ; chọn ngày lùi khoá về (vd cuối kỳ cần sửa − 1 ngày)', { ngay: 'Chọn ngày' });
  if ((loai === 'MO' || loai === 'LUI') && lyDo.length < LYDO_MIN) throw fail('VALIDATION', (d ? 'Lùi ngày khoá sổ về ' + d : 'Mở khoá sổ') + ' (đang khoá đến ' + old + ') phải ghi lý do (ít nhất ' + LYDO_MIN + ' ký tự)', { lyDo: 'Ghi rõ lý do, ai yêu cầu' });
  var res = { ngayKhoaSo: d, soDuChot: 0, tinhLai: 0, daoGoc: [] }, lech = [];
  if (loai === 'LUI' && !ev) {   // trước khi lùi: phần đến ngày khoá cũ phải khớp số chốt (không hợp thức hoá số sửa tay)
    var lv = lockDiff(old);
    if (lv.length) throw fail('PERIOD_LOCKED', 'Chưa lùi khoá được: kỳ đã khoá có ' + lv.length + ' số dư / dòng phiếu khác lúc chốt (sửa tay trên Google Sheet?). Đối chiếu và trả số về như cũ trước', lv.slice(0, 50));
  }
  if (d) {
    cleanupOrphans(logs, true);
    if (loai === 'KHOA') {   // kỳ còn mở: dòng phiếu nào lệch số tính lại (lệnh dở dang…) thì sửa trước khi chốt → chứng từ kỳ khoá khớp số chốt
      var all = uniq(readTable('HangHoa').rows.map(function (i) { return i.maHang; }).concat(readTable('ChiTietPhieu').rows.map(function (l) { return l.maHang; })));
      res.tinhLai = rebuildFor(all).changes;
    }
    var b = balancesAt(d);
    if (b.errors.length) { var e = b.errors[0]; throw fail('VALIDATION', 'Chưa chốt được: đến ngày ' + d + ' còn ' + b.errors.length + ' chỗ tồn/giá trị âm (vd mã ' + e.maHang + (e.soPhieu ? ', phiếu ' + e.soPhieu : '') + '). Lùi ngày khoá về trước chỗ âm (ghi lý do), sửa phiếu, rồi khoá lại', b.errors.slice(0, 20)); }
    var prev = loai !== 'LUI' ? snapshotAt(d, true) : null; lech = prev ? balDiff(prev, b.bal).map(function (z) { z.ngayKhoa = d; return z; }) : [];
    var bm = null;
    if (loai === 'KHOA' && mx && mx > old && d > mx) {   // khoá vượt ngày khoá cao nhất trong lúc đang mở lại: giải trình chênh lệch so với số chốt cũ của ngày đó, chốt lại ngày đó
      bm = balancesAt(mx); var pm = snapshotAt(mx, true);
      if (pm) lech = lech.concat(balDiff(pm, bm.bal).map(function (z) { z.ngayKhoa = mx; return z; }));
    }
    if (lech.length && lyDo.length < LYDO_MIN) throw fail('VALIDATION', 'Khoá lại ngày ' + d + ': ' + lech.length + ' số dư khác lần chốt trước — ghi lý do (ít nhất ' + LYDO_MIN + ' ký tự) để xác nhận', lech.slice(0, 50));
    if (!ev) appendBlock('LichSuKhoaSo', [{ thoiGian: nowIso(), email: u.email, loai: opt.tag || loai, ngayCu: old, ngayMoi: d, lyDo: lyDo, soDuLech: lech.length, requestId: rid, bam: b.bal['#DONG|#'].ghiChu }]);
    var t = nowIso(), mkRows = function (bb, dd) { return Object.keys(bb.bal).sort().map(function (k) { var x = bb.bal[k]; return { ngayKhoa: dd, maHang: x.maHang, kho: x.kho, soLuong: x.soLuong, giaTri: x.giaTri, thoiGian: t, ghiChu: x.ghiChu || '', tk: x.tk || '' }; }); };
    var rows = (bm ? mkRows(bm, mx) : []).concat(mkRows(b, d));
    appendBlock('SoDuKhoaSo', rows); res.soDuChot = rows.length; res.daoGoc = daoGoc(d);
  } else if (!ev) appendBlock('LichSuKhoaSo', [{ thoiGian: nowIso(), email: u.email, loai: loai, ngayCu: old, ngayMoi: '', lyDo: lyDo, soDuLech: '', requestId: rid }]);
  if (d !== old) setCfg('ngayKhoaSo', d);
  var mxc = cfg('ngayKhoaMax');
  if (loai === 'KHOA' && d >= mx) { if (mxc !== d) setCfg('ngayKhoaMax', d); } else if (old && old > mxc) setCfg('ngayKhoaMax', old);   // lùi khoá: nhớ ngày khoá cao nhất
  if (loai === 'KHOA' && d < mx) res.dangMoLai = mx;
  if (!opt.quiet) logs.push({ action: act[loai], doiTuong: 'CauHinh', id: 'ngayKhoaSo', truoc: { ngay: old }, sau: { ngay: d, lyDo: lyDo || undefined, soDuChot: res.soDuChot || undefined, lechLanTruoc: lech.length || undefined, tinhLai: res.tinhLai || undefined } });
  return res;
}
/** So số dư các ngày đã khoá gần nhất (tối đa 12 ngày, ≤ ngày khoá hiện hành) với bộ chốt còn hiệu lực. */
function lockDiff(lock, from) {   // from: chỉ các ngày > from (lùi khoá: phần vẫn còn khoá)
  var ds = uniq(readTable('SoDuKhoaSo').rows.map(function (r) { return r.ngayKhoa; }).filter(function (x) { return x && x <= lock && (!from || x > from); })).sort().reverse().slice(0, 12), out = [];
  ds.forEach(function (x) { var sn = snapshotAt(x); if (!sn) return; balDiff(sn, balancesAt(x).bal).forEach(function (z) { z.ngayKhoa = x; out.push(z); }); });
  return out;
}
function stockRebuild(u, req, logs) {
  FRESH = true;   // tính lại: luôn đọc thẳng sheet, không tin bộ đệm
  var w = readTable('Phieu').warnings.concat(readTable('ChiTietPhieu').warnings);
  if (w.length) throw fail('VALIDATION', 'Sheet phiếu có ' + w.length + ' ô sai kiểu, sửa trước khi tính lại (vd ' + w[0] + ')', null);
  var lock = cfg('ngayKhoaSo'), lech = lock ? lockDiff(lock) : [];
  if (lech.length) {   // kỳ đã khoá ra số khác lúc khoá (sửa tay loại kho / dữ liệu cũ…) → không ghi gì, để kế toán quyết
    logs.push({ action: 'stock.rebuild', doiTuong: 'TonKho', id: '*', truoc: null, sau: { chanKyKhoa: lock, lechSoDu: lech.length } });
    return { chanKyKhoa: true, ngayKhoaSo: lock, lechSoDu: lech.slice(0, 50), ma: 0, tinhLai: 0, loiTonAm: [], lechKyKhoa: [] };
  }
  cleanupOrphans(logs, true);
  var mas = uniq(readTable('HangHoa').rows.map(function (i) { return i.maHang; }).concat(readTable('ChiTietPhieu').rows.map(function (l) { return l.maHang; })));
  if (typeof cabExitSync === 'function') cabExitSync(readTable('HoSoTu').rows.map(function (c) { return c.key; }));   // lần xuất hiện hành của mọi tủ
  var r = rebuildFor(mas);
  logs.push({ action: 'stock.rebuild', doiTuong: 'TonKho', id: '*', truoc: null, sau: { ma: mas.length, tinhLai: r.changes, loi: r.errors.length, lechKyKhoa: r.lechKyKhoa.length ? r.lechKyKhoa.slice(0, 20) : undefined } });
  return { ma: mas.length, tinhLai: r.changes, loiTonAm: r.errors.slice(0, 50), lechKyKhoa: r.lechKyKhoa.slice(0, 50) };
}
function reportNxt(u, req) {
  var from = String(req.from || ''), to = String(req.to || '');
  if (!QValidate.isoDate(from) || !QValidate.isoDate(to) || from > to) return { ok: false, code: 'VALIDATION', error: 'Kỳ báo cáo không hợp lệ' };
  var o = stockOpts(), all = loadVouchers(null), items = mapBy(readRO('HangHoa').rows, 'maHang'), tkOf = QAcc.tkMap(readRO('HangHoa').rows, readRO('NhomHang').rows, readRO('MauSanPham').rows);
  var nm = function (r) { var it = items[r.maHang] || {}; r.ten = it.ten || ''; r.dvt = it.dvt || ''; r.tk = tkOf(r.maHang); return r; };
  var rows = QStock.nxt(all.vouchers, from, to, o).map(nm);   // đợt 4A: + TK kho từng mã, tổng theo TK (kèm 154 dở dang), theo kho
  var wip = QSX.wipReport(all.vouchers, o, from, to);
  return { from: from, to: to, rows: rows, theoTk: QAcc.nxtTk(rows, tkOf, wip), theoKho: QAcc.nxtKho(QAcc.ledger(all.vouchers, o), from, to).map(nm) };
}

// ---------- danh mục đợt ② ----------
function simpleUpsert(n, kf, v, req, logs, act) {
  var cur = findByKey(n, v[kf]);
  if (req.isNew && cur) {   // gửi lại sau khi đã ghi (cùng nội dung) → coi như xong; khác nội dung = trùng mã thật
    var same = Object.keys(v).every(function (k) { return String(v[k] === undefined || v[k] === null ? '' : v[k]) === String(cur[k] === undefined || cur[k] === null ? '' : cur[k]); });
    if (same) return mk(kf, v[kf]);
    throw fail('VALIDATION', 'Mã ' + v[kf] + ' đã có', mk(kf, 'Mã đã tồn tại'));
  }
  putRow(n, v, cur && cur._row);
  logs.push({ action: act, doiTuong: n, id: v[kf], truoc: cur ? strip(cur) : null, sau: v });
  return mk(kf, v[kf]);
}
function warehouseUpsert(u, req, logs) {
  var v = need(QValidate.warehouse(req.warehouse)), cur = findByKey('Kho', v.maKho);
  if (cur && cur.loai !== v.loai && readTable('Phieu').rows.some(function (h) { return h.kho === v.maKho || h.khoDen === v.maKho; }))
    throw fail('VALIDATION', 'Kho ' + v.maKho + ' đã có phiếu — không đổi loại kho được (làm tính lại giá vốn các kỳ đã ghi). Cần kho khác loại thì thêm kho mới', { loai: 'Không đổi được' });
  return simpleUpsert('Kho', 'maKho', v, req, logs, 'warehouse.upsert');
}
function customerUpsert(u, req, logs) { return simpleUpsert('KhachHang', 'maKH', need(QValidate.customer(req.customer)), req, logs, 'customer.upsert'); }
function projectUpsert(u, req, logs) {
  var v = need(QValidate.project(req.project));
  if (v.maKH && !findByKey('KhachHang', v.maKH)) throw fail('VALIDATION', 'Khách hàng ' + v.maKH + ' chưa có', { maKH: 'Chọn khách có sẵn' });
  return simpleUpsert('CongTrinh', 'maCongTrinh', v, req, logs, 'project.upsert');
}
function unitUpsert(u, req, logs) {
  var v = need(QValidate.unit(req.unit)), it = findByKey('HangHoa', v.maHang);
  if (!it) throw fail('VALIDATION', 'Không có mã hàng ' + v.maHang, { maHang: 'Chọn mã có sẵn' });
  if (v.dvtPhu === it.dvt) throw fail('VALIDATION', 'ĐVT phụ trùng ĐVT chính', { dvtPhu: 'Khác ĐVT chính (' + it.dvt + ')' });
  v.id = v.maHang + '|' + v.dvtPhu;
  return simpleUpsert('QuyDoiDVT', 'id', v, req, logs, 'unit.upsert');
}
