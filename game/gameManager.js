// game/gameManager.js
const { MARK_X, MARK_O, WIN_PATTERNS, BOARD_SIZE } = require('../utils/constants');

class Game {
  constructor(playerXId, playerOId=null) {
    this.id = null; // assigned externally (roomId)
    this.board = Array(BOARD_SIZE).fill(null);
    this.currentTurn = MARK_X; // X always starts
    this.playerFor = { X: playerXId, O: playerOId }; // map mark -> playerId
    this.startedAt = Date.now();
    this.finished = false;
    this.winner = null; // 'X' | 'O' | 'draw' | null
    this.moveHistory = [];
  }

  getState() {
    return {
      id: this.id,
      board: this.board.slice(),
      currentTurn: this.currentTurn,
      finished: this.finished,
      winner: this.winner,
      moveHistory: this.moveHistory.slice(),
      startedAt: this.startedAt
    };
  }

  // server-authoritative move
  makeMove(index, playerId) {
    if (this.finished) return { ok: false, reason: 'game_already_finished' };
    if (index < 0 || index >= BOARD_SIZE) return { ok: false, reason: 'invalid_index' };

    const expectedMark = this.currentTurn;
    if (this.playerFor[expectedMark] !== playerId) return { ok: false, reason: 'not_your_turn' };
    if (this.board[index] !== null) return { ok: false, reason: 'cell_occupied' };

    this.board[index] = expectedMark;
    this.moveHistory.push({ index, mark: expectedMark, at: Date.now() });

    const winnerMark = this._detectWin();
    if (winnerMark) {
      this.finished = true;
      this.winner = winnerMark;
      return { ok: true, finished: true, winner: winnerMark };
    }

    if (this.board.every(cell => cell !== null)) {
      this.finished = true;
      this.winner = 'draw';
      return { ok: true, finished: true, winner: 'draw' };
    }

    this.currentTurn = (this.currentTurn === MARK_X) ? MARK_O : MARK_X;
    return { ok: true, finished: false };
  }

  _detectWin() {
    for (const [a, b, c] of WIN_PATTERNS) {
      const v = this.board[a];
      if (v && this.board[b] === v && this.board[c] === v) return v;
    }
    return null;
  }

  setPlayerO(playerOId) {
    this.playerFor.O = playerOId;
  }
}

module.exports = Game;
