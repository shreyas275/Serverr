const Player = require('../models/player');
const sqlite3 = require('sqlite3').verbose();
const db = new sqlite3.Database('./leaderboard.db');

// Ensure table exists
db.run(`
  CREATE TABLE IF NOT EXISTS players (
    id TEXT PRIMARY KEY,
    name TEXT,
    wins INTEGER DEFAULT 0,
    losses INTEGER DEFAULT 0,
    draws INTEGER DEFAULT 0
  )
`);

const getPlayer = (id, callback) => {
  db.get('SELECT * FROM players WHERE id = ?', [id], (err, row) => {
    if (err) return callback(err);
    if (!row) return callback(null, null);
    callback(null, new Player(row));
  });
};

const createPlayer = (id, name, callback) => {
  db.run(
    'INSERT OR IGNORE INTO players (id, name) VALUES (?, ?)',
    [id, name],
    (err) => callback(err)
  );
};

const updateForResult = (winnerId, loserId, draw = false) => {
  if (draw) {
    db.run('UPDATE players SET draws = draws + 1 WHERE id IN (?, ?)', [winnerId, loserId]);
  } else {
    db.run('UPDATE players SET wins = wins + 1 WHERE id = ?', [winnerId]);
    db.run('UPDATE players SET losses = losses + 1 WHERE id = ?', [loserId]);
  }
};

const getTopPlayers = (limit = 10, callback) => {
  db.all(
    'SELECT id, name, wins, losses, draws FROM players ORDER BY wins DESC LIMIT ?',
    [limit],
    (err, rows) => {
      if (err) return callback(err);
      callback(null, rows.map(r => new Player(r)));
    }
  );
};

module.exports = {
  getPlayer,
  createPlayer,
  updateForResult,
  getTopPlayers,
};
