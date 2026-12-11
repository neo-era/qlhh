// Môi trường Apps Script giả lập (Sheet trong bộ nhớ) — dùng chung cho test backend & e2e.
// Mô phỏng cả việc Sheets TỰ ĐỔI KIỂU khi ghi: chuỗi số → số, chuỗi ngày → Date (trừ cột định dạng '@').
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const BACKEND_FILES = ['core/auth.js', 'core/idem.js', 'core/schema.js', 'core/validate.js', 'core/perm.js', 'core/price.js', 'core/stock.js', 'core/serial.js', 'core/sx.js', 'core/bh.js', 'core/acc.js', 'backend/Code.gs', 'backend/Kho.gs', 'backend/SanXuat.gs', 'backend/BaoHanh.gs', 'backend/KeToan.gs'];

function env(tokeninfo, ownerEmail = 'MaiVuLam2020@gmail.com', shared) {
  // shared: dùng chung Sheet/Properties/Cache giữa 2 "tiến trình" (mỗi env có biến toàn cục riêng như 2 lần chạy Apps Script)
  const sheets = shared ? shared.sheets : {}, props = shared ? shared.props : {}, cache = shared ? shared.cache : {}, reads = shared ? shared.reads : {};
  const hold = {};
  const calls = shared ? shared.calls : { setValues: 0, getValues: 0, appendRow: 0, cellsR: 0, cellsW: 0 };   // đếm lệnh gọi Sheet (đợt 4A: test hiệu năng theo số lệnh gọi, không chỉ thời gian Node)
  const cnt = (k, v) => { calls[k]++; if (v) calls[k === 'setValues' || k === 'appendRow' ? 'cellsW' : 'cellsR'] += v.length * ((v[0] && v[0].length) || 0); return v; };
  // Mô phỏng Sheets: "'abc" → lưu 'abc' dạng văn bản; "=..." ở ô thường → CHẠY công thức (ở đây trả 'CONG_THUC_DA_CHAY' để test bắt rò rỉ)
  const conv = (v, txt) => { if (typeof v !== 'string') return v; if (v[0] === "'") return v.slice(1); if (txt) return v; if (/^=/.test(v)) return 'CONG_THUC_DA_CHAY'; if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v); if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return new Date(v + 'T00:00:00Z'); return v; };
  const colIdx = a => { const m = String(a).match(/^([A-Z]+)/); return m ? m[1].split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : 0; };   // A=0 … Z=25, AA=26 …
  const mk = n => {
    const s = {
      n, d: [], txt: {},
      appendRow(r) { cnt('appendRow', [r]); this.d.push(r.map((v, i) => conv(v, this.txt[i]))); },
      getLastRow() { return this.d.length; },
      getLastColumn() { return this.d.reduce((m, r) => Math.max(m, r.length), 0); },
      setFrozenRows() {}, clear() { this.d = []; }, getName() { return n; },
      prot: null, getProtections() { return this.prot ? [this.prot] : []; }, protect() { const me = this; return me.prot = { warn: false, desc: '', setDescription(x) { this.desc = x; return this; }, setWarningOnly(x) { this.warn = x; return this; } }; },
      getDataRange() { const me = this; reads[n] = (reads[n] || 0) + 1; return { getValues: () => cnt('getValues', me.d.map(r => r.slice())) }; },
      getRange(r, c, nr, nc) {
        const me = this;
        if (typeof r === 'string') { const [a, b] = r.split(':'), c0 = colIdx(a), c1 = colIdx(b || a), r0 = Number((a.match(/\d+$/) || [])[0]) || 1; return { setNumberFormat: f => { for (let i = c0; i <= c1; i++) me.txt[i] = f === '@'; }, getValues: () => { reads[n + '#col'] = (reads[n + '#col'] || 0) + 1; return cnt('getValues', Array.from({ length: Math.max(0, me.d.length - r0 + 1) + 3 }, (_, i) => Array.from({ length: c1 - c0 + 1 }, (_, j) => { const row = me.d[r0 - 1 + i] || []; const v = row[c0 + j]; return v === undefined ? '' : v; }))); } }; }
        nr = nr || 1; nc = nc || 1;
        return {
          getValues: () => cnt('getValues', Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => { const row = me.d[r - 1 + i] || []; const v = row[c - 1 + j]; return v === undefined ? '' : v; }))),
          setValues: v => cnt('setValues', v) && v.forEach((row, i) => { const t = me.d[r - 1 + i] || (me.d[r - 1 + i] = []); row.forEach((x, j) => t[c - 1 + j] = conv(x, me.txt[c - 1 + j])); }),
          setNumberFormat: f => { for (let j = 0; j < nc; j++) me.txt[c - 1 + j] = f === '@'; },
          createTextFinder: t => ({ matchEntireCell: () => ({ matchCase: function () { return this; }, findNext: () => { for (let i = r - 1; i < r - 1 + nr; i++) for (let j = c - 1; j < c - 1 + nc; j++) if (me.d[i] && String(me.d[i][j]) === t) return { getRow: () => i + 1 }; return null; } }) }),
          getNumRows: () => nr
        };
      }
    };
    return sheets[n] = s;
  };
  const b64 = x => Buffer.from(typeof x === 'string' ? Buffer.from(x, 'utf8') : Buffer.from(x.map(b => b & 255))).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
  const G = {
    SpreadsheetApp: { getActive: () => ({ getSheetByName: n => sheets[n] || null, insertSheet: mk }), flush() {}, ProtectionType: { SHEET: 'SHEET', RANGE: 'RANGE' } },
    Session: { getEffectiveUser: () => ({ getEmail: () => ownerEmail }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => props[k] = String(v), getProperties: () => ({ ...props }), setProperties: o => { for (const k in o) props[k] = String(o[k]); }, deleteProperty: k => { delete props[k]; } }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(), sleep() {}, Charset: { UTF_8: 'utf8' }, DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (a, s) => [...crypto.createHash('sha256').update(s).digest()],
      computeHmacSha256Signature: (m, k) => [...crypto.createHmac('sha256', k).update(m).digest()],
      base64EncodeWebSafe: b64,
      base64DecodeWebSafe: s => [...Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64')],
      newBlob: b => ({ getDataAsString: () => Buffer.from(b).toString('utf8') })
    },
    UrlFetchApp: { fetch: () => tokeninfo() },
    CacheService: { getScriptCache: () => ({ get: k => (k in cache ? cache[k] : null), put: (k, v) => { if (String(v).length > 100000) throw new Error('Argument too large: value'); cache[k] = String(v); }, remove: k => { delete cache[k]; },
      getAll: ks => { const o = {}; ks.forEach(k => { if (k in cache) o[k] = cache[k]; }); return o; }, putAll: o => { for (const k in o) { if (String(o[k]).length > 100000) throw new Error('Argument too large'); cache[k] = String(o[k]); } }, removeAll: ks => ks.forEach(k => delete cache[k]) }) },
    LockService: { getScriptLock: () => ({ tryLock: () => { const h = hold.api && hold.api.onLock; if (h) { hold.api.onLock = null; h(); } return true; }, releaseLock() {} }) },   // onLock: chen 1 tiến trình khác chạy trọn TRƯỚC khi lệnh này có khoá
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ t, setMimeType() { return this; } }) },
    Logger: { log() {} }, console: { error() {}, log() {} }
  };
  const src = BACKEND_FILES.map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n') + '\nreturn {setup,doPost,rotateSessionKey};';
  const names = Object.keys(G);
  const api = new Function(...names, 'module', 'Buffer', src)(...names.map(k => G[k]), undefined, undefined);
  Object.assign(api, { sheets, raw: props, cache, reads, calls }); hold.api = api;
  api.post = o => JSON.parse(api.doPost({ postData: { contents: JSON.stringify(o) } }).t);
  return api;
}

// Google tokeninfo giả: trả claims với email/nonce thay đổi được
function google(state) {
  return () => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify({ aud: 'CID', iss: 'https://accounts.google.com', exp: String(Math.floor(Date.now() / 1000) + 600), email: state.email, email_verified: 'true', nonce: state.nonce }) });
}
// Dựng máy chủ + đăng nhập sẵn các vai trò
function ready(users = {}) {
  const st = { email: 'maivulam2020@gmail.com', nonce: '' };
  const a = env(google(st)); a.setup(); a.raw.CLIENT_ID = 'CID';
  for (const [email, role] of Object.entries(users)) a.sheets.NguoiDung.appendRow([email, '', role, 'HOAT_DONG', '']);
  a.login = (email = 'maivulam2020@gmail.com') => { st.email = email; st.nonce = a.post({ action: 'auth.nonce' }).data.nonce; const r = a.post({ action: 'auth.login', idToken: jwt(st.nonce) }); return r.ok ? r.data.session : r; };
  a.st = st;
  a.twin = () => { const b = env(google(st), undefined, { sheets: a.sheets, props: a.raw, cache: a.cache, reads: a.reads, calls: a.calls }); b.post = o => JSON.parse(b.doPost({ postData: { contents: JSON.stringify(o) } }).t); return b; };
  return a;
}
// idToken giả dạng JWT (phần thân chứa nonce) — máy chủ đọc nonce trước khi gọi Google
const jwt = (nonce) => 'h.' + Buffer.from(JSON.stringify({ nonce, r: Math.random() })).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') + '.s';
let n = 0; const rid = () => 'req-' + (++n).toString().padStart(8, '0') + '-' + Math.random().toString(36).slice(2, 6);
module.exports = { env, google, ready, rid, jwt, BACKEND_FILES };
