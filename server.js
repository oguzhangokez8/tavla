'use strict';

const crypto = require('crypto');
const http = require('http');
const path = require('path');
const express = require('express');
const { Server } = require('socket.io');
const Engine = require('./public/game-engine');

const PORT = Number(process.env.PORT) || 3000;
const ROOM_PIN = (process.env.ROOM_PIN || '').trim();
const RECONNECT_GRACE_MS = 45000;
const AUTO_PASS_DELAY_MS = 2200;
const ROLL_TIMEOUT_MS = 10000;
const MOVE_TIMEOUT_MS = 30000;
const AUTO_NEW_GAME_DELAY_MS = 3200;
const AUTO_NEW_GAME_MARS_DELAY_MS = 5200;

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: false }
});

app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/config', function (_req, res) {
  res.json({
    pinRequired: ROOM_PIN.length > 0,
    maxPlayers: 2
  });
});

// Strictly 2 seats: white & black
const seats = {
  white: null,
  black: null
};

let gameState = Engine.createInitialState(Engine.WHITE);
let autoPassTimer = null;
let autoNewGameTimer = null;
let turnTimer = null;
let turnDeadline = null;

function clearAutoPassTimer() {
  if (autoPassTimer) {
    clearTimeout(autoPassTimer);
    autoPassTimer = null;
  }
}

function clearTurnTimer() {
  if (turnTimer) {
    clearTimeout(turnTimer);
    turnTimer = null;
  }
  turnDeadline = null;
}

function startTurnTimer() {
  clearTurnTimer();
  if (!bothPlayersPresent() || gameState.phase === 'finished') {
    return;
  }

  // If no legal moves exist right after rolling (Gele), auto-pass handles it
  if (gameState.phase === 'move' && gameState.noMovesNotice && gameState.usedDice.length === 0) {
    return;
  }

  const isRollPhase = gameState.phase === 'roll';
  const durationMs = isRollPhase ? ROLL_TIMEOUT_MS : MOVE_TIMEOUT_MS;
  turnDeadline = Date.now() + durationMs;

  turnTimer = setTimeout(function () {
    turnTimer = null;
    turnDeadline = null;
    if (!bothPlayersPresent() || gameState.phase === 'finished') return;

    const timedOutRole = gameState.turn;
    const timedOutName = seats[timedOutRole] ? seats[timedOutRole].name : timedOutRole;

    if (gameState.phase === 'roll') {
      const d1 = crypto.randomInt(1, 7);
      const d2 = crypto.randomInt(1, 7);
      const rollRes = Engine.rollDice(gameState, d1, d2);
      if (!rollRes.ok) return;

      if (gameState.noMovesNotice) {
        broadcastState();
        scheduleAutoPassIfBlocked();
      } else {
        startTurnTimer(); // Starts 30s move timer right after rolling
        broadcastState();
      }
      return;
    }

    const d1 = crypto.randomInt(1, 7);
    const d2 = crypto.randomInt(1, 7);
    const res = Engine.autoCompleteTurn(gameState, d1, d2);
    if (!res.ok) return;

    clearAutoPassTimer();
    if (res.won) {
      broadcastState();
      scheduleAutoNewGame(res.winner.isMars);
    } else {
      startTurnTimer(); // Starts next player's 10s roll timer
      broadcastState();
    }
  }, durationMs);
}

function clearAutoNewGameTimer() {
  if (autoNewGameTimer) {
    clearTimeout(autoNewGameTimer);
    autoNewGameTimer = null;
  }
}

function scheduleAutoNewGame(isMars) {
  clearAutoNewGameTimer();
  clearTurnTimer();
  const delay = isMars ? AUTO_NEW_GAME_MARS_DELAY_MS : AUTO_NEW_GAME_DELAY_MS;
  autoNewGameTimer = setTimeout(function () {
    autoNewGameTimer = null;
    if (gameState.phase === 'finished') {
      const nextStarter = gameState.winner ? gameState.winner.player : Engine.WHITE;
      gameState = Engine.createInitialState(nextStarter);
      startTurnTimer();
      broadcastState('Yeni el başladı!');
    }
  }, delay);
}

function sanitizeName(raw, fallback) {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/\s+/g, ' ').trim().slice(0, 20);
  return cleaned || fallback;
}

function getRoleBySocketId(socketId) {
  if (seats.white && seats.white.socketId === socketId) return Engine.WHITE;
  if (seats.black && seats.black.socketId === socketId) return Engine.BLACK;
  return null;
}

function bothPlayersPresent() {
  return Boolean(seats.white && seats.black);
}

function buildPublicSeats() {
  return {
    white: seats.white
      ? {
          name: seats.white.name,
          connected: seats.white.connected
        }
      : null,
    black: seats.black
      ? {
          name: seats.black.name,
          connected: seats.black.connected
        }
      : null
  };
}

function buildSanitizedGame() {
  const g = Engine.sanitizeForClient(gameState);
  g.turnDeadline = bothPlayersPresent() && gameState.phase !== 'finished' ? turnDeadline : null;
  return g;
}

function broadcastState(eventNote) {
  const payload = {
    seats: buildPublicSeats(),
    ready: bothPlayersPresent(),
    game: buildSanitizedGame(),
    note: eventNote || null
  };

  if (seats.white && seats.white.connected) {
    io.to(seats.white.socketId).emit('state_update', payload);
  }
  if (seats.black && seats.black.connected) {
    io.to(seats.black.socketId).emit('state_update', payload);
  }
}

function normalizeEndpoint(val) {
  if (val === 'bar' || val === 'off') return val;
  if (val === null || val === undefined || val === '' || typeof val === 'boolean') return null;
  const num = Number(val);
  if (Number.isInteger(num) && num >= 0 && num <= 23) return num;
  return null;
}

function scheduleAutoPassIfBlocked() {
  clearAutoPassTimer();
  if (gameState.phase === 'move' && gameState.noMovesNotice && gameState.usedDice.length === 0) {
    autoPassTimer = setTimeout(function () {
      autoPassTimer = null;
      if (gameState.phase === 'move' && Engine.canEndTurn(gameState)) {
        Engine.endTurn(gameState);
        startTurnTimer();
        broadcastState('Gele! Oynanacak hamle olmadığı için sıra geçti.');
      }
    }, AUTO_PASS_DELAY_MS);
  }
}

io.on('connection', function (socket) {
  socket.on('join_table', function (data) {
    const payload = data && typeof data === 'object' ? data : {};
    const token = typeof payload.token === 'string' ? payload.token.trim().slice(0, 64) : '';
    const pin = typeof payload.pin === 'string' ? payload.pin.trim() : '';

    if (!token) {
      socket.emit('join_error', { message: 'Geçersiz oturum kimliği. Sayfayı yenileyin.' });
      return;
    }

    if (ROOM_PIN && pin !== ROOM_PIN) {
      socket.emit('join_error', { code: 'BAD_PIN', message: 'Oda şifresi hatalı.' });
      return;
    }

    let assignedRole = null;

    // 1) Reclaim existing seat if same playerToken
    if (seats.white && seats.white.token === token) {
      assignedRole = Engine.WHITE;
      if (seats.white.disconnectTimer) {
        clearTimeout(seats.white.disconnectTimer);
        seats.white.disconnectTimer = null;
      }
      // Disconnect previous duplicate tab if still open
      if (seats.white.socketId && seats.white.socketId !== socket.id) {
        io.to(seats.white.socketId).emit('session_replaced', {
          message: 'Oyun başka bir sekmede açıldı.'
        });
      }
      seats.white.socketId = socket.id;
      seats.white.connected = true;
      if (payload.name) {
        seats.white.name = sanitizeName(payload.name, seats.white.name);
      }
    } else if (seats.black && seats.black.token === token) {
      assignedRole = Engine.BLACK;
      if (seats.black.disconnectTimer) {
        clearTimeout(seats.black.disconnectTimer);
        seats.black.disconnectTimer = null;
      }
      if (seats.black.socketId && seats.black.socketId !== socket.id) {
        io.to(seats.black.socketId).emit('session_replaced', {
          message: 'Oyun başka bir sekmede açıldı.'
        });
      }
      seats.black.socketId = socket.id;
      seats.black.connected = true;
      if (payload.name) {
        seats.black.name = sanitizeName(payload.name, seats.black.name);
      }
    }
    // 2) Assign an open seat if available
    else if (!seats.white) {
      assignedRole = Engine.WHITE;
      seats.white = {
        socketId: socket.id,
        token: token,
        name: sanitizeName(payload.name, 'Beyaz Oyuncu'),
        connected: true,
        disconnectTimer: null
      };
    } else if (!seats.black) {
      assignedRole = Engine.BLACK;
      seats.black = {
        socketId: socket.id,
        token: token,
        name: sanitizeName(payload.name, 'Siyah Oyuncu'),
        connected: true,
        disconnectTimer: null
      };
    }
    // 3) Strictly reject 3rd player
    else {
      socket.emit('room_full', {
        message: 'Masa şu an dolu (2/2 oyuncu oynuyor).',
        seats: buildPublicSeats()
      });
      return;
    }

    if (bothPlayersPresent() && gameState.phase !== 'finished' && !turnTimer) {
      startTurnTimer();
    }

    socket.emit('joined', {
      role: assignedRole,
      seats: buildPublicSeats(),
      ready: bothPlayersPresent(),
      game: buildSanitizedGame()
    });

    broadcastState(
      bothPlayersPresent()
        ? 'İki oyuncu da masada! Oyun hazır.'
        : 'Diğer oyuncunun bağlanması bekleniyor...'
    );
  });

  socket.on('update_name', function (data) {
    const role = getRoleBySocketId(socket.id);
    if (!role) return;
    const raw = data && typeof data.name === 'string' ? data.name : '';
    const fallback = role === Engine.WHITE ? 'Beyaz Oyuncu' : 'Siyah Oyuncu';
    seats[role].name = sanitizeName(raw, fallback);
    broadcastState();
  });

  socket.on('roll_dice', function () {
    const role = getRoleBySocketId(socket.id);
    if (!role) return;
    if (!bothPlayersPresent()) {
      socket.emit('action_error', { message: 'Başlamak için iki oyuncunun da masada olması gerekir.' });
      return;
    }
    if (gameState.turn !== role) {
      socket.emit('action_error', { message: 'Sıra sende değil.' });
      return;
    }

    const d1 = crypto.randomInt(1, 7);
    const d2 = crypto.randomInt(1, 7);
    const res = Engine.rollDice(gameState, d1, d2);
    if (!res.ok) {
      socket.emit('action_error', { message: res.error });
      return;
    }

    const note = gameState.noMovesNotice
      ? `${seats[role].name} (${d1}-${d2}) attı ama oynanacak hamle yok (Gele)!`
      : null;

    if (gameState.noMovesNotice) {
      clearTurnTimer();
    } else {
      startTurnTimer(); // Start 30s move timer now that dice are rolled
    }

    broadcastState(note);
    scheduleAutoPassIfBlocked();
  });

  socket.on('make_move', function (data) {
    const role = getRoleBySocketId(socket.id);
    if (!role || !bothPlayersPresent()) return;
    if (gameState.turn !== role) {
      socket.emit('action_error', { message: 'Sıra sende değil.' });
      return;
    }

    const from = normalizeEndpoint(data && data.from);
    const to = normalizeEndpoint(data && data.to);
    const preferredDie =
      data &&
      data.die !== undefined &&
      data.die !== null &&
      data.die !== '' &&
      Number.isInteger(Number(data.die))
        ? Number(data.die)
        : undefined;

    if (from === null || to === null) {
      socket.emit('action_error', { message: 'Geçersiz hamle koordinatı.' });
      return;
    }

    const res = Engine.makeMove(gameState, from, to, preferredDie);
    if (!res.ok) {
      socket.emit('action_error', { message: res.error });
      return;
    }

    clearAutoPassTimer();

    let note = null;
    if (res.won) {
      const winnerName = seats[role] ? seats[role].name : role;
      note = res.winner.isMars
        ? `MARS! ${winnerName} rakibini mars etti!`
        : `${winnerName} oyunu kazandı!`;
      scheduleAutoNewGame(res.winner.isMars);
    } else if (gameState.noMovesNotice) {
      note = 'Kalan zar için geçerli hamle yok. Sırayı onaylayabilirsin.';
    }

    broadcastState(note);
  });

  socket.on('undo_turn', function () {
    const role = getRoleBySocketId(socket.id);
    if (!role || !bothPlayersPresent()) return;
    if (gameState.turn !== role) return;

    const res = Engine.undoTurn(gameState);
    if (!res.ok) {
      socket.emit('action_error', { message: res.error });
      return;
    }

    clearAutoPassTimer();
    broadcastState();
  });

  socket.on('end_turn', function () {
    const role = getRoleBySocketId(socket.id);
    if (!role || !bothPlayersPresent()) return;
    if (gameState.turn !== role) return;

    const res = Engine.endTurn(gameState);
    if (!res.ok) {
      socket.emit('action_error', { message: res.error });
      return;
    }

    clearAutoPassTimer();
    startTurnTimer();
    broadcastState();
  });

  socket.on('new_game', function () {
    const role = getRoleBySocketId(socket.id);
    if (!role) return;

    clearAutoPassTimer();
    clearAutoNewGameTimer();

    // Classic tavla: winner starts the next game
    const nextStarter = gameState.winner ? gameState.winner.player : Engine.WHITE;

    gameState = Engine.createInitialState(nextStarter);
    startTurnTimer();
    broadcastState('Yeni el başladı!');
  });

  socket.on('send_emote', function (data) {
    const role = getRoleBySocketId(socket.id);
    if (!role) return;
    const text = typeof (data && data.text) === 'string' ? data.text.trim().slice(0, 40) : '';
    if (!text) return;

    const payload = {
      role: role,
      name: seats[role].name,
      text: text
    };
    if (seats.white && seats.white.connected) {
      io.to(seats.white.socketId).emit('emote', payload);
    }
    if (seats.black && seats.black.connected) {
      io.to(seats.black.socketId).emit('emote', payload);
    }
  });

  socket.on('leave_table', function () {
    const role = getRoleBySocketId(socket.id);
    if (!role) return;

    if (seats[role].disconnectTimer) {
      clearTimeout(seats[role].disconnectTimer);
    }
    const leavingName = seats[role].name;
    seats[role] = null;
    clearAutoPassTimer();
    clearAutoNewGameTimer();
    clearTurnTimer();

    socket.emit('left_table');
    broadcastState(`${leavingName} masadan kalktı.`);
  });

  socket.on('disconnect', function () {
    const role = getRoleBySocketId(socket.id);
    if (!role) return;

    const seat = seats[role];
    seat.connected = false;
    broadcastState(`${seat.name} bağlantısı koptu. 45 sn içinde geri dönebilir...`);

    seat.disconnectTimer = setTimeout(function () {
      if (seats[role] && !seats[role].connected) {
        const lostName = seats[role].name;
        seats[role] = null;
        clearAutoPassTimer();
        clearAutoNewGameTimer();
        clearTurnTimer();
        broadcastState(`${lostName} masadan ayrıldı. Koltuk tekrar boş.`);
      }
    }, RECONNECT_GRACE_MS);
  });
});

server.listen(PORT, function () {
  console.log(`Ikili Tavla sunucusu http://localhost:${PORT} adresinde calisiyor.`);
  if (ROOM_PIN) {
    console.log('Oda sifresi (ROOM_PIN) aktif.');
  }
});
