const express = require("express");
const multer = require("multer");
const sqlite = require("node:sqlite");
const crypto = require("node:crypto");
const path = require("path");
const fs = require("fs");

const Database = sqlite.Database || sqlite.DatabaseSync;
const app = express();
const PORT = process.env.PORT || 3000;

const baseDataDir = process.env.DATA_DIR || __dirname;
const uploadDir = path.join(baseDataDir, "uploads");
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const db = new Database(path.join(baseDataDir, "music.db"));
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    author_name TEXT NOT NULL,
    username TEXT NOT NULL,
    caption TEXT NOT NULL,
    image_url TEXT,
    likes INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS tracks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    title TEXT NOT NULL,
    artist TEXT NOT NULL,
    username TEXT,
    track_type TEXT NOT NULL,
    audio_url TEXT NOT NULL,
    terms_version TEXT NOT NULL,
    terms_accepted INTEGER NOT NULL DEFAULT 1,
    terms_accepted_at TEXT NOT NULL,
    likes INTEGER NOT NULL DEFAULT 0,
    reports INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL
  );
`);

try { db.exec("ALTER TABLE tracks ADD COLUMN user_id INTEGER"); } catch {}
try { db.exec("ALTER TABLE tracks ADD COLUMN username TEXT"); } catch {}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, key] = stored.split(":");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return crypto.timingSafeEqual(Buffer.from(key, "hex"), Buffer.from(hash, "hex"));
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const uniqueName = `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;
    cb(null, uniqueName);
  },
});

const uploadAudio = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith("audio/")) cb(null, true);
    else cb(new Error("Only audio files (MP3, WAV, M4A, OGG) are allowed."));
  },
});

const uploadImage = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith("image/")) cb(null, true);
    else cb(new Error("Only image files (JPG, PNG, WEBP) are allowed."));
  },
});

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));
app.use("/uploads", express.static(uploadDir));

function attachUser(req, _res, next) {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
  if (token) {
    const session = db.prepare("SELECT user_id FROM sessions WHERE token = ?").get(token);
    if (session) {
      req.user = db
        .prepare("SELECT id, username, display_name FROM users WHERE id = ?")
        .get(session.user_id);
      req.token = token;
    }
  }
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: "Please log in as a member first." });
  }
  next();
}

app.use(attachUser);

app.post("/api/auth/register", (req, res) => {
  const { username, displayName, password } = req.body;
  const cleanUser = (username || "").trim().toLowerCase().replace(/[^a-z0-9_]/g, "");
  const cleanName = (displayName || "").trim();

  if (cleanUser.length < 3 || !cleanName || (password || "").length < 4) {
    return res.status(400).json({
      error: "Username (min 3 letters/numbers), display name, and password (min 4 chars) are required.",
    });
  }

  const existing = db.prepare("SELECT id FROM users WHERE username = ?").get(cleanUser);
  if (existing) {
    return res.status(400).json({ error: "That username is already taken." });
  }

  const now = new Date().toISOString();
  const info = db
    .prepare("INSERT INTO users (username, display_name, password_hash, created_at) VALUES (?, ?, ?, ?)")
    .run(cleanUser, cleanName, hashPassword(password), now);

  const token = crypto.randomBytes(24).toString("hex");
  db.prepare("INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)").run(
    token,
    info.lastInsertRowid,
    now
  );

  res.status(201).json({
    token,
    user: { id: Number(info.lastInsertRowid), username: cleanUser, display_name: cleanName },
  });
});

app.post("/api/auth/login", (req, res) => {
  const { username, password } = req.body;
  const cleanUser = (username || "").trim().toLowerCase();
  const user = db.prepare("SELECT * FROM users WHERE username = ?").get(cleanUser);

  if (!user || !verifyPassword(password || "", user.password_hash)) {
    return res.status(401).json({ error: "Invalid username or password." });
  }

  const token = crypto.randomBytes(24).toString("hex");
  db.prepare("INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)").run(
    token,
    user.id,
    new Date().toISOString()
  );

  res.json({
    token,
    user: { id: user.id, username: user.username, display_name: user.display_name },
  });
});

app.get("/api/auth/me", (req, res) => {
  res.json({ user: req.user || null });
});

app.post("/api/auth/logout", requireAuth, (req, res) => {
  db.prepare("DELETE FROM sessions WHERE token = ?").run(req.token);
  res.json({ ok: true });
});

app.get("/api/posts", (_req, res) => {
  const posts = db.prepare("SELECT * FROM posts ORDER BY id DESC").all();
  res.json(posts);
});

app.post("/api/posts", requireAuth, uploadImage.single("image"), (req, res) => {
  const caption = (req.body.caption || "").trim();
  if (!caption && !req.file) {
    return res.status(400).json({ error: "Write a caption or attach a photo." });
  }

  const imageUrl = req.file ? `/uploads/${req.file.filename}` : null;
  const now = new Date().toISOString();

  const info = db
    .prepare(
      "INSERT INTO posts (user_id, author_name, username, caption, image_url, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    )
    .run(req.user.id, req.user.display_name, req.user.username, caption, imageUrl, now);

  const post = db.prepare("SELECT * FROM posts WHERE id = ?").get(info.lastInsertRowid);
  res.status(201).json(post);
});

app.post("/api/posts/:id/like", requireAuth, (req, res) => {
  const id = Number(req.params.id);
  db.prepare("UPDATE posts SET likes = likes + 1 WHERE id = ?").run(id);
  const post = db.prepare("SELECT id, likes FROM posts WHERE id = ?").get(id);
  if (!post) return res.status(404).json({ error: "Post not found." });
  res.json(post);
});

app.get("/api/tracks", (_req, res) => {
  const tracks = db
    .prepare("SELECT * FROM tracks WHERE status = 'active' ORDER BY id DESC")
    .all();
  res.json(tracks);
});

app.post("/api/tracks", requireAuth, uploadAudio.single("audio"), (req, res) => {
  try {
    const { title, trackType, termsAccepted } = req.body;

    if (termsAccepted !== "true") {
      if (req.file) fs.unlinkSync(req.file.path);
      return res
        .status(400)
        .json({ error: "You must accept the Creator Terms & Conditions." });
    }

    if (!title || !req.file) {
      if (req.file) fs.unlinkSync(req.file.path);
      return res
        .status(400)
        .json({ error: "Track title and audio file are required." });
    }

    const now = new Date().toISOString();
    const audioUrl = `/uploads/${req.file.filename}`;

    const info = db
      .prepare(`
        INSERT INTO tracks (
          user_id, title, artist, username, track_type, audio_url,
          terms_version, terms_accepted, terms_accepted_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'v1.0', 1, ?, ?)
      `)
      .run(
        req.user.id,
        title.trim(),
        req.user.display_name,
        req.user.username,
        (trackType || "Original Song").trim(),
        audioUrl,
        now,
        now
      );

    const newTrack = db
      .prepare("SELECT * FROM tracks WHERE id = ?")
      .get(info.lastInsertRowid);

    res.status(201).json(newTrack);
  } catch (err) {
    res.status(500).json({ error: err.message || "Upload failed." });
  }
});

app.post("/api/tracks/:id/like", requireAuth, (req, res) => {
  const id = Number(req.params.id);
  db.prepare("UPDATE tracks SET likes = likes + 1 WHERE id = ?").run(id);
  const track = db.prepare("SELECT id, likes FROM tracks WHERE id = ?").get(id);
  if (!track) return res.status(404).json({ error: "Track not found." });
  res.json(track);
});

app.post("/api/tracks/:id/report", requireAuth, (req, res) => {
  const id = Number(req.params.id);
  db.prepare("UPDATE tracks SET reports = reports + 1 WHERE id = ?").run(id);
  db.prepare(
    "UPDATE tracks SET status = 'under_review' WHERE id = ? AND reports >= 3"
  ).run(id);
  const track = db
    .prepare("SELECT id, reports, status FROM tracks WHERE id = ?")
    .get(id);
  if (!track) return res.status(404).json({ error: "Track not found." });
  res.json(track);
});

app.use((err, _req, res, _next) => {
  res.status(400).json({ error: err.message || "Bad request." });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Active running at http://localhost:${PORT}`);
});
