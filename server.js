const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const Database = require('better-sqlite3');
let archiverLoader;
async function getArchiver() {
  if (!archiverLoader) {
    archiverLoader = import('archiver').then((mod) => mod.default || mod);
  }
  return archiverLoader;
}

const app = express();
const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const STORAGE_ROOT = process.env.STORAGE_ROOT ? path.resolve(process.env.STORAGE_ROOT) : ROOT;
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(STORAGE_ROOT, 'data');
const UPLOAD_DIR = process.env.UPLOAD_DIR ? path.resolve(process.env.UPLOAD_DIR) : path.join(STORAGE_ROOT, 'uploads');
const PUBLIC_DIR = path.join(ROOT, 'public');

for (const dir of [DATA_DIR, UPLOAD_DIR, PUBLIC_DIR]) fs.mkdirSync(dir, { recursive: true });

const db = new Database(path.join(DATA_DIR, 'app.sqlite'));
db.pragma('journal_mode = WAL');
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  relative_path TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS auth_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  action TEXT NOT NULL,
  ip TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL
);
`);

function logAction(userId, action, req) {
  db.prepare('INSERT INTO auth_logs (user_id, action, ip, user_agent) VALUES (?, ?, ?, ?)')
    .run(userId || null, action, req.ip, req.headers['user-agent'] || '');
}

function safeUser(user) {
  if (!user) return null;
  return { id: user.id, email: user.email, created_at: user.created_at };
}

function requireAuth(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ error: 'Bạn cần đăng nhập.' });
  next();
}

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(session({
  secret: process.env.SESSION_SECRET || 'change-this-secret-in-production',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', maxAge: 1000 * 60 * 60 * 24 * 7 }
}));
app.use(express.static(PUBLIC_DIR));
app.use('/uploads', requireAuth, express.static(UPLOAD_DIR));

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const userDir = path.join(UPLOAD_DIR, String(req.session.userId));
    fs.mkdirSync(userDir, { recursive: true });
    cb(null, userDir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${Date.now()}-${crypto.randomUUID()}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024, files: 500 },
  fileFilter: (req, file, cb) => {
    if (!file.mimetype.startsWith('image/')) return cb(new Error('Chỉ cho phép upload file hình ảnh.'));
    cb(null, true);
  }
});

app.get('/api/me', (req, res) => {
  if (!req.session.userId) return res.json({ user: null });
  const user = db.prepare('SELECT id, email, created_at FROM users WHERE id = ?').get(req.session.userId);
  res.json({ user: safeUser(user) });
});

app.post('/api/signup', async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (!email || !email.includes('@')) return res.status(400).json({ error: 'Email không hợp lệ.' });
  if (password.length < 6) return res.status(400).json({ error: 'Mật khẩu phải có ít nhất 6 ký tự.' });
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) return res.status(409).json({ error: 'Email đã được đăng ký.' });
  const passwordHash = await bcrypt.hash(password, 12);
  const result = db.prepare('INSERT INTO users (email, password_hash) VALUES (?, ?)').run(email, passwordHash);
  req.session.userId = result.lastInsertRowid;
  logAction(result.lastInsertRowid, 'SIGN_UP', req);
  res.json({ user: { id: result.lastInsertRowid, email } });
});

app.post('/api/login', async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    logAction(user ? user.id : null, 'LOGIN_FAILED', req);
    return res.status(401).json({ error: 'Email hoặc mật khẩu không đúng.' });
  }
  req.session.userId = user.id;
  logAction(user.id, 'LOGIN', req);
  res.json({ user: safeUser(user) });
});

app.post('/api/logout', requireAuth, (req, res) => {
  const userId = req.session.userId;
  logAction(userId, 'LOGOUT', req);
  req.session.destroy(() => res.json({ ok: true }));
});

app.post('/api/upload', requireAuth, upload.array('images', 500), (req, res) => {
  const insert = db.prepare(`INSERT INTO images (user_id, original_name, stored_name, mime_type, size_bytes, relative_path)
    VALUES (?, ?, ?, ?, ?, ?)`);
  const rows = [];
  const trx = db.transaction((files) => {
    for (const file of files) {
      const relativePath = file.originalname.includes('/') ? file.originalname : null;
      const info = insert.run(req.session.userId, path.basename(file.originalname), file.filename, file.mimetype, file.size, relativePath);
      rows.push({ id: info.lastInsertRowid, name: path.basename(file.originalname), size: file.size });
    }
  });
  trx(req.files || []);
  res.json({ uploaded: rows.length, files: rows });
});

app.get('/api/images', requireAuth, (req, res) => {
  const images = db.prepare(`SELECT id, original_name, stored_name, mime_type, size_bytes, relative_path, created_at
    FROM images WHERE user_id = ? ORDER BY created_at DESC, id DESC`).all(req.session.userId);
  res.json({ images: images.map(img => ({ ...img, url: `/uploads/${req.session.userId}/${img.stored_name}` })) });
});

app.delete('/api/images/:id', requireAuth, (req, res) => {
  const image = db.prepare('SELECT * FROM images WHERE id = ? AND user_id = ?').get(req.params.id, req.session.userId);
  if (!image) return res.status(404).json({ error: 'Không tìm thấy ảnh.' });
  const fullPath = path.join(UPLOAD_DIR, String(req.session.userId), image.stored_name);
  if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
  db.prepare('DELETE FROM images WHERE id = ? AND user_id = ?').run(req.params.id, req.session.userId);
  res.json({ ok: true });
});

app.get('/api/download-all', requireAuth, async (req, res) => {
  const images = db.prepare('SELECT * FROM images WHERE user_id = ? ORDER BY id ASC').all(req.session.userId);
  if (!images.length) return res.status(404).json({ error: 'Chưa có ảnh để tải.' });

  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', 'attachment; filename="all-images.zip"');

  const archiver = await getArchiver();
  const archive = archiver('zip', { zlib: { level: 9 } });
  archive.on('error', err => res.status(500).end(err.message));
  archive.pipe(res);

  const usedNames = new Set();
  for (const img of images) {
    const fullPath = path.join(UPLOAD_DIR, String(req.session.userId), img.stored_name);
    if (!fs.existsSync(fullPath)) continue;
    let name = img.relative_path || img.original_name;
    name = name.replace(/^[/\\]+/, '').replace(/\.\./g, '_');
    if (usedNames.has(name)) name = `${img.id}-${name}`;
    usedNames.add(name);
    archive.file(fullPath, { name });
  }
  archive.finalize();
});

app.get('/api/logs', requireAuth, (req, res) => {
  const logs = db.prepare('SELECT action, ip, user_agent, created_at FROM auth_logs WHERE user_id = ? ORDER BY id DESC LIMIT 100')
    .all(req.session.userId);
  res.json({ logs });
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(400).json({ error: err.message || 'Có lỗi xảy ra.' });
});

app.listen(PORT, '0.0.0.0', () => console.log(`Image Vault running on port ${PORT}`));
