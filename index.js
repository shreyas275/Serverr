// index.js
const express = require('express');
const http = require('http');
const cors = require('cors');
const { Server } = require('socket.io');
const { v4: uuidv4 } = require('uuid');
const sqlite3 = require('sqlite3').verbose();

const MatchMaker = require('./game/matchmaking');
const { MARK_X, MARK_O, ROOM_TTL_MS } = require('./utils/constants');

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

// ===== DATABASE SETUP =====
const db = new sqlite3.Database('./leaderboard.db', (err) => {
  if (err) console.error('DB connection error:', err);
  else console.log('✅ Connected to SQLite DB');
});

// Auto-create players table
db.run(`
  CREATE TABLE IF NOT EXISTS players (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE,
    password TEXT,
    wins INTEGER DEFAULT 0,
    losses INTEGER DEFAULT 0,
    draws INTEGER DEFAULT 0
  )
`, (err) => {
  if (err) console.error('Error creating players table:', err);
  else console.log('✅ Players table ready');
});

// ===== HELPER FUNCTIONS =====
function login({ username, password }) {
  return new Promise((resolve, reject) => {
    db.get('SELECT * FROM players WHERE username = ? AND password = ?', [username, password], (err, row) => {
      if (err) return reject(err);
      if (!row) return resolve(null);
      resolve(row);
    });
  });
}

function updateForResult(winnerId, loserId, draw = false) {
  if (draw) {
    db.run('UPDATE players SET draws = draws + 1 WHERE id IN (?, ?)', [winnerId, loserId]);
  } else {
    db.run('UPDATE players SET wins = wins + 1 WHERE id = ?', [winnerId]);
    db.run('UPDATE players SET losses = losses + 1 WHERE id = ?', [loserId]);
  }
}

function getTopPlayers(limit = 10, callback) {
  db.all(`SELECT username AS name, wins, losses, draws FROM players ORDER BY wins DESC LIMIT ?`, [limit], (err, rows) => {
    if (err) return callback(err);
    callback(null, rows);
  });
}

// ===== MATCHMAKER =====
const matchMaker = new MatchMaker(io);

// ===== REST ENDPOINTS =====
app.get('/health', (req, res) => res.json({ ok: true, time: Date.now() }));

app.get('/leaderboard', (req, res) => {
  const limit = Number(req.query.limit || 10);
  getTopPlayers(limit, (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

app.post('/signup', (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Username and password required' });

  db.run('INSERT INTO players (username, password) VALUES (?, ?)', [username, password], function(err) {
    if (err) return res.status(400).json({ error: 'Username already exists' });
    res.json({ id: this.lastID, username, wins: 0, losses: 0, draws: 0 });
  });
});

app.post('/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Username and password required' });

  try {
    const user = await login({ username, password });
    if (!user) return res.status(401).json({ error: 'Invalid credentials' });
    res.json({ id: user.id, username: user.username, wins: user.wins, losses: user.losses, draws: user.draws });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ===== SOCKET.IO =====
io.on('connection', (socket) => {
  console.log('Client connected:', socket.id);

  // ----- Registration / Login -----
  socket.on('register', async ({ playerId, username, password } = {}) => {
    if (playerId) {
      socket.data.playerId = playerId; // already logged in
      socket.data.name = `Player-${playerId.slice(0,6)}`;
    } else if (username && password) {
      try {
        let user = await login({ username, password });
        if (!user) {
          // Signup if not exists
          user = await new Promise((resolve, reject) => {
            db.run('INSERT INTO players (username, password) VALUES (?, ?)', [username, password], function(err) {
              if (err) return reject(err);
              resolve({ id: this.lastID, username });
            });
          });
        }
        socket.data.playerId = user.id;
        socket.data.name = username;
      } catch (err) {
        return socket.emit('error_message', { reason: 'db_error' });
      }
    } else {
      const guestId = uuidv4();
      socket.data.playerId = guestId;
      socket.data.name = `Guest-${guestId.slice(0,6)}`;
    }
    socket.emit('registered', { playerId: socket.data.playerId, name: socket.data.name });
  });

  // ----- Quick Match -----
  socket.on('quick_match', () => {
    if (!socket.data.playerId) return socket.emit('error_message', { reason: 'not_registered' });
    matchMaker.enqueueForQuickMatch(socket, socket.data.playerId, socket.data.name);
  });

  // ----- Create Room -----
  socket.on('create_room', ({ roomId } = {}) => {
    if (!socket.data.playerId) return socket.emit('error_message', { reason: 'not_registered' });
    const rid = matchMaker.createRoomForHost(socket, socket.data.playerId);
    socket.emit('room_created', { roomId: rid, mark: 'X' });
  });

  // ----- Join Room -----
  socket.on('join_room', ({ roomId } = {}) => {
    if (!socket.data.playerId) return socket.emit('error_message', { reason: 'not_registered' });
    const res = matchMaker.joinRoom(socket, roomId, socket.data.playerId);
    if (!res.ok) socket.emit('error_message', { reason: res.reason });
  });

  // ----- Make Move -----
  socket.on('make_move', ({ roomId, index } = {}) => {
    if (!socket.data.playerId) return socket.emit('error_message', { reason: 'not_registered' });

    const gobj = matchMaker.getGame(roomId);
    if (!gobj) return socket.emit('error_message', { reason: 'room_not_found' });

    let mark = null;
    if (gobj.sockets.X === socket.id) mark = MARK_X;
    else if (gobj.sockets.O === socket.id) mark = MARK_O;
    else return socket.emit('error_message', { reason: 'not_part_of_game' });

    if (gobj.game.playerFor[mark] !== socket.data.playerId) {
      return socket.emit('error_message', { reason: 'player_id_mismatch' });
    }

    const result = gobj.game.makeMove(index, socket.data.playerId);
    if (!result.ok) return socket.emit('move_rejected', { reason: result.reason });

    const state = gobj.game.getState();
    io.to(roomId).emit('state_update', { state });

    if (result.finished) {
      const winner = result.winner;
      const pX = gobj.game.playerFor.X;
      const pO = gobj.game.playerFor.O;

      if (winner === 'draw') updateForResult(pX, pO, true);
      else {
        const winnerPid = gobj.game.playerFor[winner];
        const loserPid = gobj.game.playerFor[winner === MARK_X ? MARK_O : MARK_X];
        updateForResult(winnerPid, loserPid, false);
      }

      io.to(roomId).emit('game_over', { winner, finalState: state });

      setTimeout(() => {
        matchMaker.cleanupRoom(roomId);
        io.to(roomId).emit('room_closed');
      }, ROOM_TTL_MS);
    }
  });

  // ----- Leave Room -----
  socket.on('leave_room', ({ roomId } = {}) => {
    const gobj = matchMaker.getGame(roomId);
    if (!gobj) return;

    if (!gobj.game.finished) {
      const leaverId = socket.data.playerId;
      const opponentSocketId = (gobj.sockets.X === socket.id) ? gobj.sockets.O : gobj.sockets.X;
      if (opponentSocketId) {
        const opponentPid = gobj.players ? gobj.players[opponentSocketId] :
          gobj.game.playerFor.X === leaverId ? gobj.game.playerFor.O : gobj.game.playerFor.X;
        updateForResult(opponentPid, leaverId, false);
        io.to(roomId).emit('player_left', { leaver: leaverId, winnerByForfeit: opponentPid });
      }
    }

    matchMaker.cleanupRoom(roomId);
    socket.leave(roomId);
  });

  // ----- Disconnect -----
  socket.on('disconnect', () => {
    console.log('Client disconnected:', socket.id);
    matchMaker.removeFromQueue(socket.id);

    const roomId = socket.data.roomId;
    if (!roomId) return;

    const gobj = matchMaker.getGame(roomId);
    if (!gobj) return;

    if (!gobj.game.finished) {
      const opponentSocketId = (gobj.sockets.X === socket.id) ? gobj.sockets.O : gobj.sockets.X;
      if (opponentSocketId) {
        const opponentPid = gobj.players ? gobj.players[opponentSocketId] :
          gobj.game.playerFor.X === socket.data.playerId ? gobj.game.playerFor.O : gobj.game.playerFor.X;
        const leaverPid = socket.data.playerId;
        updateForResult(opponentPid, leaverPid, false);
        io.to(roomId).emit('player_disconnected', { leaver: leaverPid, winnerByForfeit: opponentPid });
      }
    }

    matchMaker.cleanupRoom(roomId);
  });
});

// ===== START SERVER =====
const PORT = process.env.PORT || 3001;
server.listen(PORT, () => console.log(`TTT server running on port ${PORT}`));
