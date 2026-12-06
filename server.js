require('dotenv').config();
const express = require('express');
const session = require('express-session');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const rateLimit = require('express-rate-limit');
const nodemailer = require('nodemailer');
const { Pool } = require('pg');
const PgSession = require('connect-pg-simple')(session);

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'data.json');
const VOTES_LOG_FILE = path.join(__dirname, 'votes-backup.log');
const DATABASE_URL = (process.env.DATABASE_URL || '').trim();

let pool = null;
if (DATABASE_URL) {
  const isLocalDb = /localhost|127\.0\.0\.1/i.test(DATABASE_URL);
  pool = new Pool({
    connectionString: DATABASE_URL,
    ssl: isLocalDb ? false : { rejectUnauthorized: false }
  });
}

// ═══════════════════════════════════════════════════════
// 🔒 RATE LIMITING — Protección contra spam/bots (sin bloquear estáticos ni votos reales)
// ═══════════════════════════════════════════════════════
const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutos
  max: 1500,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiadas peticiones. Intentá de nuevo en unos minutos.' }
});

const voteLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minuto
  max: 90,
  message: { error: 'Demasiados votos en poco tiempo. Esperá un momento.' }
});

const adminLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, // 10 minutos
  max: 30,
  message: { error: 'Acceso bloqueado temporalmente. Intentá en 10 minutos.' }
});

app.set('trust proxy', 1);

// ═══════════════════════════════════════════════════════
// 🔧 CONFIGURACIÓN DE KICK OAUTH
// ═══════════════════════════════════════════════════════
const KICK_CONFIG = {
  clientId:     process.env.KICK_CLIENT_ID     || '',
  clientSecret: process.env.KICK_CLIENT_SECRET || '',
  redirectUri:  process.env.KICK_REDIRECT_URI  || 'http://localhost:3000/auth/kick/callback',
  authUrl:      'https://id.kick.com/oauth/authorize',
  tokenUrl:     'https://id.kick.com/oauth/token',
  userUrl:      'https://api.kick.com/public/v1/users',
  scope:        'user:read'
};

// ═══════════════════════════════════════════════════════
// 🛠️ MIDDLEWARE
// ═══════════════════════════════════════════════════════

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());
app.use('/api', generalLimiter);
app.use('/auth', generalLimiter);

const SESSION_SECRET = process.env.SESSION_SECRET || crypto
  .createHash('sha256')
  .update(`${process.env.ADMIN_PASSWORD || 'lurker2026'}:${process.env.KICK_CLIENT_SECRET || 'local'}`)
  .digest('hex');

const sessionConfig = {
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    maxAge: 24 * 60 * 60 * 1000,
    httpOnly: true,
    sameSite: 'lax'
  }
};

if (pool) {
  sessionConfig.store = new PgSession({
    pool,
    tableName: 'session',
    createTableIfMissing: true
  });
}

app.use(session(sessionConfig));

let dbInitPromise = null;
function ensureDbInitialized() {
  if (!dbInitPromise) {
    dbInitPromise = initDatabase().catch(err => {
      dbInitPromise = null;
      throw err;
    });
  }
  return dbInitPromise;
}

app.use(['/api', '/auth'], async (req, res, next) => {
  try {
    await ensureDbInitialized();
    next();
  } catch (err) {
    console.error('Error inicializando base de datos:', err);
    res.status(500).json({ error: 'Error conectando con la base de datos' });
  }
});

// ═══════════════════════════════════════════════════════
// 📦 BASE DE DATOS (archivo JSON)
// ═══════════════════════════════════════════════════════

function createSlots(categoryId, count) {
  const slots = [];
  for (let i = 1; i <= count; i++) {
    slots.push({ id: categoryId * 100 + i, name: `Nominado ${i}` });
  }
  return slots;
}

function getDefaultData() {
  return {
    config: {
      votingOpen: true,
      adminPassword: "lurker2026",
      sevenTvSetId: "",
      sevenTvEmotes: [
        { name: "Fondo", url: "/emotes/emote-1.png" }
      ]
    },
    categories: [
      // ── STREAMERS Y EVENTOS ──
      {
        id: 1, name: "Streamer del Año", emote: "/emotes/emote-2.png", type: "streamer", description: "El o la mejor streamer de la comunidad",
        nominees: [
          { id: 101, name: "adrianmts", socials: { kick: "https://kick.com/adrianmts", instagram: "https://www.instagram.com/adrian03k/" } },
          { id: 102, name: "funes7", socials: { instagram: "https://www.instagram.com/thiagofunes__/" } },
          { id: 103, name: "matumorel", socials: { instagram: "https://www.instagram.com/matumorellzzz/" } },
          { id: 104, name: "zmaty", socials: { kick: "https://kick.com/zmattyy", instagram: "https://www.instagram.com/zmatyyy/" } },
          { id: 105, name: "matecap", socials: { kick: "https://kick.com/matecapp", instagram: "https://www.instagram.com/mate_capp/" } },
          { id: 106, name: "julianpz7", socials: { kick: "https://kick.com/julianpz7", instagram: "https://www.instagram.com/jjulian.opazo/" } },
          { id: 107, name: "nicolinopai", socials: { kick: "https://kick.com/nicolinopai", instagram: "https://www.instagram.com/nicolinopai/" } }
        ]
      },
      {
        id: 2, name: "Streamer Revelación", emote: "/emotes/emote-3.png", type: "streamer", description: "Streamer nuevo que la rompió este año",
        nominees: [
          { id: 201, name: "dosejam", socials: { kick: "https://kick.com/dosejam", twitter: "https://x.com/facunlool" } },
          { id: 202, name: "xrain", socials: { kick: "https://kick.com/xrainfr", instagram: "https://www.instagram.com/xraaiinfr" } },
          { id: 203, name: "nacho crispetas", socials: { kick: "https://kick.com/nachocrispetas", instagram: "https://www.instagram.com/cesar_msi/" } },
          { id: 204, name: "tintinmc", socials: { kick: "https://kick.com/tintinmc" } },
          { id: 205, name: "matedbi", socials: { kick: "https://kick.com/matedbi2" } },
          { id: 206, name: "gonzachipu", socials: { kick: "https://kick.com/gonzachipu" } }
        ]
      },
      { id: 4,  name: "Mejor Clip",                    emote: "/emotes/emote-5.png",  type: "streamer", description: "El clip más épico del año", nominees: createSlots(4, 5) },
      { id: 5,  name: "Mejor Rage",                    emote: "/emotes/emote-6.png",  type: "streamer", description: "El momento de furia más memorable", nominees: createSlots(5, 5) },
      {
        id: 6, name: "Streamer más Gracioso", emote: "/emotes/emote-7.png", type: "streamer", description: "El o la que más te hizo reír",
        nominees: [
          { id: 601, name: "adrian", socials: { kick: "https://kick.com/adrianmts", instagram: "https://www.instagram.com/adrian03k/" } },
          { id: 602, name: "saulgoatmaan", socials: { kick: "https://kick.com/saulgoatmaan" } },
          { id: 603, name: "gonzachipu", socials: { kick: "https://kick.com/gonzachipu" } },
          { id: 604, name: "julianpz7", socials: { kick: "https://kick.com/julianpz7", instagram: "https://www.instagram.com/jjulian.opazo/" } },
          { id: 605, name: "santint", socials: { kick: "https://kick.com/santiint" } },
          { id: 606, name: "tadeoxx", socials: { kick: "https://kick.com/tadeoxx" } }
        ]
      },
      {
        id: 7, name: "Streamer más Dedicado", emote: "/emotes/emote-8.png", type: "streamer", description: "El o la que nunca falta",
        nominees: [
          { id: 701, name: "adrian", socials: { kick: "https://kick.com/adrianmts", instagram: "https://www.instagram.com/adrian03k/" } },
          { id: 702, name: "funes", socials: { instagram: "https://www.instagram.com/thiagofunes__/" } },
          { id: 703, name: "zmaty", socials: { kick: "https://kick.com/zmattyy", instagram: "https://www.instagram.com/zmatyyy/" } },
          { id: 704, name: "nicolinopai", socials: { kick: "https://kick.com/nicolinopai", instagram: "https://www.instagram.com/nicolinopai/" } },
          { id: 705, name: "julianpz7", socials: { kick: "https://kick.com/julianpz7", instagram: "https://www.instagram.com/jjulian.opazo/" } }
        ]
      },
      {
        id: 8, name: "Mejor Streamer Nicho", emote: "/emotes/emote-13.png", type: "streamer", description: "El mejor contenido de nicho de la comunidad",
        nominees: [
          { id: 801, name: "tintinmc", socials: { kick: "https://kick.com/tintinmc" } },
          { id: 802, name: "1mape", socials: { kick: "https://kick.com/1mape" } },
          { id: 803, name: "dosejam", socials: { kick: "https://kick.com/dosejam", twitter: "https://x.com/facunlool" } }
        ]
      },
      {
        id: 10, name: "Mejor Evento", emote: "/emotes/emote-12.png", type: "streamer", description: "El evento más grande o divertido",
        nominees: [
          { id: 1001, name: "EL HELLETREO MTS" },
          { id: 1002, name: "TORNEO DE COUNTER POR 50$" },
          { id: 1003, name: "GTA 6 EXCLUSIVO" },
          { id: 1004, name: "STREAM PEAK CON EL ADMIN" }
        ]
      },
      {
        id: 11, name: "Mejor Juego del Año", emote: "/emotes/emote-5.png", type: "streamer", description: "El juego que marcó los streams este año",
        nominees: [
          { id: 1101, name: "Peak" },
          { id: 1102, name: "Counter" },
          { id: 1103, name: "Roblox" },
          { id: 1104, name: "Minecraft" },
          { id: 1105, name: "Tomodachi Life" }
        ]
      },

      // ── CHAT Y COMUNIDAD ──
      {
        id: 12, name: "Chatter del Año", emote: "/emotes/emote-9.png", type: "chat", description: "El o la mejor del chat",
        nominees: [
          { id: 1201, name: "yogurtdelechetti" },
          { id: 1202, name: "dosejam", socials: { kick: "https://kick.com/dosejam", twitter: "https://x.com/facunlool" } },
          { id: 1203, name: "poyitasucia" },
          { id: 1204, name: "giulki" }
        ]
      },
      {
        id: 13, name: "Chatter Revelación", emote: "/emotes/emote-13.png", type: "chat", description: "Nuevo chatter que se ganó al chat",
        nominees: [
          { id: 1301, name: "slayter" },
          { id: 1302, name: "surinam7" },
          { id: 1303, name: "vickyyconi" },
          { id: 1304, name: "mataguiso" },
          { id: 1305, name: "esckia" }
        ]
      },
      {
        id: 14, name: "Lurker del Año", emote: "/emotes/emote-10.png", type: "chat", description: "Siempre está, nunca habla... o casi",
        nominees: [
          { id: 1401, name: "echt" },
          { id: 1402, name: "vilcheztatu" },
          { id: 1403, name: "lucasaffliction" },
          { id: 1404, name: "thiagox" },
          { id: 1405, name: "saulgoatmaan", socials: { kick: "https://kick.com/saulgoatmaan" } },
          { id: 1406, name: "candeber" }
        ]
      },
      {
        id: 15, name: "Mejor Mod", emote: "/emotes/emote-11.png", type: "chat", description: "El mod más querido de la comunidad",
        nominees: [
          { id: 1501, name: "MIIKKKA" },
          { id: 1502, name: "BotRix" },
          { id: 1503, name: "esckia" },
          { id: 1504, name: "poyitasucia" },
          { id: 1505, name: "xCrowCr" },
          { id: 1506, name: "luusick" },
          { id: 1507, name: "gonzachipu", socials: { kick: "https://kick.com/gonzachipu" } },
          { id: 1508, name: "giulki" }
        ]
      },
      {
        id: 22, name: "Mejor VIP", emote: "/emotes/emote-1.png", type: "chat", description: "El VIP más destacado de la comunidad",
        nominees: [
          { id: 2201, name: "Tadeoxx", socials: { kick: "https://kick.com/tadeoxx" } },
          { id: 2202, name: "bumpy_y" },
          { id: 2203, name: "SaulGoatmaan", socials: { kick: "https://kick.com/saulgoatmaan" } },
          { id: 2204, name: "Slayyyter1" },
          { id: 2205, name: "adrianmts", socials: { kick: "https://kick.com/adrianmts", instagram: "https://www.instagram.com/adrian03k/" } },
          { id: 2206, name: "yogurdelechetti" },
          { id: 2207, name: "Agu_sanhueza" },
          { id: 2208, name: "jmica" },
          { id: 2209, name: "miaouo" },
          { id: 2210, name: "KybaD4C" }
        ]
      },
      {
        id: 16, name: "Chatter más Gracioso", emote: "/emotes/emote-12.png", type: "chat", description: "El comediante del chat",
        nominees: [
          { id: 1601, name: "nachocrispetas", socials: { kick: "https://kick.com/nachocrispetas", instagram: "https://www.instagram.com/cesar_msi/" } },
          { id: 1602, name: "poyitasucia" },
          { id: 1603, name: "jhoansane" },
          { id: 1604, name: "santint", socials: { kick: "https://kick.com/santiint" } },
          { id: 1605, name: "tadeo", socials: { kick: "https://kick.com/tadeoxx" } },
          { id: 1606, name: "saulgoatmaan", socials: { kick: "https://kick.com/saulgoatmaan" } }
        ]
      },
      {
        id: 17, name: "Mejor Meme", emote: "/emotes/emote-13.png", type: "chat", description: "El meme o broma interna de la comunidad",
        nominees: [
          { id: 1701, name: "la cara de luengo" },
          { id: 1702, name: "luengo" },
          { id: 1703, name: "bartoL" },
          { id: 1704, name: "tenes una polilla en la cabeza" },
          { id: 1705, name: "el demonio claudio" }
        ]
      },
      {
        id: 18, name: "Mejor Pareja", emote: "/emotes/emote-14.png", type: "chat", description: "La pareja favorita de la comunidad",
        nominees: [
          { id: 1801, name: "santint y lusi" },
          { id: 1802, name: "alarisky y licha" },
          { id: 1803, name: "bian y thagoi" },
          { id: 1804, name: "poyita y yogurt" }
        ]
      },
      {
        id: 19, name: "Mejor Ship", emote: "/emotes/emote-4.png", type: "chat", description: "El ship que todos queremos ver real",
        nominees: [
          { id: 1901, name: "jhoansane y candeber" },
          { id: 1902, name: "mia y adrian" },
          { id: 1903, name: "saul y giulki" },
          { id: 1904, name: "adrian y nacho" },
          { id: 1905, name: "nacho y sofia" }
        ]
      },
      {
        id: 20, name: "Mejor Cantante de la Comunidad", emote: "/emotes/emote-7.png", type: "chat", description: "La mejor voz de la comunidad",
        nominees: [
          { id: 2001, name: "pequeño under" },
          { id: 2002, name: "jhoansane" },
          { id: 2003, name: "los ñemones" },
          { id: 2004, name: "ADP" },
          { id: 2005, name: "holynicho" },
          { id: 2006, name: "sillazul" }
        ]
      },
      {
        id: 21, name: "Mejor Twittero de la Comunidad", emote: "/emotes/emote-9.png", type: "chat", description: "Los mejores tuits e hilos de la comunidad",
        nominees: [
          { id: 2101, name: "esckia" },
          { id: 2102, name: "dabegodboi" },
          { id: 2103, name: "yogurtdelechetti" },
          { id: 2104, name: "facugod" },
          { id: 2105, name: "sillazul" }
        ]
      }
    ],
    votes: []
  };
}

function readLocalDataFile() {
  if (!fs.existsSync(DATA_FILE)) {
    const defaultData = getDefaultData();
    fs.writeFileSync(DATA_FILE, JSON.stringify(defaultData, null, 2), 'utf-8');
    return defaultData;
  }
  const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
  if (!data.config.sevenTvEmotes || data.config.sevenTvEmotes.length === 0) {
    data.config.sevenTvEmotes = [{ name: "Fondo", url: "/emotes/emote-1.png" }];
  }
  if (typeof data.config.sevenTvSetId === 'undefined') data.config.sevenTvSetId = "";
  return data;
}

async function initDatabase() {
  if (!pool) {
    readLocalDataFile();
    return;
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_state (
      id INTEGER PRIMARY KEY,
      config JSONB NOT NULL,
      categories JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS votes (
      id SERIAL PRIMARY KEY,
      category_id INTEGER NOT NULL,
      nominee_id INTEGER NOT NULL,
      voter_id TEXT NOT NULL,
      voter_name TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (category_id, voter_id),
      UNIQUE (category_id, voter_name)
    );
  `);

  const stateCheck = await pool.query('SELECT id FROM app_state WHERE id = 1');
  if (stateCheck.rowCount === 0) {
    const seed = readLocalDataFile();
    await pool.query(
      'INSERT INTO app_state (id, config, categories) VALUES (1, $1::jsonb, $2::jsonb)',
      [JSON.stringify(seed.config), JSON.stringify(seed.categories)]
    );

    if (Array.isArray(seed.votes) && seed.votes.length > 0) {
      for (const v of seed.votes) {
        await pool.query(
          `INSERT INTO votes (category_id, nominee_id, voter_id, voter_name, created_at)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT DO NOTHING`,
          [v.categoryId, v.nomineeId, String(v.voterId), String(v.voterName).toLowerCase().trim(), v.timestamp || new Date().toISOString()]
        );
      }
    }
    console.log('Base de datos PostgreSQL inicializada con categorías y nominados.');
  }
}

async function readData() {
  if (!pool) {
    return readLocalDataFile();
  }

  const stateRes = await pool.query('SELECT config, categories FROM app_state WHERE id = 1');
  const row = stateRes.rows[0] || getDefaultData();
  const config = row.config || {};
  if (!config.sevenTvEmotes || config.sevenTvEmotes.length === 0) {
    config.sevenTvEmotes = [{ name: "Fondo", url: "/emotes/emote-1.png" }];
  }
  if (typeof config.sevenTvSetId === 'undefined') config.sevenTvSetId = "";

  const votesRes = await pool.query(
    'SELECT category_id, nominee_id, voter_id, voter_name, created_at FROM votes ORDER BY id ASC'
  );
  const votes = votesRes.rows.map(v => ({
    categoryId: v.category_id,
    nomineeId: v.nominee_id,
    voterId: v.voter_id,
    voterName: v.voter_name,
    timestamp: v.created_at instanceof Date ? v.created_at.toISOString() : v.created_at
  }));

  return {
    config,
    categories: row.categories || [],
    votes
  };
}

async function writeState(data) {
  if (!pool) {
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
    return;
  }
  await pool.query(
    'UPDATE app_state SET config = $1::jsonb, categories = $2::jsonb, updated_at = NOW() WHERE id = 1',
    [JSON.stringify(data.config), JSON.stringify(data.categories)]
  );
}

async function insertVote(voteEntry, data) {
  if (!pool) {
    data.votes.push(voteEntry);
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
    return { duplicate: false };
  }
  try {
    await pool.query(
      'INSERT INTO votes (category_id, nominee_id, voter_id, voter_name, created_at) VALUES ($1, $2, $3, $4, $5)',
      [voteEntry.categoryId, voteEntry.nomineeId, String(voteEntry.voterId), voteEntry.voterName, voteEntry.timestamp]
    );
    data.votes.push(voteEntry);
    return { duplicate: false };
  } catch (err) {
    if (err && err.code === '23505') {
      return { duplicate: true };
    }
    throw err;
  }
}

async function clearAllVotes(data) {
  data.votes = [];
  if (!pool) {
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
    return;
  }
  await pool.query('DELETE FROM votes');
}

async function removeNomineeAndVotes(data, categoryId, nomineeId) {
  if (!pool) {
    data.votes = data.votes.filter(v => !(v.categoryId === categoryId && v.nomineeId === nomineeId));
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
    return;
  }
  await pool.query('DELETE FROM votes WHERE category_id = $1 AND nominee_id = $2', [categoryId, nomineeId]);
  await writeState(data);
}

// ═══════════════════════════════════════════════════════
// 🔐 KICK OAUTH — LOGIN CON CUENTA DE KICK
// ═══════════════════════════════════════════════════════

function generateCodeVerifier() {
  return crypto.randomBytes(32).toString('base64url');
}

function generateCodeChallenge(verifier) {
  return crypto.createHash('sha256').update(verifier).digest('base64url');
}

function isKickConfigured() {
  return Boolean(KICK_CONFIG.clientId && KICK_CONFIG.clientSecret);
}

function getKickRedirectUri(req) {
  const configured = (process.env.KICK_REDIRECT_URI || '').trim();
  if (configured) return configured;
  return `${req.protocol}://${req.get('host')}/auth/kick/callback`;
}

// ═══════════════════════════════════════════════════════
// 📧 RESPALDO POR MAIL — ENVÍA UN CORREO EN CADA VOTO
// ═══════════════════════════════════════════════════════

function getMailConfig() {
  const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
  const brevoApiKey = (process.env.BREVO_API_KEY || '').trim();
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();
  const to = (process.env.NOTIFY_EMAIL || user).trim();
  const from = (process.env.MAIL_FROM || '').trim();
  const host = (process.env.SMTP_HOST || '').trim();
  const port = parseInt(process.env.SMTP_PORT || '465', 10);
  const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465;
  return { resendApiKey, brevoApiKey, user, pass, to, from, host, port, secure };
}

function isMailConfigured() {
  const cfg = getMailConfig();
  if (cfg.resendApiKey && cfg.to) return true;
  if (cfg.brevoApiKey && cfg.to) return true;
  return Boolean(cfg.user && cfg.pass && cfg.to);
}

function createMailTransporter() {
  const cfg = getMailConfig();
  if (cfg.host) {
    return nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      auth: { user: cfg.user, pass: cfg.pass }
    });
  }
  return nodemailer.createTransport({
    service: 'gmail',
    auth: { user: cfg.user, pass: cfg.pass }
  });
}

async function sendEmail({ subject, text, html }) {
  const cfg = getMailConfig();
  if (!isMailConfigured()) {
    throw new Error('Correo no configurado.');
  }

  // En Render Free los puertos SMTP (25/465/587) están bloqueados; HTTPS API funciona siempre.
  if (cfg.resendApiKey) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${cfg.resendApiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: cfg.from || 'Lurker Awards 2026 <onboarding@resend.dev>',
        to: [cfg.to],
        subject,
        text,
        html
      })
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Resend (${res.status}): ${body}`);
    }
    return;
  }

  if (cfg.brevoApiKey) {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': cfg.brevoApiKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        sender: { name: 'Lurker Awards 2026', email: cfg.from || cfg.to },
        to: [{ email: cfg.to }],
        subject,
        textContent: text,
        htmlContent: html
      })
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Brevo (${res.status}): ${body}`);
    }
    return;
  }

  const transporter = createMailTransporter();
  await transporter.sendMail({
    from: `"Lurker Awards 2026" <${cfg.user}>`,
    to: cfg.to,
    subject,
    text,
    html
  });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function appendVoteBackupLog(entry) {
  if (process.env.VERCEL) return;
  try {
    fs.appendFileSync(VOTES_LOG_FILE, JSON.stringify(entry) + '\n', 'utf-8');
  } catch (err) {
    console.error('Error guardando backup log local:', err);
  }
}

async function sendVoteNotificationEmail({ voterName, voterId, category, nominee, timestamp, data }) {
  if (!isMailConfigured()) return;

  const categoryVotes = data.votes.filter(v => v.categoryId === category.id);
  const standings = category.nominees
    .map(n => ({
      name: n.name,
      votes: categoryVotes.filter(v => v.nomineeId === n.id).length
    }))
    .sort((a, b) => b.votes - a.votes);

  const standingsText = standings
    .map((s, i) => `  ${i + 1}. ${s.name}: ${s.votes} voto(s)`)
    .join('\n');

  const standingsHtml = standings
    .map((s, i) => `<li><strong>${i + 1}. ${escapeHtml(s.name)}</strong>: ${s.votes} voto(s)</li>`)
    .join('');

  const subject = `[Lurker Awards] Voto de ${voterName} en ${category.name} -> ${nominee.name}`;

  const text = [
    'Nuevo voto registrado en Lurker Awards 2026',
    '-----------------------------------------',
    `Usuario Kick: ${voterName} (ID: ${voterId})`,
    `Categoría:    ${category.name}`,
    `Votó por:     ${nominee.name}`,
    `Fecha (UTC):  ${timestamp}`,
    '',
    `Conteo actual en "${category.name}" (Total: ${categoryVotes.length}):`,
    standingsText,
    '',
    `Total general de votos acumulados: ${data.votes.length}`
  ].join('\n');

  const html = `
    <div style="font-family: Helvetica, Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 14px; background: #f8fafc; color: #162436;">
      <h2 style="margin: 0 0 12px; color: #ff5e62;">Nuevo voto en Lurker Awards 2026</h2>
      <p style="margin: 6px 0;"><strong>Usuario de Kick:</strong> ${escapeHtml(voterName)} <span style="color:#64748b;">(ID: ${escapeHtml(voterId)})</span></p>
      <p style="margin: 6px 0;"><strong>Categoría:</strong> ${escapeHtml(category.name)}</p>
      <p style="margin: 6px 0;"><strong>Votó por:</strong> <span style="background:#fef08a; padding: 2px 8px; border-radius: 6px; font-weight:700;">${escapeHtml(nominee.name)}</span></p>
      <p style="margin: 6px 0; color: #64748b; font-size: 13px;"><strong>Fecha (UTC):</strong> ${escapeHtml(timestamp)}</p>
      <hr style="border: none; border-top: 1px solid #cbd5e1; margin: 16px 0;">
      <h3 style="margin: 0 0 8px; font-size: 15px;">Conteo parcial en "${escapeHtml(category.name)}" (${categoryVotes.length} votos):</h3>
      <ul style="margin: 0 0 12px; padding-left: 18px; line-height: 1.6;">
        ${standingsHtml}
      </ul>
      <p style="margin: 0; font-size: 12px; color: #64748b;">Total general de votos en la web: <strong>${data.votes.length}</strong></p>
    </div>
  `;

  await sendEmail({ subject, text, html });
}

app.get('/auth/kick', (req, res) => {
  if (!isKickConfigured()) {
    return res.redirect('/?error=kick_not_configured');
  }

  const codeVerifier = generateCodeVerifier();
  const codeChallenge = generateCodeChallenge(codeVerifier);
  const state = crypto.randomBytes(16).toString('hex');

  req.session.oauthCodeVerifier = codeVerifier;
  req.session.oauthState = state;

  const authUrl = new URL(KICK_CONFIG.authUrl);
  authUrl.searchParams.set('client_id', KICK_CONFIG.clientId);
  authUrl.searchParams.set('redirect_uri', getKickRedirectUri(req));
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', KICK_CONFIG.scope);
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('code_challenge', codeChallenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');

  res.redirect(authUrl.toString());
});

app.get('/auth/kick/callback', async (req, res) => {
  const { code, state, error } = req.query;

  if (error) {
    console.error('Kick OAuth error:', error);
    return res.redirect('/?error=auth_denied');
  }

  if (!state || state !== req.session.oauthState) {
    return res.redirect('/?error=invalid_state');
  }

  const codeVerifier = req.session.oauthCodeVerifier;
  if (!codeVerifier) {
    return res.redirect('/?error=missing_verifier');
  }

  try {
    const tokenRes = await fetch(KICK_CONFIG.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: KICK_CONFIG.clientId,
        client_secret: KICK_CONFIG.clientSecret,
        code: code,
        grant_type: 'authorization_code',
        redirect_uri: getKickRedirectUri(req),
        code_verifier: codeVerifier
      })
    });

    if (!tokenRes.ok) {
      const errText = await tokenRes.text();
      console.error('Token exchange failed:', tokenRes.status, errText);
      return res.redirect('/?error=token_failed');
    }

    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) {
      return res.redirect('/?error=no_token');
    }

    const userRes = await fetch(KICK_CONFIG.userUrl, {
      headers: {
        'Authorization': `Bearer ${tokenData.access_token}`,
        'Accept': 'application/json'
      }
    });

    if (!userRes.ok) {
      return res.redirect('/?error=user_fetch_failed');
    }

    const userData = await userRes.json();
    let user;
    if (userData.data && Array.isArray(userData.data) && userData.data.length > 0) {
      user = userData.data[0];
    } else if (userData.data && !Array.isArray(userData.data)) {
      user = userData.data;
    } else {
      user = userData;
    }

    req.session.user = {
      id: user.user_id || user.id,
      username: user.username || user.name || user.slug,
      avatar: user.profile_picture || user.profile_pic || user.avatar || '',
      kickVerified: true
    };

    delete req.session.oauthCodeVerifier;
    delete req.session.oauthState;

    console.log(`Login exitoso: ${req.session.user.username}`);
    res.redirect('/?login=success');

  } catch (err) {
    console.error('OAuth callback error:', err);
    res.redirect('/?error=auth_failed');
  }
});

app.get('/auth/me', (req, res) => {
  if (req.session.user) {
    res.json({ loggedIn: true, user: req.session.user });
  } else {
    res.json({ loggedIn: false });
  }
});

app.get('/auth/logout', (req, res) => {
  req.session.destroy(() => {
    res.redirect('/');
  });
});

app.get('/auth/status', (req, res) => {
  res.json({ kickConfigured: isKickConfigured() });
});

// ═══════════════════════════════════════════════════════
// 🌐 RUTAS PÚBLICAS DE API (SIN DATOS PRIVADOS)
// ═══════════════════════════════════════════════════════

app.get('/api/categories', async (req, res) => {
  try {
    const data = await readData();
    res.json({
      votingOpen: data.config.votingOpen,
      categories: data.categories,
      sevenTvEmotes: data.config.sevenTvEmotes || []
    });
  } catch (err) {
    console.error('Error leyendo categorías:', err);
    res.status(500).json({ error: 'Error cargando categorías' });
  }
});

app.post('/api/vote', voteLimiter, async (req, res) => {
  if (!req.session.user) {
    return res.status(401).json({ error: 'Debes iniciar sesión con tu cuenta de Kick para votar.' });
  }

  const { categoryId, nomineeId } = req.body;
  const voterName = req.session.user.username.toLowerCase().trim();
  const voterId = String(req.session.user.id);

  if (!categoryId || !nomineeId) {
    return res.status(400).json({ error: 'Faltan datos. Selecciona un nominado.' });
  }

  try {
    const data = await readData();

    if (!data.config.votingOpen) {
      return res.status(403).json({ error: 'Las votaciones están cerradas.' });
    }

    const existingVote = data.votes.find(v =>
      v.categoryId === categoryId && (String(v.voterId) === voterId || v.voterName === voterName)
    );
    if (existingVote) {
      return res.status(409).json({ error: 'Ya votaste en esta categoría.' });
    }

    const category = data.categories.find(c => c.id === categoryId);
    if (!category) return res.status(404).json({ error: 'Categoría no encontrada' });

    const nominee = category.nominees.find(n => n.id === nomineeId);
    if (!nominee) return res.status(404).json({ error: 'Nominado no encontrado' });

    const voteEntry = {
      categoryId,
      nomineeId,
      voterId,
      voterName,
      timestamp: new Date().toISOString()
    };

    const result = await insertVote(voteEntry, data);
    if (result.duplicate) {
      return res.status(409).json({ error: 'Ya votaste en esta categoría.' });
    }

    appendVoteBackupLog({
      ...voteEntry,
      categoryName: category.name,
      nomineeName: nominee.name
    });

    res.json({ success: true, message: `Voto registrado para ${nominee.name}.` });

    sendVoteNotificationEmail({
      voterName,
      voterId,
      category,
      nominee,
      timestamp: voteEntry.timestamp,
      data
    }).catch(err => {
      console.error('Error enviando mail de respaldo del voto:', err.message);
    });
  } catch (err) {
    console.error('Error registrando voto:', err);
    res.status(500).json({ error: 'Error guardando el voto. Intentalo de nuevo.' });
  }
});

app.get('/api/my-votes', async (req, res) => {
  if (!req.session.user) {
    return res.json([]);
  }

  try {
    const data = await readData();
    const username = req.session.user.username.toLowerCase().trim();
    const userId = String(req.session.user.id);

    const userVotes = data.votes.filter(v => String(v.voterId) === userId || v.voterName === username);
    res.json(userVotes);
  } catch (err) {
    console.error('Error leyendo mis votos:', err);
    res.status(500).json([]);
  }
});

// ═══════════════════════════════════════════════════════
// 🔐 RUTAS PRIVADAS (SOLO LA STREAMER / ADMIN)
// ═══════════════════════════════════════════════════════

function getAdminPassword(data) {
  const envPass = (process.env.ADMIN_PASSWORD || '').trim();
  if (data.config && data.config.customAdminPassword) {
    return data.config.adminPassword;
  }
  return envPass || data.config.adminPassword;
}

async function adminAuth(req, res, next) {
  if (req.session && req.session.isAdmin) {
    return next();
  }
  try {
    const password = req.headers['x-admin-password'];
    const data = await readData();
    if (password && password === getAdminPassword(data)) {
      return next();
    }
    return res.status(401).json({ error: 'Acceso denegado. Solo la streamer puede ver esto.' });
  } catch (err) {
    console.error('Error autenticando admin:', err);
    return res.status(500).json({ error: 'Error verificando acceso' });
  }
}

app.post('/api/admin/login', adminLimiter, async (req, res) => {
  try {
    const { password } = req.body;
    const data = await readData();
    if (password === getAdminPassword(data)) {
      req.session.isAdmin = true;
      res.json({ success: true });
    } else {
      res.status(401).json({ error: 'Contraseña incorrecta' });
    }
  } catch (err) {
    console.error('Error en login admin:', err);
    res.status(500).json({ error: 'Error interno al iniciar sesión' });
  }
});

app.post('/api/admin/logout', (req, res) => {
  if (req.session) {
    req.session.isAdmin = false;
  }
  res.json({ success: true });
});

app.get('/api/admin/check', (req, res) => {
  res.json({ isAdmin: Boolean(req.session && req.session.isAdmin) });
});

app.get('/api/admin/results', adminAuth, async (req, res) => {
  try {
    const data = await readData();

    const results = data.categories.map(cat => {
      const categoryVotes = data.votes.filter(v => v.categoryId === cat.id);
      const nomineesWithVotes = cat.nominees.map(nom => {
        const nomVotes = categoryVotes.filter(v => v.nomineeId === nom.id);
        return {
          ...nom,
          votes: nomVotes.length,
          voters: nomVotes.map(v => v.voterName)
        };
      }).sort((a, b) => b.votes - a.votes);

      return {
        id: cat.id,
        name: cat.name,
        emote: cat.emote,
        type: cat.type,
        totalVotes: categoryVotes.length,
        voters: categoryVotes.map(v => ({ voterName: v.voterName, nomineeId: v.nomineeId })),
        nominees: nomineesWithVotes
      };
    });

    const detailedVotes = data.votes.map(v => {
      const cat = data.categories.find(c => c.id === v.categoryId);
      const nom = cat ? cat.nominees.find(n => n.id === v.nomineeId) : null;
      return {
        voterName: v.voterName,
        categoryName: cat ? cat.name : `Cat #${v.categoryId}`,
        nomineeName: nom ? nom.name : `Nom #${v.nomineeId}`,
        timestamp: v.timestamp
      };
    }).reverse();

    res.json({ results, detailedVotes });
  } catch (err) {
    console.error('Error cargando resultados:', err);
    res.status(500).json({ error: 'Error cargando resultados' });
  }
});

app.get('/api/admin/export-csv', adminAuth, async (req, res) => {
  try {
    const data = await readData();
    const lines = ['Usuario,Categoria,Nominado,Fecha'];

    data.votes.forEach(v => {
      const cat = data.categories.find(c => c.id === v.categoryId);
      const nom = cat ? cat.nominees.find(n => n.id === v.nomineeId) : null;
      const row = [
        `"${(v.voterName || '').replace(/"/g, '""')}"`,
        `"${(cat ? cat.name : v.categoryId).toString().replace(/"/g, '""')}"`,
        `"${(nom ? nom.name : v.nomineeId).toString().replace(/"/g, '""')}"`,
        `"${v.timestamp || ''}"`
      ].join(',');
      lines.push(row);
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="lurker-awards-votos.csv"');
    res.send('\uFEFF' + lines.join('\n'));
  } catch (err) {
    console.error('Error exportando CSV:', err);
    res.status(500).json({ error: 'Error exportando CSV' });
  }
});

app.post('/api/admin/toggle-voting', adminAuth, async (req, res) => {
  try {
    const data = await readData();
    data.config.votingOpen = !data.config.votingOpen;
    await writeState(data);
    res.json({ votingOpen: data.config.votingOpen });
  } catch (err) {
    console.error('Error toggling voting:', err);
    res.status(500).json({ error: 'Error actualizando estado' });
  }
});

app.post('/api/admin/nominees', adminAuth, async (req, res) => {
  try {
    const { categoryId, name } = req.body;
    if (!categoryId || !name) return res.status(400).json({ error: 'Faltan datos' });

    const data = await readData();
    const category = data.categories.find(c => c.id === categoryId);
    if (!category) return res.status(404).json({ error: 'Categoría no encontrada' });

    const maxId = Math.max(0, ...category.nominees.map(n => n.id));
    const newNominee = { id: maxId + 1, name: name.trim() };
    category.nominees.push(newNominee);
    await writeState(data);

    res.json({ success: true, nominee: newNominee });
  } catch (err) {
    console.error('Error agregando nominado:', err);
    res.status(500).json({ error: 'Error agregando nominado' });
  }
});

app.delete('/api/admin/nominees/:categoryId/:nomineeId', adminAuth, async (req, res) => {
  try {
    const categoryId = parseInt(req.params.categoryId);
    const nomineeId = parseInt(req.params.nomineeId);

    const data = await readData();
    const category = data.categories.find(c => c.id === categoryId);
    if (!category) return res.status(404).json({ error: 'Categoría no encontrada' });

    category.nominees = category.nominees.filter(n => n.id !== nomineeId);
    await removeNomineeAndVotes(data, categoryId, nomineeId);

    res.json({ success: true });
  } catch (err) {
    console.error('Error eliminando nominado:', err);
    res.status(500).json({ error: 'Error eliminando nominado' });
  }
});

app.put('/api/admin/nominees/:categoryId/:nomineeId', adminAuth, async (req, res) => {
  try {
    const categoryId = parseInt(req.params.categoryId);
    const nomineeId = parseInt(req.params.nomineeId);
    const { name } = req.body;

    const data = await readData();
    const category = data.categories.find(c => c.id === categoryId);
    if (!category) return res.status(404).json({ error: 'Categoría no encontrada' });

    const nominee = category.nominees.find(n => n.id === nomineeId);
    if (!nominee) return res.status(404).json({ error: 'Nominado no encontrado' });

    nominee.name = name.trim();
    await writeState(data);

    res.json({ success: true, nominee });
  } catch (err) {
    console.error('Error editando nominado:', err);
    res.status(500).json({ error: 'Error editando nominado' });
  }
});

app.post('/api/admin/7tv', adminAuth, async (req, res) => {
  const { setInput } = req.body;

  try {
    const data = await readData();
    let emotes = [];

    if (setInput && setInput.trim()) {
      const match = setInput.trim().match(/([0-9A-Za-z]{20,})/);
      const setId = match ? match[1] : setInput.trim();

      const apiRes = await fetch(`https://7tv.io/v3/emote-sets/${setId}`);
      if (!apiRes.ok) {
        return res.status(400).json({ error: 'No se encontró ese Emote Set en 7TV. Verifica el link o ID.' });
      }
      const setData = await apiRes.json();
      if (Array.isArray(setData.emotes)) {
        emotes = setData.emotes.slice(0, 30).map(e => ({
          name: e.name,
          url: `https://cdn.7tv.app/emote/${e.id}/2x.webp`
        }));
      }
      data.config.sevenTvSetId = setId;
    }

    if (emotes.length === 0) {
      emotes = [{ name: "Fondo", url: "/emotes/emote-1.png" }];
    }

    data.config.sevenTvEmotes = emotes;
    await writeState(data);
    res.json({ success: true, count: emotes.length, emotes });
  } catch (err) {
    console.error('Error importando 7TV:', err);
    res.status(500).json({ error: 'Error conectando con 7TV' });
  }
});

app.post('/api/admin/change-password', adminAuth, async (req, res) => {
  try {
    const { newPassword } = req.body;
    if (!newPassword || newPassword.trim().length < 4) {
      return res.status(400).json({ error: 'La contraseña debe tener al menos 4 caracteres' });
    }
    const data = await readData();
    data.config.adminPassword = newPassword.trim();
    data.config.customAdminPassword = true;
    await writeState(data);
    res.json({ success: true });
  } catch (err) {
    console.error('Error cambiando contraseña:', err);
    res.status(500).json({ error: 'Error cambiando contraseña' });
  }
});

app.post('/api/admin/reset-votes', adminAuth, async (req, res) => {
  try {
    const data = await readData();
    await clearAllVotes(data);
    res.json({ success: true, message: 'Todos los votos han sido eliminados.' });
  } catch (err) {
    console.error('Error reseteando votos:', err);
    res.status(500).json({ error: 'Error reseteando votos' });
  }
});

app.post('/api/admin/test-email', adminAuth, async (req, res) => {
  if (!isMailConfigured()) {
    return res.status(400).json({
      error: 'Falta configurar NOTIFY_EMAIL junto con RESEND_API_KEY (o BREVO_API_KEY / SMTP) en las variables de entorno.'
    });
  }
  try {
    const cfg = getMailConfig();
    await sendEmail({
      subject: '[Lurker Awards] Prueba de respaldo por mail',
      text: 'El respaldo automático por correo de Lurker Awards 2026 está funcionando correctamente.',
      html: '<p>El respaldo automático por correo de <strong>Lurker Awards 2026</strong> está funcionando correctamente.</p>'
    });
    res.json({ success: true, message: `Mail de prueba enviado a ${cfg.to}` });
  } catch (err) {
    console.error('Error en mail de prueba:', err);
    res.status(500).json({ error: `No se pudo enviar el mail: ${err.message}` });
  }
});

app.get('/api/admin/stats', adminAuth, async (req, res) => {
  try {
    const data = await readData();
    const uniqueVoters = [...new Set(data.votes.map(v => v.voterName))];
    const mailCfg = getMailConfig();
    res.json({
      totalVotes: data.votes.length,
      uniqueVoters: uniqueVoters.length,
      votingOpen: data.config.votingOpen,
      sevenTvSetId: data.config.sevenTvSetId || '',
      sevenTvCount: (data.config.sevenTvEmotes || []).length,
      mailConfigured: isMailConfigured(),
      notifyEmail: isMailConfigured() ? mailCfg.to : '',
      dbMode: pool ? 'PostgreSQL' : 'JSON local'
    });
  } catch (err) {
    console.error('Error cargando stats:', err);
    res.status(500).json({ error: 'Error cargando estadísticas' });
  }
});

// ═══════════════════════════════════════════════════════
// 🚀 INICIAR SERVIDOR (LOCAL / RENDER) + EXPORT VERCEL
// ═══════════════════════════════════════════════════════

if (require.main === module) {
  ensureDbInitialized()
    .then(() => {
      app.listen(PORT, () => {
        console.log('');
        console.log('  =================================================');
        console.log('           LURKER AWARDS - Servidor activo');
        console.log(`   Pagina:   http://localhost:${PORT}`);
        console.log(`   Privado:  http://localhost:${PORT}/admin.html`);
        console.log('   Pass:     lurker2026');
        console.log(`   Base de Datos: ${pool ? 'PostgreSQL (persistente)' : 'JSON local (data.json)'}`);
        console.log(isKickConfigured() ? '   Kick OAuth: CONFIGURADO' : '   Kick OAuth: NO CONFIGURADO');
        console.log(isMailConfigured() ? `   Mail Backup: CONFIGURADO (${getMailConfig().to})` : '   Mail Backup: PENDIENTE (.env)');
        console.log('  =================================================');
        console.log('');
      });
    })
    .catch(err => {
      console.error('Error inicializando la base de datos:', err);
      process.exit(1);
    });
}

module.exports = app;
