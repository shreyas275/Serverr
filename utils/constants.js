// utils/constants.js
module.exports = {
  MARK_X: 'X',
  MARK_O: 'O',
  BOARD_SIZE: 9,
  WIN_PATTERNS: [
    [0,1,2],[3,4,5],[6,7,8],
    [0,3,6],[1,4,7],[2,5,8],
    [0,4,8],[2,4,6]
  ],
  ROOM_TTL_MS: 60 * 1000 // how long to keep finished rooms before cleanup
};
