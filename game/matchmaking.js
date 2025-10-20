// game/matchmaking.js
const { v4: uuidv4 } = require('uuid');
const Game = require('./gameManager');

class MatchMaker {
  constructor(io) {
    this.io = io;
    this.queue = []; // [ { socketId, playerId, name } ]
    this.games = new Map(); // roomId => { game: Game, sockets: { X: socketId, O: socketId }, players: { socketId: playerId } }
  }

  // Create room for host
  createRoomForHost(hostSocket, hostPlayerId) {
    const roomId = uuidv4();
    const game = new Game(hostPlayerId, null);
    game.id = roomId;

    this.games.set(roomId, {
      game,
      sockets: { X: hostSocket.id, O: null },
      players: { [hostSocket.id]: hostPlayerId }
    });

    hostSocket.join(roomId);
    hostSocket.data.roomId = roomId;
    return roomId;
  }

  // Join existing room
  joinRoom(socket, roomId, playerId) {
    const gobj = this.games.get(roomId);
    if (!gobj) return { ok: false, reason: 'room_not_found' };
    if (gobj.sockets.O) return { ok: false, reason: 'room_full' };

    gobj.sockets.O = socket.id;
    gobj.players[socket.id] = playerId;
    gobj.game.setPlayerO(playerId);

    socket.join(roomId);
    socket.data.roomId = roomId;

    // Start game
    const state = gobj.game.getState();
    this.io.to(roomId).emit('game_start', {
      roomId,
      state,
      players: { X: gobj.game.playerFor.X, O: gobj.game.playerFor.O }
    });

    return { ok: true, roomId, state };
  }

  // Quick match enqueue
  enqueueForQuickMatch(socket, playerId, name) {
    if (this.queue.find(q => q.socketId === socket.id)) return; // prevent duplicates
    this.queue.push({ socketId: socket.id, playerId, name });
    socket.emit('match_enqueued');
    this._tryPair();
  }

  // Pair players from queue
  _tryPair() {
    while (this.queue.length >= 2) {
      const p1 = this.queue.shift();
      const p2 = this.queue.shift();
      const roomId = uuidv4();
      const game = new Game(p1.playerId, p2.playerId);
      game.id = roomId;

      this.games.set(roomId, {
        game,
        sockets: { X: p1.socketId, O: p2.socketId },
        players: { [p1.socketId]: p1.playerId, [p2.socketId]: p2.playerId }
      });

      const s1 = this.io.sockets.sockets.get(p1.socketId);
      const s2 = this.io.sockets.sockets.get(p2.socketId);

      if (s1) {
        s1.join(roomId);
        s1.data.roomId = roomId;
        s1.emit('matched', { roomId, mark: 'X', opponent: { id: p2.playerId, name: p2.name } });
      }
      if (s2) {
        s2.join(roomId);
        s2.data.roomId = roomId;
        s2.emit('matched', { roomId, mark: 'O', opponent: { id: p1.playerId, name: p1.name } });
      }

      // Broadcast initial game state
      this.io.to(roomId).emit('game_start', {
        roomId,
        state: game.getState(),
        players: { X: game.playerFor.X, O: game.playerFor.O }
      });
    }
  }

  getGame(roomId) {
    return this.games.get(roomId);
  }

  removeFromQueue(socketId) {
    const idx = this.queue.findIndex(q => q.socketId === socketId);
    if (idx >= 0) this.queue.splice(idx, 1);
  }

  cleanupRoom(roomId) {
    this.games.delete(roomId);
  }
}

module.exports = MatchMaker;
