// models/player.js
class Player {
  constructor({ id, name }) {
    this.id = id;
    this.name = name || `Player-${id.slice(0,6)}`;
    this.wins = 0;
    this.losses = 0;
    this.draws = 0;
  }
}

module.exports = Player;
