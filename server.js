const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const ADMIN_USER = process.env.ADMIN_USER || 'admin@gmail';
const ADMIN_PASS = process.env.ADMIN_PASS || 'dkdev@'; // nên đặt biến môi trường ADMIN_PASS khi chạy thật

const DATA_DIR = path.join(__dirname, 'data');
const UP_DIR = path.join(__dirname, 'uploads');
const DB = path.join(DATA_DIR, 'images.json');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UP_DIR, { recursive: true });

let db = { counter: 0, images: [] };
try { db = JSON.parse(fs.readFileSync(DB, 'utf8')); } catch (e) {}
const save = () => fs.writeFileSync(DB, JSON.stringify(db, null, 2));

const sessions = new Map(); // token -> expiry
const fails = new Map(); // ip -> {n, until}
const TTL = 1000 * 60 * 60 * 12;

const safeEq = (a, b) => {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
};
const getCookie = (req, k) => {
  const m = (req.headers.cookie || '').split(/;\s*/).find(c => c.startsWith(k + '='));
  return m ? decodeURIComponent(m.slice(k.length + 1)) : null;
};
const isAdmin = req => {
  const t = getCookie(req, 'dk_session');
  const exp = t && sessions.get(t);
  if (!exp) return false;
  if (exp < Date.now()) { sessions.delete(t); return false; }
  return true;
};
const needAdmin = (req, res, next) => isAdmin(req) ? next() : res.status(401).json({ error: 'Chưa đăng nhập' });

const upload = multer({
  storage: multer.diskStorage({
    destination: UP_DIR,
    filename: (req, file, cb) => cb(null, Date.now() + '-' + crypto.randomBytes(4).toString('hex') + ({ 'image/png': '.png', 'image/jpeg': '.jpg', 'image/jpg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp' })[file.mimetype])
  }),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /^image\/(png|jpe?g|gif|webp)$/.test(file.mimetype))
});

const app = express();
app.disable('x-powered-by');
app.use(express.json());
app.use('/uploads', express.static(UP_DIR, { maxAge: '7d' }));
app.use(express.static(path.join(__dirname, 'public'), { index: 'index.html', extensions: ['html'] }));
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));

app.get('/api/images', (req, res) => res.json(db.images));
app.get('/api/me', (req, res) => res.json({ admin: isAdmin(req) }));

app.post('/api/login', (req, res) => {
  const ip = req.ip;
  const f = fails.get(ip) || { n: 0, until: 0 };
  if (f.until > Date.now()) return res.status(429).json({ error: 'Thử lại sau vài phút' });
  const { user, pass } = req.body || {};
  if (safeEq(user, ADMIN_USER) && safeEq(pass, ADMIN_PASS)) {
    fails.delete(ip);
    const t = crypto.randomBytes(32).toString('hex');
    sessions.set(t, Date.now() + TTL);
    res.setHeader('Set-Cookie', `dk_session=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${TTL / 1000}`);
    return res.json({ ok: true });
  }
  f.n++;
  if (f.n >= 5) { f.until = Date.now() + 5 * 60 * 1000; f.n = 0; }
  fails.set(ip, f);
  res.status(401).json({ error: 'Sai tên hoặc mật khẩu' });
});

app.post('/api/logout', (req, res) => {
  sessions.delete(getCookie(req, 'dk_session'));
  res.setHeader('Set-Cookie', 'dk_session=; HttpOnly; Path=/; Max-Age=0');
  res.json({ ok: true });
});

// Luôn cấp mã nhỏ nhất còn trống. Khi xoá ảnh DK0001, mã này có thể
// được dùng lại cho ảnh mới; nếu thư viện trống, ảnh tiếp theo luôn là DK0001.
const newId = () => {
  const used = new Set();
  for (const image of db.images) {
    const match = String(image.id || '').match(/^DK(\d+)$/i);
    if (match) used.add(Number(match[1]));
  }
  let next = 1;
  while (used.has(next)) next++;
  db.counter = Math.max(Number(db.counter) || 0, next);
  return 'DK' + String(next).padStart(4, '0');
};

app.post('/api/images', needAdmin, (req, res, next) => {
  upload.single('file')(req, res, err => {
    if (err) return res.status(400).json({ error: 'Ảnh lỗi hoặc quá 15MB' });
    let src;
    if (req.file) src = '/uploads/' + req.file.filename;
    else if (req.body && /^https?:\/\//i.test(req.body.url || '')) src = req.body.url.trim();
    else return res.status(400).json({ error: 'Cần URL (http/https) hoặc file ảnh' });
    const img = { id: newId(), src, createdAt: Date.now() };
    db.images.push(img);
    save();
    res.json(img);
  });
});

app.delete('/api/images/:id', needAdmin, (req, res) => {
  const i = db.images.findIndex(x => x.id === req.params.id);
  if (i < 0) return res.status(404).json({ error: 'Không thấy ảnh' });
  const [img] = db.images.splice(i, 1);
  save();
  if (img.src.startsWith('/uploads/')) fs.unlink(path.join(UP_DIR, path.basename(img.src)), () => {});
  res.json({ ok: true });
});


// ══════════ TẠO / SỬA KEY QUA LINK RIÊNG (bot Zalo cấp link) ══════════
// Luồng: .taokey <ten> / .suakey <ten> trên Zalo -> bot gọi POST /api/bot/link (kèm BOT_SECRET)
// -> web trả link /k/<token> -> bot nhắn riêng link cho người dùng. Link khoá vào 1 IP + 1 thiết bị
// (cookie + user-agent) ở lần mở đầu tiên. Mọi thay đổi được xếp hàng (outbox) để BOT KÉO VỀ và lưu;
// web giữ lại cho tới khi bot ack nên không mất dữ liệu kể cả lúc bot tắt.
//
// ENV: KEYS_FILE, KEY_LOGO_DIR (bản làm việc của web, KHÔNG trỏ vào file của bot), KEY_LAYOUT_DIR (tuỳ chọn, xem trước bảng),
//      BOT_SECRET (bắt buộc, trùng với bot), PUBLIC_URL (vd https://web.cua.ban), TRUST_PROXY=1 nếu sau proxy.
if (process.env.TRUST_PROXY) app.set('trust proxy', process.env.TRUST_PROXY === '1' ? 1 : process.env.TRUST_PROXY);
const KEYS_FILE = process.env.KEYS_FILE || path.join(DATA_DIR, 'keys.json');
const LOGO_DIR = process.env.KEY_LOGO_DIR || path.join(DATA_DIR, 'logokey');
const LINKS_FILE = path.join(DATA_DIR, 'keylinks.json');
const BOT_SECRET = process.env.BOT_SECRET || '';
const PUBLIC_URL = (process.env.PUBLIC_URL || 'http://localhost:' + PORT).replace(/\/+$/, '');
const MAX_BOARD = Number(process.env.KEY_MAX_BOARD) || 200; // ID bảng 1..200; bot sẽ kiểm tra lại theo dữ liệu của bot khi lưu
const LINK_TTL_UNBOUND = 30 * 60 * 1000;      // link chưa ai mở: 30 phút
const LINK_TTL_BOUND = 24 * 60 * 60 * 1000;   // sau khi khoá thiết bị: 24 giờ
fs.mkdirSync(path.dirname(KEYS_FILE), { recursive: true });
fs.mkdirSync(LOGO_DIR, { recursive: true });
if (!BOT_SECRET) console.warn('[KEY] Chưa đặt BOT_SECRET -> bot không thể xin link tạo/sửa key.');

const atomicWrite = (file, obj) => {
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
  fs.renameSync(tmp, file);
};
const readJson = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return {}; } };
const readKeys = () => readJson(KEYS_FILE);
const writeKeys = o => atomicWrite(KEYS_FILE, o);
const sha = v => crypto.createHash('sha256').update(String(v)).digest('hex');
const imgType = b => {
  if (b.length > 12 && b[0] === 0x89 && b.slice(1, 4).toString() === 'PNG') return '.png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return '.jpg';
  if (b.length > 12 && b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP') return '.webp';
  return null;
};
const logoUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
const cleanText = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
const parseBoard = v => { const n = Number(String(v).trim()); return Number.isInteger(n) && n >= 1 && n <= MAX_BOARD ? String(n) : null; };
const validKeyName = n => /^[a-zA-Z0-9]{1,7}$/.test(String(n || ''));
const keyExists = (data, name) => Object.keys(data).some(k => k.toLowerCase() === String(name).toLowerCase());

// ---- kho link (lưu hash của token, không lưu token thô)
const loadLinks = () => {
  const l = readJson(LINKS_FILE), now = Date.now();
  for (const h of Object.keys(l)) if (l[h].exp < now) delete l[h];
  return l;
};
const saveLinks = l => atomicWrite(LINKS_FILE, l);

// ---- hàng đợi đồng bộ về bot: mỗi thay đổi trên web được giữ lại cho tới khi bot xác nhận (ack) đã lưu.
const OUTBOX_FILE = path.join(DATA_DIR, 'outbox.json');
const loadOutbox = () => { const o = readJson(OUTBOX_FILE); return { seq: o.seq || 0, events: Array.isArray(o.events) ? o.events : [] }; };
const emit = ev => { const o = loadOutbox(); o.events.push(Object.assign({ seq: ++o.seq, ts: Date.now() }, ev)); atomicWrite(OUTBOX_FILE, o); };
const hasPending = name => loadOutbox().events.some(e => String(e.key).toLowerCase() === String(name).toLowerCase());
const botAuth = (req, res, next) =>
  (BOT_SECRET && safeEq(req.headers['x-bot-secret'] || '', BOT_SECRET)) ? next() : res.status(401).json({ error: 'unauthorized' });

const rl = new Map();
const limited = (req, tag, max, ms) => {
  const k = tag + ':' + req.ip, now = Date.now(), f = rl.get(k);
  if (!f || f.until < now) { rl.set(k, { n: 1, until: now + ms }); return false; }
  return ++f.n > max;
};

// ---- bot xin link
app.post('/api/bot/link', botAuth, (req, res) => {
  const { action, key, uid } = req.body || {};
  const name = String(key || '').trim();
  const owner = String(uid || '').replace(/\D/g, '');
  if (!['create', 'edit'].includes(action)) return res.status(400).json({ error: 'action không hợp lệ' });
  if (!validKeyName(name)) return res.status(400).json({ error: 'Tên key chỉ gồm chữ/số, tối đa 7 ký tự' });
  if (owner.length < 5) return res.status(400).json({ error: 'uid không hợp lệ' });
  const data = readKeys();
  if (action === 'create' && keyExists(data, name)) return res.status(409).json({ error: 'Key này đã có người dùng' });
  if (action === 'edit' && !data[name]) return res.status(404).json({ error: 'Không tìm thấy key' });
  if (action === 'edit' && hasPending(name)) return res.status(409).json({ error: 'Key đang chờ đồng bộ về bot, thử lại sau ít giây' });
  const links = loadLinks();
  for (const h of Object.keys(links)) { // link mới thay link cũ của cùng key (hoặc cùng người, khi tạo)
    const L = links[h];
    if (L.key.toLowerCase() === name.toLowerCase() || (action === 'create' && L.type === 'create' && L.uid === owner)) delete links[h];
  }
  if (action === 'create') for (const L of Object.values(links)) if (L.type === 'create' && L.key.toLowerCase() === name.toLowerCase()) return res.status(409).json({ error: 'Tên key đang được người khác giữ chỗ' });
  const token = crypto.randomBytes(24).toString('hex');
  const exp = Date.now() + LINK_TTL_UNBOUND;
  links[sha(token)] = { type: action, key: name, uid: owner, exp, bound: null };
  saveLinks(links);
  res.json({ ok: true, url: PUBLIC_URL + '/k/' + token, expiresAt: exp });
});

// ---- xác thực link + khoá 1 IP / 1 thiết bị
const needLink = (req, res, next) => {
  if (limited(req, 'lnk', 120, 60 * 1000)) return res.status(429).json({ error: 'Thao tác quá nhanh, thử lại sau' });
  const links = loadLinks(), h = sha(req.params.token || '');
  const L = links[h];
  if (!L) return res.status(404).json({ error: 'Link không hợp lệ hoặc đã hết hạn. Gõ lại lệnh trên Zalo để lấy link mới.' });
  const ua = sha(req.headers['user-agent'] || '');
  let dev = getCookie(req, 'dk_dev');
  if (!L.bound) { // lần mở đầu tiên: khoá thiết bị này
    dev = crypto.randomBytes(16).toString('hex');
    L.bound = { ip: req.ip, dev: sha(dev), ua };
    L.exp = Date.now() + LINK_TTL_BOUND;
    saveLinks(links);
    res.setHeader('Set-Cookie', `dk_dev=${dev}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${LINK_TTL_BOUND / 1000}${req.secure ? '; Secure' : ''}`);
  } else if (L.bound.ip !== req.ip || !dev || !safeEq(sha(dev), L.bound.dev) || L.bound.ua !== ua) {
    return res.status(403).json({ error: 'Link này đã gắn với thiết bị/mạng khác. Gõ lại lệnh trên Zalo để lấy link mới.' });
  }
  req.link = L; req.linkHash = h; req.links = links;
  next();
};
const needEdit = (req, res, next) => {
  const k = readKeys()[req.link.key];
  if (req.link.type !== 'edit' || !k) return res.status(409).json({ error: 'Key chưa được tạo' });
  req.keyData = k; next();
};
const publicKey = (name, k) => ({
  key: name, ct: k.ct, ct2: k.ct2, idbang: k.idbang,
  hasLogo: !!(k.logo && fs.existsSync(k.logo))
});

// ---- API đồng bộ cho bot (bot là nơi giữ dữ liệu chính)
// Bot gửi trạng thái hiện tại của key lên web trước khi sửa (web chỉ giữ bản làm việc).
app.put('/api/bot/key/:key', botAuth, (req, res) => {
  const name = String(req.params.key || '');
  if (!validKeyName(name)) return res.status(400).json({ error: 'Tên key không hợp lệ' });
  if (hasPending(name)) return res.status(409).json({ error: 'Key đang chờ đồng bộ về bot' });
  const b = req.body || {};
  const data = readKeys();
  const k = data[name] || (data[name] = { logo: '', ctvs: [], threads: [] });
  k.ct = cleanText(b.ct, 40) || 'FREE FIRE VN';
  k.ct2 = cleanText(b.ct2, 20) || 'FREE FIRE VN';
  k.idbang = cleanText(b.idbang, 8) || '1';
  k.admins = (Array.isArray(b.admins) ? b.admins : []).map(x => String(x).replace(/\D/g, '')).filter(Boolean);
  if (!b.hasLogo && k.logo) { try { fs.unlinkSync(k.logo); } catch (e) {} k.logo = ''; }
  writeKeys(data);
  res.json({ ok: true });
});
// Bot gửi file logo hiện tại (raw bytes) để trang sửa key hiển thị đúng.
app.put('/api/bot/logo/:key', botAuth, express.raw({ type: () => true, limit: '6mb' }), (req, res) => {
  const name = String(req.params.key || ''), data = readKeys(), k = data[name];
  if (!k || !Buffer.isBuffer(req.body)) return res.status(400).json({ error: 'Thiếu key hoặc dữ liệu' });
  const ext = imgType(req.body);
  if (!ext) return res.status(400).json({ error: 'Không phải ảnh hợp lệ' });
  for (const f of fs.readdirSync(LOGO_DIR)) if (f.startsWith(name + '.')) fs.unlinkSync(path.join(LOGO_DIR, f));
  k.logo = path.join(LOGO_DIR, name + ext);
  fs.writeFileSync(k.logo, req.body);
  writeKeys(data);
  res.json({ ok: true });
});
// Bot kéo các thay đổi chưa đồng bộ, lưu xong thì ack để web xoá khỏi hàng đợi.
app.get('/api/bot/pull', botAuth, (req, res) => res.json({ events: loadOutbox().events.slice(0, 100) }));
app.post('/api/bot/ack', botAuth, (req, res) => {
  const upTo = Number((req.body || {}).upTo) || 0, o = loadOutbox();
  o.events = o.events.filter(e => e.seq > upTo);
  atomicWrite(OUTBOX_FILE, o);
  res.json({ ok: true, left: o.events.length });
});
app.get('/api/bot/logo/:key', botAuth, (req, res) => {
  const k = readKeys()[String(req.params.key || '')];
  if (!k || !k.logo || !fs.existsSync(k.logo)) return res.sendStatus(404);
  res.set('Cache-Control', 'no-store').sendFile(path.resolve(k.logo));
});

app.get('/key', (req, res) => res.type('html').send('<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font:16px system-ui;background:#080b12;color:#f2f5fa;padding:32px"><h2>Tạo / sửa key</h2><p>Gõ <b>.taokey &lt;tên&gt;</b> hoặc <b>.suakey &lt;tên&gt;</b> trên Zalo để nhận link riêng.</p>'));
app.get('/k/:token', (req, res) => res.sendFile(path.join(__dirname, 'public', 'key.html')));

// Bảng = ảnh trong data/images.json: DK0005 -> bảng 5.
const boardSrc = id => { const m = db.images.find(i => parseInt(String(i.id).replace(/\D/g, ''), 10) === Number(id)); return m && m.src; };
const listBoards = () => db.images.map(i => parseBoard(String(i.id).replace(/\D/g, '').replace(/^0+/, ''))).filter(Boolean).sort((a, b) => a - b);
app.get('/api/k/:token', needLink, (req, res) => {
  const L = req.link, base = { mode: L.type, key: L.key, maxBoard: MAX_BOARD, preview: true, boards: listBoards() };
  if (L.type === 'create') return res.json(Object.assign(base, { ct: '', ct2: '', idbang: '1', hasLogo: false }));
  const k = readKeys()[L.key];
  if (!k) return res.status(404).json({ error: 'Key không còn tồn tại' });
  res.json(Object.assign(base, publicKey(L.key, k)));
});

app.get('/api/key-board/:id', (req, res) => {
  const src = boardSrc(parseBoard(req.params.id));
  src ? res.redirect(src) : res.sendStatus(404);
});

app.post('/api/k/:token/create', needLink, (req, res) => {
  const L = req.link;
  if (L.type !== 'create') return res.status(409).json({ error: 'Key đã được tạo' });
  const b = req.body || {};
  const idbang = parseBoard(b.idbang || '1');
  if (!idbang) return res.status(400).json({ error: `ID bảng phải từ 1 đến ${MAX_BOARD}` });
  const ct = cleanText(b.ct, 40), ct2 = cleanText(b.ct2, 20);
  if (!ct || !ct2) return res.status(400).json({ error: 'Nhập tên custom và tên viết tắt' });
  const data = readKeys();
  if (keyExists(data, L.key)) return res.status(409).json({ error: 'Key này đã có người dùng' });
  data[L.key] = { ct, ct2, idbang, logo: '', admins: [L.uid], ctvs: [], threads: [] };
  writeKeys(data);
  emit({ op: 'create', key: L.key, ct, ct2, idbang, admin: L.uid });
  req.links[req.linkHash].type = 'edit'; // link tiếp tục dùng để sửa key vừa tạo
  saveLinks(req.links);
  res.json(publicKey(L.key, data[L.key]));
});

app.put('/api/k/:token', needLink, needEdit, (req, res) => {
  const b = req.body || {};
  const data = readKeys(), k = data[req.link.key];
  const ct = cleanText(b.ct, 40), ct2 = cleanText(b.ct2, 20);
  // giữ nguyên được ID bảng đặc biệt của bot (vd "b12") nếu người dùng không đổi
  const idbang = parseBoard(b.idbang) || (String(b.idbang).trim() === String(k.idbang) ? String(k.idbang) : null);
  if (!ct || !ct2) return res.status(400).json({ error: 'Nhập tên custom và tên viết tắt' });
  if (!idbang) return res.status(400).json({ error: `ID bảng phải từ 1 đến ${MAX_BOARD}` });
  Object.assign(k, { ct, ct2, idbang });
  writeKeys(data);
  emit({ op: 'update', key: req.link.key, ct, ct2, idbang });
  res.json(publicKey(req.link.key, k));
});

app.post('/api/k/:token/logo', needLink, needEdit, (req, res) => {
  logoUpload.single('file')(req, res, err => {
    if (err || !req.file) return res.status(400).json({ error: 'Cần ảnh PNG/JPG/WEBP tối đa 5MB' });
    const ext = imgType(req.file.buffer);
    if (!ext) return res.status(400).json({ error: 'File không phải ảnh PNG/JPG/WEBP hợp lệ' });
    const name = req.link.key, data = readKeys(), k = data[name];
    for (const f of fs.readdirSync(LOGO_DIR)) if (f.startsWith(name + '.') || f.startsWith(name + '_nobg.')) fs.unlinkSync(path.join(LOGO_DIR, f));
    const file = path.join(LOGO_DIR, name + ext);
    fs.writeFileSync(file, req.file.buffer);
    k.logo = file;
    writeKeys(data);
    emit({ op: 'logo', key: name });
    res.json(publicKey(name, k));
  });
});

app.get('/api/k/:token/logo', needLink, needEdit, (req, res) => {
  const k = req.keyData;
  if (!k.logo || !fs.existsSync(k.logo)) return res.sendStatus(404);
  res.set('Cache-Control', 'no-store').sendFile(path.resolve(k.logo));
});

app.delete('/api/k/:token/logo', needLink, needEdit, (req, res) => {
  const data = readKeys(), k = data[req.link.key];
  if (k.logo) try { fs.unlinkSync(k.logo); } catch (e) {}
  k.logo = ''; // bot tự dùng logo mặc định NTMT
  writeKeys(data);
  emit({ op: 'logo_remove', key: req.link.key });
  res.json(publicKey(req.link.key, k));
});

app.listen(PORT, () => console.log('DK Studio chạy tại http://localhost:' + PORT));
