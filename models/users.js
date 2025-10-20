// models/users.js
const sqlite3 = require('sqlite3').verbose();
const { v4: uuidv4 } = require('uuid');
const bcrypt = require('bcryptjs');

const db = new sqlite3.Database('./leaderboard.db');

// Create table if it doesn’t exist
db.run(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE,
    password TEXT,
    name TEXT,
    wins INTEGER DEFAULT 0,
    losses INTEGER DEFAULT 0,
    draws INTEGER DEFAULT 0
  )
`);

// Signup
const signup = async ({ username, password, name }) => {
  const hashedPassword = await bcrypt.hash(password, 10);
  const id = uuidv4();
  return new Promise((resolve, reject) => {
    db.run(
      'INSERT INTO users (id, username, password, name) VALUES (?, ?, ?, ?)',
      [id, username, hashedPassword, name || username],
      function (err) {
        if (err) return reject(err);
        resolve({ id, username, name: name || username });
      }
    );
  });
};

// Login
const login = async ({ username, password }) => {
  return new Promise((resolve, reject) => {
    db.get('SELECT * FROM users WHERE username = ?', [username], async (err, row) => {
      if (err) return reject(err);
      if (!row) return resolve(null);
      const match = await bcrypt.compare(password, row.password);
      if (!match) return resolve(null);
      resolve({ id: row.id, username: row.username, name: row.name });
    });
  });
};

// Update wins/losses/draws
const updateForResult = (winnerId, loserId, draw = false) => {
  if (draw) {
    db.run('UPDATE users SET draws = draws + 1 WHERE id IN (?, ?)', [winnerId, loserId]);
  } else {
    db.run('UPDATE users SET wins = wins + 1 WHERE id = ?', [winnerId]);
    db.run('UPDATE users SET losses = losses + 1 WHERE id = ?', [loserId]);
  }
};

// Get top players
const getTopPlayers = (limit = 10) => {
  return new Promise((resolve, reject) => {
    db.all(
      'SELECT id, username, name, wins, losses, draws FROM users ORDER BY wins DESC LIMIT ?',
      [limit],
      (err, rows) => {
        if (err) return reject(err);
        resolve(rows);
      }
    );
  });
};

module.exports = {
  signup,
  login,
  updateForResult,
  getTopPlayers,
};
