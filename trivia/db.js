const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'trivia.db');

let db = null;
let SQL = null;

async function initDB() {
  SQL = await initSqlJs();

  // Load existing DB from disk or create new
  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
    console.log('📂 Base de datos cargada desde disco');
  } else {
    db = new SQL.Database();
    console.log('🆕 Nueva base de datos creada');
  }

  // Create tables
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      avatar TEXT NOT NULL,
      games_played INTEGER DEFAULT 0,
      total_score INTEGER DEFAULT 0,
      wins INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS game_history (
      id TEXT PRIMARY KEY,
      room_code TEXT NOT NULL,
      category TEXT NOT NULL,
      winner_username TEXT,
      played_at TEXT DEFAULT (datetime('now'))
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS game_players (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      game_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      username TEXT NOT NULL,
      score INTEGER DEFAULT 0,
      FOREIGN KEY(game_id) REFERENCES game_history(id)
    )
  `);

  saveDB();
  return db;
}

// Persist to disk after writes
function saveDB() {
  try {
    const data = db.export();
    const buffer = Buffer.from(data);
    fs.writeFileSync(DB_PATH, buffer);
  } catch (e) {
    console.error('Error guardando DB:', e.message);
  }
}

// ── User operations ──
function createUser({ id, username, passwordHash, avatar }) {
  db.run(
    `INSERT INTO users (id, username, password_hash, avatar) VALUES (?, ?, ?, ?)`,
    [id, username, passwordHash, avatar]
  );
  saveDB();
  return getUserById(id);
}

function getUserByUsername(username) {
  const res = db.exec(
    `SELECT * FROM users WHERE LOWER(username) = LOWER(?)`,
    [username]
  );
  return rowToObj(res);
}

function getUserById(id) {
  const res = db.exec(`SELECT * FROM users WHERE id = ?`, [id]);
  return rowToObj(res);
}

function updateUserStats(userId, { scoreGained, won }) {
  db.run(
    `UPDATE users SET 
      games_played = games_played + 1,
      total_score  = total_score + ?,
      wins         = wins + ?
     WHERE id = ?`,
    [scoreGained, won ? 1 : 0, userId]
  );
  saveDB();
}

function getLeaderboard(limit = 10) {
  const res = db.exec(
    `SELECT username, avatar, total_score, wins, games_played 
     FROM users ORDER BY total_score DESC LIMIT ?`,
    [limit]
  );
  return resToArray(res);
}

// ── Game history operations ──
function saveGameHistory({ id, roomCode, category, winnerUsername, players }) {
  db.run(
    `INSERT INTO game_history (id, room_code, category, winner_username) VALUES (?, ?, ?, ?)`,
    [id, roomCode, category, winnerUsername || null]
  );
  players.forEach(p => {
    db.run(
      `INSERT INTO game_players (game_id, user_id, username, score) VALUES (?, ?, ?, ?)`,
      [id, p.userId, p.username, p.score]
    );
  });
  saveDB();
}

function getUserHistory(userId, limit = 10) {
  const res = db.exec(
    `SELECT gh.id, gh.room_code, gh.category, gh.winner_username, gh.played_at,
            gp.score, gp.username
     FROM game_history gh
     JOIN game_players gp ON gh.id = gp.game_id
     WHERE gp.user_id = ?
     ORDER BY gh.played_at DESC
     LIMIT ?`,
    [userId, limit]
  );
  return resToArray(res);
}

// ── Helper: sql.js result → objects ──
function rowToObj(res) {
  if (!res || !res[0] || !res[0].values.length) return null;
  const cols = res[0].columns;
  const vals = res[0].values[0];
  const obj = {};
  cols.forEach((c, i) => { obj[c] = vals[i]; });
  return obj;
}

function resToArray(res) {
  if (!res || !res[0]) return [];
  const cols = res[0].columns;
  return res[0].values.map(vals => {
    const obj = {};
    cols.forEach((c, i) => { obj[c] = vals[i]; });
    return obj;
  });
}

module.exports = { initDB, createUser, getUserByUsername, getUserById, updateUserStats, getLeaderboard, saveGameHistory, getUserHistory };
