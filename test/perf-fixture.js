// Dữ liệu lớn cho test hiệu năng (đợt 4A, D4-1): N tủ (mặc định 2.000) với phiếu nhập mua, xuất SX, nhập TP, xuất bán,
// lịch sử serial, hồ sơ tủ, lắp đặt, phiếu bảo hành + xuất bảo hành — ghi THẲNG vào sheet giả lập (dựng qua API sẽ mất hàng phút),
// đúng định dạng các dòng mà máy chủ tự ghi (xem test/sx-fixture.js). giaTriKho dòng xuất để trống → "Tính lại tồn" tự điền.
const QSchema = require('../core/schema.js');
const { plant } = require('./sx-fixture.js');

const BOM = [['VO', 1, 3200000], ['CB40', 1, 450000], ['CB6', 1, 180000], ['LOGO', 1, 4150000], ['CONT', 2, 620000], ['DEN', 5, 45000], ['CT', 1, 160000], ['DOM', 3, 55000], ['PK', 1, 350000]];
const pad = (n, w) => String(n).padStart(w, '0');
function day(i, n) { const d = new Date(Date.UTC(2026, 0, 5) + Math.floor(i * 320 / n) * 864e5); return d.toISOString().slice(0, 10); }
const plus = (d, k) => new Date(Date.parse(d + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10);

function bigPlant(nTu = 2000) {
  const x = plant(); x.tpl();
  const a = x.a, put = (n, o) => a.sheets[n].appendRow(QSchema.toRow(n, o));
  const T = '2026-12-01T00:00:00.000Z', me = 'maivulam2020@gmail.com';
  let stt = Number(a.raw['seq:stt'] || 0); const seq = {}; const no = pre => pre + '-2026-' + pad(seq[pre] = (seq[pre] || 0) + 1, 5);
  const head = (o) => put('Phieu', Object.assign({ stt: ++stt, khoDen: '', maNCC: '', maKH: '', maCongTrinh: '', phieuGoc: '', daDao: false, trangThai: 'HOAN_TAT', nguoiGiaoNhan: '', lyDo: '', soCTGoc: '', ngayCTGoc: '', tongTien: 0, ghiChu: '', nguoiTao: me, thoiGian: T, requestId: 'perf' + stt, hieuLuc: '', soLSX: '', kho: 'KHO' }, o));
  const line = (so, dong, ma, q, o = {}) => put('ChiTietPhieu', Object.assign({ soPhieu: so, dong, maHang: ma, dvt: 'cái', soLuongCT: q, heSo: 1, soLuong: q, donGia: '', thanhTien: '', giaTriKho: '', slSoSach: '', slThucTe: '', dongGoc: '', serials: '', chenhLechGV: '', serialsDoi: '' }, o));
  const hist = (so, key, ma, from, to, khoTu, khoDen) => put('LichSuSerial', { soPhieu: so, key, maHang: ma, from, to, khoTu, khoDen, thoiGian: T });
  const nL = Math.ceil(nTu / 10); let tuNo = 0, pbhNo = 0, ldNo = 0;
  for (let i = 0; i < nL; i++) {
    const d = day(i, nL), lsx = 'LSX-2026-' + pad(i + 1, 5), k = Math.min(10, nTu - i * 10);
    const logos = Array.from({ length: k }, (_, j) => 'LP' + pad(i, 4) + pad(j, 2)), tus = [];
    // nhập mua đủ linh kiện cho lệnh + dự phòng contactor cho bảo hành
    const pn = no('PN'); let tong = 0;
    BOM.forEach(([m, q, g], j) => { const sl = q * k + (m === 'CONT' ? 3 : 0); tong += sl * g; line(pn, j + 1, m, sl, { donGia: g, thanhTien: sl * g, giaTriKho: sl * g, serials: m === 'LOGO' ? JSON.stringify(logos) : '' }); });
    head({ soPhieu: pn, loai: 'NHAP_MUA', ngay: d, maNCC: 'NCC1', tongTien: tong });
    logos.forEach(z => hist(pn, 'SIEMENS|' + z, 'LOGO', '', 'TRONG_KHO', '', 'KHO'));
    put('LenhSX', { soLSX: lsx, ngay: d, maMau: 'TU-2N', phienBan: 1, maHang: 'TU-DKCS-2N', soLuong: k, maKH: 'TN', maCongTrinh: 'PDG', canCuCheTao: 'BV', kho: 'KHO', trangThai: 'HOAN_TAT', ghiChu: '', nguoiTao: me, thoiGian: T, lyDoHuy: '', requestId: 'perfL' + i });
    const xs = no('XS');
    BOM.forEach(([m, q], j) => line(xs, j + 1, m, q * k, { serials: m === 'LOGO' ? JSON.stringify(logos) : '' }));
    head({ soPhieu: xs, loai: 'XUAT_SX', ngay: d, lyDo: 'Xuất linh kiện cho sản xuất', soCTGoc: lsx, ngayCTGoc: d, soLSX: lsx });
    logos.forEach(z => hist(xs, 'SIEMENS|' + z, 'LOGO', 'TRONG_KHO', 'DA_LAP', 'KHO', ''));
    put('ChiPhiLSX', { id: 'CP' + pad(i + 1, 6), soLSX: lsx, ngay: d, loai: 'NC_TRUC_TIEP', soTien: 1500000 * k, soCTGoc: '', ngayCTGoc: '', ghiChu: 'Nhân công', nguoiTao: me, thoiGian: T, requestId: 'perfC' + i });
    const nt = no('NT'), dn = plus(d, 1);
    for (let j = 0; j < k; j++) tus.push('LV-TUDKCS2N-2026-' + pad(++tuNo, 4));
    line(nt, 1, 'TU-DKCS-2N', k, { dvt: 'tủ', serials: JSON.stringify(tus) });
    head({ soPhieu: nt, loai: 'NHAP_TP', ngay: dn, lyDo: 'Nhập kho thành phẩm', soCTGoc: lsx, ngayCTGoc: d, soLSX: lsx });
    // bán 2 phiếu × 5 tủ
    const dx = plus(d, 2), sold = {};
    for (let h = 0; h < k; h += 5) {
      const px = no('PX'), part = tus.slice(h, h + 5);
      line(px, 1, 'TU-DKCS-2N', part.length, { dvt: 'tủ', serials: JSON.stringify(part) });
      head({ soPhieu: px, loai: 'XUAT_BAN', ngay: dx, maKH: 'TN', maCongTrinh: 'PDG' });
      part.forEach(t => { sold[t] = px; hist(px, 'LAVIPCO|' + t, 'TU-DKCS-2N', 'TRONG_KHO', 'DA_BAN', 'KHO', ''); });
    }
    tus.forEach((t, j) => {
      hist(nt, 'LAVIPCO|' + t, 'TU-DKCS-2N', '', 'TRONG_KHO', '', 'KHO');
      put('Serial', { key: 'SIEMENS|' + logos[j], hang: 'Siemens', serial: logos[j], maHang: 'LOGO', trangThai: 'DA_LAP', kho: '', capNhat: T, serialCha: 'LAVIPCO|' + t });
      put('Serial', { key: 'LAVIPCO|' + t, hang: 'LAVIPCO', serial: t, maHang: 'TU-DKCS-2N', trangThai: 'DA_BAN', kho: '', capNhat: T, serialCha: '' });
      put('HoSoTu', { serial: t, key: 'LAVIPCO|' + t, soLSX: lsx, maHang: 'TU-DKCS-2N', maMau: 'TU-2N', phienBan: 1, soPhieuNhap: nt, ngayNhap: dn, bomThucTe: '[]', serialCon: JSON.stringify(['SIEMENS|' + logos[j]]), kichThuoc: '', ghiChu: '', kcsDat: true, lanKiemCuoi: 1, soPXX: '', trangThai: 'NHAP_KHO', ngayXuat: dx, phieuXuat: sold[t], lichSu: '' });
      put('LapDat', { id: 'LD' + pad(++ldNo, 6), serial: t, key: 'LAVIPCO|' + t, maHang: 'TU-DKCS-2N', loai: 'BAN_GIAO', ngay: plus(dx, 1), maKH: 'TN', maCongTrinh: 'PDG', diaChi: 'Tuyến ' + i, tenTaiCT: '', viDo: '', kinhDo: '', thangBH: '', soBBBG: '', ghiChu: '', nguoiGhi: me, thoiGian: T, requestId: 'perfD' + ldNo, ngayXuat: dx, phieuXuat: sold[t], lyDoHuy: '' });
      if (j % 4 === 0) {   // 1/4 số tủ có phiếu bảo hành; nửa trong đó thay contactor (phiếu xuất bảo hành)
        const so = 'BH-2026-' + pad(++pbhNo, 5), dt = plus(dx, 3); let xb = '';
        if (j % 8 === 0) { xb = no('XB'); line(xb, 1, 'CONT', 1); head({ soPhieu: xb, loai: 'XUAT_BH', ngay: dt, maKH: 'TN', maCongTrinh: 'PDG', lyDo: 'Bảo hành ' + so + ' — tủ ' + t, soCTGoc: so, ngayCTGoc: dt }); }
        put('PhieuBaoHanh', { soPBH: so, serial: t, key: 'LAVIPCO|' + t, maHang: 'TU-DKCS-2N', serialTu: t, ngay: dt, nguoiBao: '', moTaLoi: 'Lỗi contactor', tinhTrangBH: 'TRONG_BH', hanBH: plus(dx, 364), trangThai: xb ? 'HOAN_THANH' : 'TIEP_NHAN', nguyenNhan: '', ketQua: '', ngayDong: xb ? dt : '', thayThe: xb ? JSON.stringify([{ maHang: 'CONT', soLuong: 1, serialMoi: [], serialCu: [], ngay: dt, hinhThuc: 'BAO_HANH', soPhieuXuat: xb, soPhieuLoi: '' }]) : '', soPhieuXuat: xb, soPhieuLoi: '', nguoiTiepNhan: me, nguoiXuLy: '', thoiGian: T, ghiChu: '', requestId: 'perfB' + pbhNo, thienChi: '', soLuong: '', phieuGoc: '', maKH: 'TN', phiSua: '', hinhThuc: '', huyThay: '' });
      }
    });
  }
  a.raw['seq:stt'] = String(stt); Object.keys(seq).forEach(p => { a.raw['seq:PH:' + p + ':2026'] = String(seq[p]); });
  a.raw['seq:PBH:2026'] = String(pbhNo); a.raw['seq:LAPDAT'] = String(ldNo); a.raw['seq:LSX:2026'] = String(nL); a.raw['seq:CPLSX'] = String(nL);
  Object.keys(a.raw).filter(k => k.indexOf('ver:') === 0).forEach(k => { a.raw[k] = 'perf' + Math.random().toString(36).slice(2); });   // bỏ bộ đệm bảng (đã ghi thẳng sheet)
  return { ...x, nTu };
}
module.exports = { bigPlant };
