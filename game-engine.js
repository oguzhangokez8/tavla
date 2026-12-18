(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.TavlaEngine = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const WHITE = 'white';
  const BLACK = 'black';

  function opponentOf(player) {
    return player === WHITE ? BLACK : WHITE;
  }

  function signOf(player) {
    return player === WHITE ? 1 : -1;
  }

  /**
   * Canonical board coordinates:
   * - White moves 23 -> 0, home board is 0..5, bears off < 0 ("off")
   * - Black moves 0 -> 23, home board is 18..23, bears off > 23 ("off")
   *
   * Positive integers = White checkers
   * Negative integers = Black checkers
   */
  function createInitialPoints() {
    const pts = new Array(24).fill(0);
    // White (15 checkers)
    pts[23] = 2;
    pts[12] = 5;
    pts[7] = 3;
    pts[5] = 5;
    // Black (15 checkers)
    pts[0] = -2;
    pts[11] = -5;
    pts[16] = -3;
    pts[18] = -5;
    return pts;
  }

  function cloneBoard(board) {
    return {
      points: board.points.slice(),
      bar: { white: board.bar.white, black: board.bar.black },
      borneOff: { white: board.borneOff.white, black: board.borneOff.black }
    };
  }

  function createInitialState(startingPlayer, score) {
    const starter = startingPlayer === BLACK ? BLACK : WHITE;
    const baseScore = score
      ? { white: Number(score.white) || 0, black: Number(score.black) || 0 }
      : { white: 0, black: 0 };

    return {
      points: createInitialPoints(),
      bar: { white: 0, black: 0 },
      borneOff: { white: 0, black: 0 },
      turn: starter,
      phase: 'roll', // 'roll' | 'move' | 'finished'
      dice: [],
      remainingDice: [],
      usedDice: [],
      moveHistory: [],
      lastMove: null,
      winner: null,
      score: baseScore,
      noMovesNotice: false
    };
  }

  function countPlayerOnPoint(points, idx, player) {
    const v = points[idx];
    if (player === WHITE) return v > 0 ? v : 0;
    return v < 0 ? -v : 0;
  }

  function countOpponentOnPoint(points, idx, player) {
    return countPlayerOnPoint(points, idx, opponentOf(player));
  }

  function allInHomeBoard(board, player) {
    if (board.bar[player] > 0) return false;
    if (player === WHITE) {
      for (let i = 6; i < 24; i++) {
        if (board.points[i] > 0) return false;
      }
      return true;
    }
    for (let i = 0; i < 18; i++) {
      if (board.points[i] < 0) return false;
    }
    return true;
  }

  function hasFurtherCheckerInHome(points, idx, player) {
    if (player === WHITE) {
      for (let i = idx + 1; i <= 5; i++) {
        if (points[i] > 0) return true;
      }
      return false;
    }
    for (let i = 18; i < idx; i++) {
      if (points[i] < 0) return true;
    }
    return false;
  }

  function getSingleDieMoves(board, player, die) {
    const moves = [];

    // 1) Bar entry is mandatory if player has any hit checkers
    if (board.bar[player] > 0) {
      const target = player === WHITE ? 24 - die : die - 1;
      const oppCount = countOpponentOnPoint(board.points, target, player);
      if (oppCount <= 1) {
        moves.push({
          from: 'bar',
          to: target,
          die: die,
          hit: oppCount === 1
        });
      }
      return moves;
    }

    // 2) Normal board moves and bearing off
    const canBearOff = allInHomeBoard(board, player);

    for (let i = 0; i < 24; i++) {
      if (countPlayerOnPoint(board.points, i, player) === 0) continue;

      const target = player === WHITE ? i - die : i + die;
      if (target >= 0 && target <= 23) {
        const oppCount = countOpponentOnPoint(board.points, target, player);
        if (oppCount <= 1) {
          moves.push({
            from: i,
            to: target,
            die: die,
            hit: oppCount === 1
          });
        }
      } else if (canBearOff) {
        const dist = player === WHITE ? i + 1 : 24 - i;
        if (die === dist || (die > dist && !hasFurtherCheckerInHome(board.points, i, player))) {
          moves.push({
            from: i,
            to: 'off',
            die: die,
            hit: false
          });
        }
      }
    }

    return moves;
  }

  function applyMoveToBoard(board, player, move) {
    const next = cloneBoard(board);
    const s = signOf(player);
    const opp = opponentOf(player);

    if (move.from === 'bar') {
      next.bar[player] -= 1;
    } else {
      next.points[move.from] -= s;
    }

    if (move.to === 'off') {
      next.borneOff[player] += 1;
    } else {
      if (countOpponentOnPoint(next.points, move.to, player) === 1) {
        next.points[move.to] = 0;
        next.bar[opp] += 1;
      }
      next.points[move.to] += s;
    }

    return next;
  }

  function removeOneDie(diceArr, die) {
    const idx = diceArr.indexOf(die);
    if (idx === -1) return diceArr.slice();
    return diceArr.slice(0, idx).concat(diceArr.slice(idx + 1));
  }

  function makeMemoKey(board, remDice) {
    return (
      board.points.join(',') +
      '|' +
      board.bar.white +
      ',' +
      board.bar.black +
      '|' +
      board.borneOff.white +
      ',' +
      board.borneOff.black +
      '|' +
      remDice.slice().sort().join(',')
    );
  }

  function maxUsableDice(board, player, remDice, memo) {
    if (remDice.length === 0) return 0;

    const key = makeMemoKey(board, remDice);
    if (memo.has(key)) return memo.get(key);

    const uniqueDice = Array.from(new Set(remDice));
    let best = 0;

    for (let u = 0; u < uniqueDice.length; u++) {
      const die = uniqueDice[u];
      const nextDice = removeOneDie(remDice, die);
      const moves = getSingleDieMoves(board, player, die);

      for (let m = 0; m < moves.length; m++) {
        const nextBoard = applyMoveToBoard(board, player, moves[m]);
        if (nextBoard.borneOff[player] === 15) {
          best = remDice.length;
          break;
        }
        const total = 1 + maxUsableDice(nextBoard, player, nextDice, memo);
        if (total > best) best = total;
        if (best === remDice.length) break;
      }

      if (best === remDice.length) break;
    }

    memo.set(key, best);
    return best;
  }

  /**
   * Computes all strictly legal immediate single-die moves for the current state,
   * enforcing:
   * 1. Mandatory bar entry
   * 2. Must play maximum possible number of dice
   * 3. If only 1 of 2 distinct dice can be played, must play the higher die
   */
  function getLegalMoves(state) {
    if (!state || state.phase !== 'move' || !state.remainingDice || state.remainingDice.length === 0) {
      return [];
    }

    const player = state.turn;
    const remDice = state.remainingDice;
    const board = {
      points: state.points,
      bar: state.bar,
      borneOff: state.borneOff
    };

    const memo = new Map();
    const maxTotal = maxUsableDice(board, player, remDice, memo);
    if (maxTotal === 0) return [];

    const uniqueDice = Array.from(new Set(remDice));
    const valid = [];

    for (let u = 0; u < uniqueDice.length; u++) {
      const die = uniqueDice[u];
      const nextDice = removeOneDie(remDice, die);
      const candidates = getSingleDieMoves(board, player, die);

      for (let c = 0; c < candidates.length; c++) {
        const move = candidates[c];
        const nextBoard = applyMoveToBoard(board, player, move);
        if (nextBoard.borneOff[player] === 15) {
          valid.push(move);
          continue;
        }
        const used = 1 + maxUsableDice(nextBoard, player, nextDice, memo);
        if (used === maxTotal) {
          valid.push(move);
        }
      }
    }

    // Higher-die rule when only 1 of 2 distinct dice can be played
    if (maxTotal === 1 && uniqueDice.length === 2) {
      const higher = Math.max(uniqueDice[0], uniqueDice[1]);
      const hasHigher = valid.some(function (m) {
        return m.die === higher;
      });
      if (hasHigher) {
        return valid.filter(function (m) {
          return m.die === higher;
        });
      }
    }

    return valid;
  }

  function getPipCount(state, player) {
    let total = state.bar[player] * 25;
    if (player === WHITE) {
      for (let i = 0; i < 24; i++) {
        if (state.points[i] > 0) total += state.points[i] * (i + 1);
      }
    } else {
      for (let i = 0; i < 24; i++) {
        if (state.points[i] < 0) total += -state.points[i] * (24 - i);
      }
    }
    return total;
  }

  function rollDice(state, d1, d2) {
    if (state.phase !== 'roll') {
      return { ok: false, error: 'Şu an zar atılamaz.' };
    }

    const die1 = d1 || Math.floor(Math.random() * 6) + 1;
    const die2 = d2 || Math.floor(Math.random() * 6) + 1;
    const rem = die1 === die2 ? [die1, die1, die1, die1] : [die1, die2];

    state.dice = [die1, die2];
    state.remainingDice = rem.slice();
    state.usedDice = [];
    state.phase = 'move';
    state.lastMove = null;
    state.noMovesNotice = false;
    state.moveHistory = [];

    const legal = getLegalMoves(state);
    if (legal.length === 0) {
      state.remainingDice = [];
      state.noMovesNotice = true;
    }

    return { ok: true, dice: [die1, die2], legalMoves: legal };
  }

  function makeMove(state, from, to, preferredDie) {
    if (state.phase !== 'move') {
      return { ok: false, error: 'Şu an hamle yapılamaz.' };
    }

    const legal = getLegalMoves(state);
    const matching = legal.filter(function (m) {
      return m.from === from && m.to === to;
    });

    if (matching.length === 0) {
      return { ok: false, error: 'Geçersiz hamle.' };
    }

    let chosen = null;
    if (typeof preferredDie === 'number') {
      chosen = matching.find(function (m) {
        return m.die === preferredDie;
      });
    }
    if (!chosen) {
      // Pick smallest sufficient die (preserves larger dice when bearing off with over-roll)
      matching.sort(function (a, b) {
        return a.die - b.die;
      });
      chosen = matching[0];
    }

    const player = state.turn;
    if (!Array.isArray(state.moveHistory)) {
      state.moveHistory = [];
    }
    state.moveHistory.push({
      points: state.points.slice(),
      bar: { white: state.bar.white, black: state.bar.black },
      borneOff: { white: state.borneOff.white, black: state.borneOff.black },
      remainingDice: state.remainingDice.slice(),
      usedDice: state.usedDice.slice(),
      lastMove: state.lastMove ? Object.assign({}, state.lastMove) : null,
      noMovesNotice: state.noMovesNotice
    });

    const nextBoard = applyMoveToBoard(
      { points: state.points, bar: state.bar, borneOff: state.borneOff },
      player,
      chosen
    );

    state.points = nextBoard.points;
    state.bar = nextBoard.bar;
    state.borneOff = nextBoard.borneOff;
    state.remainingDice = removeOneDie(state.remainingDice, chosen.die);
    state.usedDice.push(chosen.die);
    state.lastMove = {
      player: player,
      from: chosen.from,
      to: chosen.to,
      die: chosen.die,
      hit: chosen.hit
    };

    // Check victory
    if (state.borneOff[player] === 15) {
      const opp = opponentOf(player);
      const isMars = state.borneOff[opp] === 0;
      const awarded = isMars ? 2 : 1;
      state.score[player] += awarded;
      state.winner = {
        player: player,
        points: awarded,
        isMars: isMars
      };
      state.phase = 'finished';
      state.remainingDice = [];
      state.moveHistory = [];
      state.noMovesNotice = false;
      return { ok: true, move: chosen, won: true, winner: state.winner };
    }

    // Check if remaining dice have any legal moves left
    const nextLegal = getLegalMoves(state);
    if (state.remainingDice.length > 0 && nextLegal.length === 0) {
      state.remainingDice = [];
      state.noMovesNotice = true;
    }

    return { ok: true, move: chosen, won: false, remainingLegal: nextLegal };
  }

  function undoTurn(state) {
    if (
      state.phase !== 'move' ||
      !Array.isArray(state.moveHistory) ||
      state.moveHistory.length === 0
    ) {
      return { ok: false, error: 'Geri alınacak hamle yok.' };
    }

    const prev = state.moveHistory.pop();
    state.points = prev.points.slice();
    state.bar = { white: prev.bar.white, black: prev.bar.black };
    state.borneOff = { white: prev.borneOff.white, black: prev.borneOff.black };
    state.remainingDice = prev.remainingDice.slice();
    state.usedDice = prev.usedDice.slice();
    state.lastMove = prev.lastMove ? Object.assign({}, prev.lastMove) : null;
    state.noMovesNotice = Boolean(prev.noMovesNotice);
    return { ok: true };
  }

  function canEndTurn(state) {
    if (!state || state.phase !== 'move') return false;
    return getLegalMoves(state).length === 0;
  }

  function endTurn(state) {
    if (!canEndTurn(state)) {
      return { ok: false, error: 'Önce kalan zarları oynamalısın.' };
    }

    state.turn = opponentOf(state.turn);
    state.phase = 'roll';
    state.dice = [];
    state.remainingDice = [];
    state.usedDice = [];
    state.moveHistory = [];
    state.noMovesNotice = false;
    return { ok: true };
  }

  function autoCompleteTurn(state, die1, die2) {
    if (!state || state.phase === 'finished') {
      return { ok: false, error: 'Oyun zaten bitti.' };
    }

    let rolled = false;
    let movedCount = 0;

    if (state.phase === 'roll') {
      const r = rollDice(state, die1, die2);
      if (!r.ok) return r;
      rolled = true;
    }

    let guard = 0;
    while (state.phase === 'move' && guard < 8) {
      const legal = getLegalMoves(state);
      if (legal.length === 0) break;

      // Prefer bearing off, then hitting, then highest die move
      legal.sort(function (a, b) {
        if (a.to === 'off' && b.to !== 'off') return -1;
        if (b.to === 'off' && a.to !== 'off') return 1;
        if (a.hit !== b.hit) return a.hit ? -1 : 1;
        return b.die - a.die;
      });

      const move = legal[0];
      const mRes = makeMove(state, move.from, move.to, move.die);
      if (!mRes.ok) break;
      movedCount += 1;

      if (mRes.won) {
        return {
          ok: true,
          rolled: rolled,
          movedCount: movedCount,
          won: true,
          winner: mRes.winner
        };
      }
      guard += 1;
    }

    if (state.phase === 'move' && canEndTurn(state)) {
      endTurn(state);
    }

    return { ok: true, rolled: rolled, movedCount: movedCount, won: false };
  }

  function sanitizeForClient(state) {
    return {
      points: state.points.slice(),
      bar: { white: state.bar.white, black: state.bar.black },
      borneOff: { white: state.borneOff.white, black: state.borneOff.black },
      turn: state.turn,
      phase: state.phase,
      dice: state.dice.slice(),
      remainingDice: state.remainingDice.slice(),
      usedDice: state.usedDice.slice(),
      canUndo: state.phase === 'move' && state.usedDice.length > 0,
      canEndTurn: canEndTurn(state),
      lastMove: state.lastMove,
      winner: state.winner,
      score: { white: state.score.white, black: state.score.black },
      noMovesNotice: state.noMovesNotice,
      pips: {
        white: getPipCount(state, WHITE),
        black: getPipCount(state, BLACK)
      }
    };
  }

  return {
    WHITE: WHITE,
    BLACK: BLACK,
    opponentOf: opponentOf,
    createInitialState: createInitialState,
    getLegalMoves: getLegalMoves,
    getPipCount: getPipCount,
    rollDice: rollDice,
    makeMove: makeMove,
    undoTurn: undoTurn,
    canEndTurn: canEndTurn,
    endTurn: endTurn,
    autoCompleteTurn: autoCompleteTurn,
    sanitizeForClient: sanitizeForClient
  };
});
