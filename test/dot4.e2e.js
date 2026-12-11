// E2E đợt 4A (v0.6.0): vai trò Kế toán (menu, thanh dưới, chỉ đọc, thấy giá), báo cáo kế toán (chọn kỳ nhanh, N-X-T theo mã/kho/TK,
// thẻ kho S09, sổ chi tiết S07, giá vốn KH/CT, biên bản khoá sổ — màn hình + in A4 + Excel), phiếu in có bút toán TT133 + ngày chứng từ gốc khi đảo,
// khoá năm / mở lại năm (QT), kho lỗi dạng thẻ trên điện thoại + cảnh báo kiểm kê kho lỗi. Máy tính 1366 + điện thoại 390. Chạy: node test/dot4.e2e.js
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const { ready, rid, jwt } = require('./gas-mock.js');
const DOCS = path.join(__dirname, '..', 'docs'), SHOTS = process.env.SHOTS || '/tmp/qlhh-shots'; fs.mkdirSync(SHOTS, { recursive: true });
const KT = 'ketoan@gmail.com', NV = 'nv@gmail.com';
const api = ready({ [NV]: 'NHAP_LIEU', [KT]: 'KE_TOAN' });
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  let f = path.join(DOCS, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html';
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(b); });
}).listen(8774);
const BASE = 'http://localhost:8774/';
const fails = []; const ok = (c, m) => { console.log((c ? '✓ ' : '✗ ') + m); if (!c) fails.push(m); };
const s0 = api.login(); const W = (action, o) => { const r = api.post({ action, session: s0, requestId: rid(), ...o }); if (!r.ok) throw new Error(action + ' ' + JSON.stringify(r)); return r.data; };

// ---------- dữ liệu dựng sẵn qua API ----------
W('group.upsert', { group: { maNhom: 'VT', ten: 'Vật tư', tk: '152' } });
W('item.upsert', { isNew: true, item: { maHang: 'CONT', ten: 'Contactor 3P 40A', dvt: 'cái', nhom: 'VT' } });
W('item.upsert', { isNew: true, item: { maHang: 'DEN-LED', ten: 'Đèn LED 100W', dvt: 'bộ', thangBH: 24 } });
W('supplier.upsert', { isNew: true, supplier: { maNCC: 'NCC1', ten: 'Cty Thiết bị điện' } });
W('customer.upsert', { isNew: true, customer: { maKH: 'TN', ten: 'CP QLVH Chiếu sáng ĐT Tây Ninh' } });
W('project.upsert', { isNew: true, project: { maCongTrinh: 'PDG', ten: 'Hẻm 20 Phan Đình Giót', maKH: 'TN' } });
const pn25 = W('voucher.create', { voucher: { loai: 'NHAP_MUA', ngay: '2025-12-10', kho: 'KHO', maNCC: 'NCC1', lines: [{ maHang: 'DEN-LED', soLuongCT: 20, gia: 1000000 }, { maHang: 'CONT', soLuongCT: 10, gia: 620000 }] } }).soPhieu;
const px25 = W('voucher.create', { voucher: { loai: 'XUAT_BAN', ngay: '2025-12-15', kho: 'KHO', maKH: 'TN', maCongTrinh: 'PDG', lines: [{ maHang: 'DEN-LED', soLuongCT: 2 }] } }).soPhieu;
const da25 = W('voucher.reverse', { phieuGoc: px25, ngay: '2025-12-20', lyDo: 'Xuất nhầm khách' }).soPhieu;
const pxM = W('voucher.create', { voucher: { loai: 'XUAT_BAN', ngay: S_TODAY(), kho: 'KHO', maKH: 'TN', maCongTrinh: 'PDG', lines: [{ maHang: 'DEN-LED', soLuongCT: 3 }] } }).soPhieu;
W('voucher.create', { voucher: { loai: 'NHAP_HANG_LOI', ngay: S_TODAY(), kho: 'KHO-LOI', maKH: 'TN', lyDo: 'Khách gửi sửa đèn', lines: [{ maHang: 'DEN-LED', soLuongCT: 2 }] } });
W('voucher.create', { voucher: { loai: 'NHAP_HANG_LOI', ngay: S_TODAY(), kho: 'KHO-LOI', lyDo: 'Thu hồi contactor', lines: [{ maHang: 'CONT', soLuongCT: 1 }] } });
const kk25 = W('voucher.create', { voucher: { loai: 'KIEM_KE', ngay: '2025-12-28', kho: 'KHO', lyDo: 'Kiểm kê cuối năm', lines: [{ maHang: 'CONT', slThucTe: 9 }] } }).soPhieu;
W('period.lockYear', { nam: 2025 });
const vnTime = iso => { const d = new Date(Date.parse(iso) + 7 * 3600e3).toISOString(); return d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) + ' ' + d.slice(11, 16); };
const lockAt = vnTime(api.sheets.LichSuKhoaSo.d[1][0]);
function S_TODAY() { return new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10); }

const OWNER = api.st.email;
async function page(b, vp, email = OWNER) {
  const ctx = await b.newContext({ viewport: vp, serviceWorkers: 'block', hasTouch: vp.width < 900, acceptDownloads: true });
  const p = await ctx.newPage();
  p.on('pageerror', e => { console.log('JS lỗi: ' + e.message); fails.push('JS lỗi: ' + e.message); });
  p._dlgs = []; p.on('dialog', dg => { p._dlgs.push(dg.message()); dg.accept(); });
  await p.addInitScript(() => { window.print = () => { window.__printHTML = (document.getElementById('printArea') || {}).innerHTML; }; });
  await p.route('https://script.google.com/**', async rt => rt.fulfill({ contentType: 'application/json', body: api.doPost({ postData: { contents: rt.request().postData() } }).t }));
  await p.route('https://accounts.google.com/**', async rt => { const u = new URL(rt.request().url()); api.st.email = email; api.st.nonce = u.searchParams.get('nonce'); await rt.fulfill({ status: 302, headers: { location: BASE + '#id_token=' + jwt(api.st.nonce) + '&state=LAVIPCO' } }); });
  await p.goto(BASE); await p.waitForSelector('#loginBtn'); await p.click('#loginBtn');
  await p.waitForFunction(() => window.QLHH_DEBUG && window.QLHH_DEBUG.data, null, { timeout: 10000 });
  return p;
}
const closed = p => p.waitForFunction(() => !document.querySelector('#dlg').open, null, { timeout: 8000 }).then(() => true).catch(() => false);
const toast = p => p.$$eval('.toast', ts => ts.map(t => t.textContent).join(' | '));
const dlgT = p => p.textContent('#dlg');
const settle = p => p.waitForTimeout(350);
const noOverflow = p => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && (!document.querySelector('#dlg').open || document.querySelector('#dlg').scrollWidth <= innerWidth + 1));
const printed = async (p, sel) => { await p.evaluate(() => { window.__printHTML = ''; }); await p.click(sel); await p.waitForFunction(() => window.__printHTML, null, { timeout: 5000 }).catch(() => {}); return p.evaluate(() => window.__printHTML || ''); };
const openV = async (p, so) => { await p.goto(BASE + '#/phieu'); await settle(p); await p.evaluate(s => { window.QLHH_DEBUG.voucherView ? window.QLHH_DEBUG.voucherView(s) : null; }, so); await p.waitForFunction(s => document.querySelector('#dlg').open && document.querySelector('#dlg h2').textContent.includes(s), so, { timeout: 8000 }); };
/* Bản in vừa khổ A4 (duyệt vòng 1 KTH-B3): dựng lại HTML bản in với app.css ở chế độ in, rộng = vùng in A4 (dọc 175 mm, ngang 270 mm). */
async function fits(b, h) {
  const land = /size:A4 landscape/.test(h), w = Math.floor((land ? 270 : 175) * 96 / 25.4);
  const q = await (await b.newContext({ viewport: { width: w, height: 900 } })).newPage();
  await q.setContent(`<html><head><link rel="stylesheet" href="${BASE}app.css"></head><body class="printing"><div id="printArea">${h}</div></body></html>`); await q.emulateMedia({ media: 'print' }); await q.waitForTimeout(150);
  const r = await q.evaluate(() => { const pv = document.querySelector('.pv'); return { pv: pv.scrollWidth, cw: document.documentElement.clientWidth, t: [...document.querySelectorAll('.pv table')].map(t => t.getBoundingClientRect().right) }; });
  await q.context().close(); return r.pv <= r.cw + 1 && r.t.every(x => x <= r.cw + 1);
}
const run = async p => { const k = await p.getAttribute('#rOut', 'data-n'); await p.click('#rRun'); await p.waitForFunction(k => { const o = document.querySelector('#rOut'); return o && o.getAttribute('data-n') !== k; }, k, { timeout: 8000 }); await settle(p); };

(async () => {
  const b = await chromium.launch();
  // ================= máy tính — Kế toán =================
  {
    const p = await page(b, { width: 1366, height: 860 }, KT);
    const nav = await p.textContent('.nav');
    ok(nav.includes('Báo cáo') && !nav.includes('Người dùng'), 'Kế toán: menu có Báo cáo, không có Người dùng');
    ok((await p.textContent('.me')).includes('Kế toán'), 'hiện vai trò Kế toán');
    await p.goto(BASE + '#/kho'); await settle(p);
    ok(!(await p.$('#newV')) && !(await p.$('#khoAdm')) && (await p.textContent('#main')).includes('Giá trị tồn'), 'Tồn kho: không có Lập phiếu / Kho & khoá sổ, có giá trị tồn');
    await p.goto(BASE + '#/hang'); await settle(p); ok(!(await p.$('#addItem')), 'Danh mục: không có Thêm hàng');
    // phiếu: xem có tiền, không có nút đảo; in có bút toán TT133
    await openV(p, pn25);
    const vt = await dlgT(p); ok(vt.includes('Tổng') && !(await p.$('#vRev')) && !(await p.$('#vRet')), 'Kế toán: phiếu có tổng tiền, không có nút đảo / khách trả');
    let h = await printed(p, '#vPrint');
    ok(h.includes('Mẫu số 01 - VT') && h.includes('133/2016/TT-BTC') && h.includes('Định khoản') && /152[\s\S]*331/.test(h) && /156[\s\S]*331/.test(h), 'phiếu nhập in: dòng mẫu TT133 + bảng Nợ/Có (152, 156 / 331)');
    ok(h.includes('6.200.000') && h.includes('20.000.000'), 'Nợ/Có tách theo TK kho với số tiền');
    ok(await fits(b, h), 'in phiếu nhập vừa khổ A4');
    await p.click('[data-x]'); await closed(p);
    await openV(p, kk25); h = await printed(p, '#vPrint');
    ok(h.includes('Mẫu số 05 - VT') && h.includes('Theo sổ sách') && h.includes('Thành tiền') && h.includes('Phẩm chất') && h.includes('Kém phẩm chất') && h.includes('620.000'), 'C4 biên bản kiểm kê 05-VT: cột thành tiền + phẩm chất');
    ok(await fits(b, h), 'in 05-VT vừa khổ A4');
    await p.click('[data-x]'); await closed(p);
    await openV(p, da25); h = await printed(p, '#vPrint');
    ok(h.includes('PHIẾU XUẤT KHO (ĐẢO)') && h.includes('Theo chứng từ số: ' + px25) && h.includes('15/12/2025') && /632[\s\S]*156/.test(h) && h.includes('-2.000.000'), 'phiếu đảo in: ngày chứng từ gốc + bút toán ghi âm');
    await p.click('[data-x]'); await closed(p);
    // báo cáo
    await p.goto(BASE + '#/baocao'); await p.waitForSelector('#rRun');
    ok((await p.textContent('#main')).includes('Tháng trước') && !!(await p.$('[data-pre="quy"]')), 'chọn kỳ nhanh: tháng này / tháng trước / quý / năm / tuỳ chọn');
    await p.click('[data-pre="nam"]'); await run(p);
    ok((await p.textContent('#rOut')).includes('DEN-LED') && (await p.textContent('#rOut')).includes('152'), 'N-X-T theo mã (năm nay) có cột TK');
    await p.click('[data-mode="tk"]'); await run(p);
    let o = await p.textContent('#rOut'); ok(o.includes('156') && o.includes('Hàng hoá') && o.includes('154'), 'N-X-T theo tài khoản (152/153/154/155/156)');
    h = await printed(p, '#rPrint'); ok(h.includes('NHẬP – XUẤT – TỒN') && h.includes('Kế toán trưởng'), 'in A4 N-X-T theo TK'); ok(await fits(b, h), 'in N-X-T theo TK vừa khổ');
    await p.click('[data-mode="kho"]'); await run(p); o = await p.textContent('#rOut'); ok(o.includes('Kho chính') && o.includes('Kho hàng lỗi') && o.includes('Điều chỉnh BQ'), 'N-X-T theo kho (cột điều chỉnh BQ giữa kho)');
    ok(await fits(b, await printed(p, '#rPrint')), 'in N-X-T theo kho vừa khổ');
    await p.click('[data-mode="ma"]'); await run(p); ok(await fits(b, await printed(p, '#rPrint')), 'in N-X-T theo mã vừa khổ'); await p.click('[data-mode="kho"]'); await run(p);
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#rXls')]); ok(dl.suggestedFilename().endsWith('.xlsx'), 'Excel N-X-T theo kho');
    await p.click('[data-tab="thekho"]'); await p.fill('#f_rma', 'DEN-LED'); await p.selectOption('#f_rkho', 'KHO'); await p.click('[data-pre="tuy"]'); await p.fill('#f_rfrom', '2025-12-01'); await p.fill('#f_rto', S_TODAY()); await run(p);
    o = await p.textContent('#rOut'); ok(o.includes(pn25) && o.includes(da25) && o.includes('Số tồn đầu kỳ'), 'Thẻ kho: các chứng từ + tồn đầu kỳ');
    h = await printed(p, '#rPrint'); ok(h.includes('THẺ KHO') && h.includes('S09-DNN') && h.includes('Ký xác nhận'), 'in Thẻ kho mẫu S09-DNN'); ok(await fits(b, h), 'KTH-B3 in Thẻ kho vừa khổ (không mất cột ký xác nhận)');
    await p.click('[data-tab="soct"]'); await p.fill('#f_rma', 'DEN-LED'); await run(p);
    o = await p.textContent('#rOut'); ok(o.includes('331') && o.includes('632') && o.includes('1.000.000'), 'Sổ chi tiết: TK đối ứng + đơn giá');
    h = await printed(p, '#rPrint'); ok(h.includes('SỔ CHI TIẾT') && h.includes('S07-DNN') && h.includes('TK đối ứng'), 'in Sổ chi tiết mẫu S07-DNN'); ok(await fits(b, h), 'in S07 vừa khổ');
    ok(await p.$eval(`#rOut tr[data-so="${da25}"]`, (tr, d) => tr.cells[1].textContent.includes(d), '20/12/2025').catch(() => false), 'C3 S07: cột Ngày tháng chứng từ là ngày phiếu đảo (20/12/2025), ngày hạch toán ghi chú');
    await p.click('[data-tab="giavon"]'); await run(p);
    o = await p.textContent('#rOut'); ok(o.includes('CP QLVH Chiếu sáng ĐT Tây Ninh') && o.includes('3.000.000'), 'Giá vốn theo khách: 3 đèn × 1.000.000');
    ok(o.includes('Đối chiếu TK 632'), 'C5 dòng đối chiếu TK 632'); ok(await fits(b, await printed(p, '#rPrint')), 'in giá vốn vừa khổ');
    await p.click('[data-tab="khoaso"]'); await p.fill('#f_rks', '2025-12-31'); await run(p);
    o = await p.textContent('#rOut'); ok(o.includes('Khoá năm') && o.includes(da25) && o.includes('156'), 'Biên bản khoá sổ: loại khoá năm, số dư theo TK, phiếu đảo trong kỳ');
    h = await printed(p, '#rPrint'); ok(h.includes('BIÊN BẢN KHOÁ SỔ') && h.includes('31/12/2025') && h.includes(da25), 'in Biên bản khoá sổ'); ok(await fits(b, h), 'in biên bản vừa khổ');
    ok(h.includes(lockAt) && h.includes('giờ Việt Nam'), 'KTH-C3 biên bản ghi giờ Việt Nam (' + lockAt + ')');
    await p.click('[data-tab="nhatky"]'); await run(p); o = await p.textContent('#rOut'); ok(o.includes('Khoá năm') && o.includes('period.lockYear'), 'C6 Kế toán xem lịch sử khoá sổ + nhật ký');
    await p.screenshot({ path: SHOTS + '/d4-kt-baocao.png', fullPage: true });
    ok(await noOverflow(p), 'máy tính: báo cáo không tràn ngang');
    await p.close();
  }
  // ================= máy tính — Quản trị: khoá năm / mở lại năm =================
  {
    const p = await page(b, { width: 1366, height: 860 });
    await p.goto(BASE + '#/kho'); await settle(p); await p.click('#khoAdm'); await p.waitForSelector('#yearB');
    ok((await dlgT(p)).includes('Khoá năm') && (await dlgT(p)).includes('Mở lại năm'), 'Kho & khoá sổ: có Khoá năm / Mở lại năm');
    await p.click('#reopenB'); await p.waitForSelector('#f_xacNhan');
    await p.fill('#f_lyDo', 'Điều chỉnh theo kiểm toán năm 2025'); await p.fill('#f_xacNhan', '2024'); await p.click('#dlgOk'); await settle(p);
    ok(/đúng số năm/.test(await p.textContent('#dlgMsg')), 'mở lại năm: gõ sai năm → báo lỗi, không đóng');
    await p.fill('#f_xacNhan', '2025'); await p.click('#dlgOk'); ok(await closed(p), 'mở lại năm 2025');
    ok(/Đã mở lại năm 2025/.test(await toast(p)), 'thông báo đã mở lại năm');
    await settle(p); await p.click('#khoAdm'); await p.waitForSelector('#yearB'); await p.click('#yearB'); await p.waitForSelector('#f_nam');
    await p.fill('#f_lyDo', 'Khoá lại sau điều chỉnh'); await p.click('#dlgOk'); ok(await closed(p), 'khoá năm 2025 lại'); ok(/Đã khoá năm 2025/.test(await toast(p)), 'thông báo khoá năm');
    await p.goto(BASE + '#/nhom'); await settle(p); await p.click('[data-g="VT"]'); await p.waitForSelector('#f_tk');
    ok(await p.inputValue('#f_tk') === '152', 'form nhóm hàng có TK kho'); await p.click('[data-x]'); await closed(p);
    await p.goto(BASE + '#/nguoidung'); await settle(p); ok((await p.textContent('#main')).includes('Kế toán'), 'danh sách người dùng hiện vai trò Kế toán');
    await p.close();
  }
  // ================= máy tính — Nhập liệu =================
  {
    const p = await page(b, { width: 1366, height: 860 }, NV);
    ok(!(await p.textContent('.nav')).includes('Báo cáo'), 'Nhập liệu: không có menu Báo cáo');
    await p.goto(BASE + '#/baocao'); await settle(p); ok(!(await p.$('#rRun')), 'Nhập liệu: vào #/baocao bị đưa về trang khác');
    await openV(p, pn25); const h = await printed(p, '#vPrint');
    ok(h.includes('Định khoản') && !h.includes('20.000.000') && !h.includes('6.200.000'), 'Nhập liệu in phiếu: có bút toán gợi ý, không có số tiền');
    await p.click('[data-x]'); await closed(p);
    await p.goto(BASE + '#/kho'); await settle(p); await p.click('[data-km="DEN-LED"]'); await p.waitForSelector('#kTK');
    await p.click('#kTK'); await p.waitForSelector('#f_tkKho'); await p.selectOption('#f_tkKho', 'KHO'); await p.fill('#f_tkFrom', '2025-12-01'); await p.click('#dlgOk'); await p.waitForSelector('#tkOut table');
    const t = await p.textContent('#tkOut'); ok(t.includes(pn25) && !/1\.000\.000/.test(t), 'Nhập liệu: thẻ kho từ trang tồn kho (chỉ số lượng)');
    await p.close();
  }
  // ================= điện thoại 390 =================
  {
    const p = await page(b, { width: 390, height: 844 }, KT);
    ok((await p.textContent('.bnav')).includes('Báo cáo'), 'điện thoại: thanh dưới của Kế toán có Báo cáo');
    await p.click('.bnav a[href="#/baocao"]'); await p.waitForSelector('#rRun'); await p.click('[data-pre="nam"]'); await run(p);
    ok(await noOverflow(p), 'điện thoại: trang báo cáo không tràn ngang');
    ok(await p.$$eval('.rpbar .chips', cs => cs.every(c => c.scrollWidth <= c.clientWidth + 1)), 'KTH-C1 điện thoại: hàng chọn báo cáo/kỳ xuống dòng, không cuộn ẩn');
    await p.click('[data-tab="thekho"]'); await p.fill('#f_rma', 'DEN-LED'); await p.selectOption('#f_rkho', 'KHO'); await run(p);
    ok(await p.$eval('#rOut', o => { const t = o.querySelector('table'); return !!t && t.scrollWidth <= o.clientWidth + 1; }), 'KTH-C2 điện thoại: thẻ kho vừa màn hình (ẩn cột phụ)');
    await p.click('[data-tab="soct"]'); await run(p);
    ok(await p.$eval('#rOut', o => { const t = o.querySelector('table'); return !!t && t.scrollWidth <= o.clientWidth + 1; }), 'KTH-C2 điện thoại: sổ chi tiết vừa màn hình');
    await p.goto(BASE + '#/kho'); await settle(p); await p.click('#loiRM'); await p.waitForSelector('.loicard');
    const lt = await dlgT(p); ok(lt.includes('Hàng giữ hộ khách') && lt.includes('CP QLVH Chiếu sáng ĐT Tây Ninh'), 'kho lỗi: mục hàng giữ hộ khách riêng');
    ok((await p.$$('.loicard')).length >= 2 && await noOverflow(p), 'kho lỗi ≤ 600px: dạng thẻ, không tràn ngang');
    await p.screenshot({ path: SHOTS + '/d4-phone-loi.png' });
    await p.close();
    const q = await page(b, { width: 390, height: 844 }, NV);
    await q.goto(BASE + '#/phieu'); await settle(q); await q.click('#newV, #newVM >> visible=true'); await q.click('[data-t="KIEM_KE"]'); await q.waitForSelector('#vLines');
    await q.selectOption('#f_kho', 'KHO-LOI'); await settle(q);
    ok(await q.isVisible('#kkLoi') && /trừ vào hàng của công ty trước/.test(await q.textContent('#kkLoi')) && /bồi thường ngoài phần mềm/.test(await q.textContent('#kkLoi')), 'kiểm kê kho lỗi: cảnh báo thiếu hụt trừ hàng công ty trước, hàng khách bồi thường ngoài phần mềm');
    await q.selectOption('#f_kho', 'KHO'); await settle(q); ok(!(await q.isVisible('#kkLoi')), 'kiểm kê kho thường: không hiện cảnh báo');
    ok(await noOverflow(q), 'điện thoại: phiếu kiểm kê không tràn');
    await q.close();
  }
  await b.close(); srv.close();
  console.log(fails.length ? '\nCÓ ' + fails.length + ' LỖI' : '\nTẤT CẢ ĐẠT'); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); srv.close(); process.exit(1); });
