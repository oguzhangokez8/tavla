(function () {
  'use strict';

  const Engine = window.TavlaEngine;
  const TOKEN_KEY = 'ikili_tavla_token_v1';
  const NAME_KEY = 'ikili_tavla_name_v1';
  const DIR_KEY = 'ikili_tavla_dir_v1';
  const SOUND_KEY = 'ikili_tavla_sound_v1';
  const ROLL_TIMEOUT_MS = 10000;
  const MOVE_TIMEOUT_MS = 30000;

  // --- DOM References ---
  const els = {
    modeBadge: document.getElementById('modeBadge'),
    btnDirection: document.getElementById('btnDirection'),
    btnSound: document.getElementById('btnSound'),
    btnCopyLink: document.getElementById('btnCopyLink'),
    btnNewGame: document.getElementById('btnNewGame'),
    btnLeave: document.getElementById('btnLeave'),
    infoBanner: document.getElementById('infoBanner'),
    infoBannerText: document.getElementById('infoBannerText'),
    btnTestMars: document.getElementById('btnTestMars'),
    btnLocalPerspective: document.getElementById('btnLocalPerspective'),

    cardTop: document.getElementById('cardTop'),
    swatchTop: document.getElementById('swatchTop'),
    nameTop: document.getElementById('nameTop'),
    statusDotTop: document.getElementById('statusDotTop'),

    cardBottom: document.getElementById('cardBottom'),
    swatchBottom: document.getElementById('swatchBottom'),
    nameBottom: document.getElementById('nameBottom'),
    statusDotBottom: document.getElementById('statusDotBottom'),

    turnBanner: document.getElementById('turnBanner'),
    turnTimer: document.getElementById('turnTimer'),
    toastMsg: document.getElementById('toastMsg'),

    boardFrame: document.getElementById('boardFrame'),
    quadTopLeft: document.getElementById('quadTopLeft'),
    quadTopRight: document.getElementById('quadTopRight'),
    quadBottomLeft: document.getElementById('quadBottomLeft'),
    quadBottomRight: document.getElementById('quadBottomRight'),
    barTop: document.getElementById('barTop'),
    barBottom: document.getElementById('barBottom'),

    trayTop: document.getElementById('trayTop'),
    trayTopCount: document.getElementById('trayTopCount'),
    trayTopStack: document.getElementById('trayTopStack'),
    trayBottom: document.getElementById('trayBottom'),
    trayBottomCount: document.getElementById('trayBottomCount'),
    trayBottomStack: document.getElementById('trayBottomStack'),
    trayDirArrow: document.getElementById('trayDirArrow'),

    diceArea: document.getElementById('diceArea'),
    btnRoll: document.getElementById('btnRoll'),
    btnUndo: document.getElementById('btnUndo'),
    btnEndTurn: document.getElementById('btnEndTurn'),
    emoteBar: document.getElementById('emoteBar'),

    joinModal: document.getElementById('joinModal'),
    joinForm: document.getElementById('joinForm'),
    inputName: document.getElementById('inputName'),
    pinField: document.getElementById('pinField'),
    inputPin: document.getElementById('inputPin'),
    joinError: document.getElementById('joinError'),

    fullModal: document.getElementById('fullModal'),
    fullModalDesc: document.getElementById('fullModalDesc'),
    fullPlayersList: document.getElementById('fullPlayersList'),
    btnRetryJoin: document.getElementById('btnRetryJoin'),

    winnerModal: document.getElementById('winnerModal'),
    winnerEmoji: document.getElementById('winnerEmoji'),
    winnerTitle: document.getElementById('winnerTitle'),
    winnerDesc: document.getElementById('winnerDesc'),
    btnRematch: document.getElementById('btnRematch'),

    marsOverlay: document.getElementById('marsOverlay'),
    marsBannerStage: document.getElementById('marsBannerStage'),
    marsBannerSub: document.getElementById('marsBannerSub'),
    marsResultStage: document.getElementById('marsResultStage'),
    marsResultWord: document.getElementById('marsResultWord'),
    marsResultSub: document.getElementById('marsResultSub'),
    marsLocalSwitch: document.getElementById('marsLocalSwitch'),
    btnMarsPreviewWin: document.getElementById('btnMarsPreviewWin'),
    btnMarsPreviewLose: document.getElementById('btnMarsPreviewLose'),
    btnMarsRematch: document.getElementById('btnMarsRematch')
  };

  // --- App State ---
  let mode = 'online'; // 'online' | 'local'
  let socket = null;
  let myRole = null; // 'white' | 'black' in online mode
  let localPerspective = Engine.WHITE;
  let direction = localStorage.getItem(DIR_KEY) === 'left' ? 'left' : 'right'; // Default: RIGHT (Sağa doğru toplama)
  let soundEnabled = localStorage.getItem(SOUND_KEY) !== 'off';
  let pinRequired = false;
  let lastPinUsed = '';

  let seats = { white: null, black: null };
  let roomReady = false;
  let game = Engine.sanitizeForClient(Engine.createInitialState(Engine.WHITE));
  let localRawState = Engine.createInitialState(Engine.WHITE);
  let selectedFrom = null;
  let lastDiceSignature = '';
  let toastTimer = null;
  let localAutoPassTimer = null;
  let localAutoNewGameTimer = null;
  let localTurnDeadline = null;
  let turnClockInterval = null;
  let marsTimer = null;
  let marsStage = 'idle'; // 'idle' | 'banner' | 'result'
  let marsShownKey = null;
  let marsPreviewActive = false;
  let marsLocalRoleOverride = null; // null | 'winner' | 'loser'

  // --- Token Persistence ---
  function getOrCreateToken() {
    let token = localStorage.getItem(TOKEN_KEY);
    if (!token) {
      if (window.crypto && window.crypto.randomUUID) {
        token = window.crypto.randomUUID();
      } else {
        token = 'tk_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
      }
      localStorage.setItem(TOKEN_KEY, token);
    }
    return token;
  }

  // --- Web Audio API Wood Sound Effects ---
  const SoundFX = (function () {
    let ctx = null;

    function getCtx() {
      if (!soundEnabled) return null;
      if (!ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) ctx = new AudioCtx();
      }
      if (ctx && ctx.state === 'suspended') {
        ctx.resume().catch(function () {});
      }
      return ctx;
    }

    function playWoodTap(freqStart, freqEnd, duration, volume, delay) {
      const c = getCtx();
      if (!c) return;
      const now = c.currentTime + (delay || 0);
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freqStart, now);
      osc.frequency.exponentialRampToValueAtTime(freqEnd, now + duration);

      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

      osc.connect(gain);
      gain.connect(c.destination);
      osc.start(now);
      osc.stop(now + duration + 0.01);
    }

    return {
      dice: function () {
        playWoodTap(520, 210, 0.045, 0.14, 0.0);
        playWoodTap(640, 260, 0.04, 0.12, 0.055);
        playWoodTap(480, 190, 0.05, 0.15, 0.11);
        playWoodTap(590, 240, 0.045, 0.11, 0.165);
      },
      move: function () {
        playWoodTap(340, 130, 0.065, 0.2, 0);
      },
      hit: function () {
        playWoodTap(420, 110, 0.07, 0.24, 0);
        playWoodTap(260, 90, 0.08, 0.2, 0.06);
      },
      bearOff: function () {
        playWoodTap(460, 320, 0.07, 0.18, 0);
        playWoodTap(660, 520, 0.08, 0.14, 0.055);
      },
      win: function () {
        [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) {
          playWoodTap(f, f * 0.98, 0.18, 0.16, i * 0.1);
        });
      },
      mars: function () {
        playWoodTap(160, 75, 0.45, 0.28, 0);
        playWoodTap(220, 110, 0.4, 0.2, 0.12);
        playWoodTap(330, 165, 0.42, 0.18, 0.24);
      },
      loser: function () {
        [349.23, 329.63, 311.13, 293.66].forEach(function (f, i) {
          playWoodTap(f, i === 3 ? f * 0.86 : f * 0.98, i === 3 ? 0.55 : 0.2, 0.18, i * 0.24);
        });
      }
    };
  })();

  function showToast(msg, durationMs) {
    els.toastMsg.textContent = msg || '';
    if (toastTimer) clearTimeout(toastTimer);
    if (msg) {
      toastTimer = setTimeout(function () {
        els.toastMsg.textContent = '';
      }, durationMs || 3800);
    }
  }

  function getPerspective() {
    if (mode === 'online') {
      return myRole || Engine.WHITE;
    }
    return localPerspective;
  }

  function canInteractNow() {
    if (game.phase === 'finished') return false;
    if (mode === 'local') return true;
    return roomReady && myRole === game.turn;
  }

  function getCurrentLegalMoves() {
    if (!canInteractNow() || game.phase !== 'move') return [];
    return Engine.getLegalMoves(game);
  }

  /**
   * Computes visual point indices for each quadrant.
   *
   * DEFAULT (direction === 'right' — SAĞA DOĞRU TOPLAMA):
   * - Perspective White:
   *   Top-Left:    12, 13, 14, 15, 16, 17
   *   Top-Right:   18, 19, 20, 21, 22, 23
   *   Bottom-Left: 11, 10,  9,  8,  7,  6
   *   Bottom-Right: 5,  4,  3,  2,  1,  0  --> Right Tray!
   *
   * - Perspective Black (vertically flipped so Black ALSO bears off to Bottom-Right):
   *   Top-Left:    11, 10,  9,  8,  7,  6
   *   Top-Right:    5,  4,  3,  2,  1,  0
   *   Bottom-Left: 12, 13, 14, 15, 16, 17
   *   Bottom-Right:18, 19, 20, 21, 22, 23  --> Right Tray!
   */
  function getQuadrantIndices(perspective, dir) {
    let topLeft, topRight, bottomLeft, bottomRight;

    if (perspective === Engine.WHITE) {
      topLeft = [12, 13, 14, 15, 16, 17];
      topRight = [18, 19, 20, 21, 22, 23];
      bottomLeft = [11, 10, 9, 8, 7, 6];
      bottomRight = [5, 4, 3, 2, 1, 0];
    } else {
      topLeft = [11, 10, 9, 8, 7, 6];
      topRight = [5, 4, 3, 2, 1, 0];
      bottomLeft = [12, 13, 14, 15, 16, 17];
      bottomRight = [18, 19, 20, 21, 22, 23];
    }

    if (dir === 'left') {
      return {
        topLeft: topRight.slice().reverse(),
        topRight: topLeft.slice().reverse(),
        bottomLeft: bottomRight.slice().reverse(),
        bottomRight: bottomLeft.slice().reverse()
      };
    }

    return { topLeft, topRight, bottomLeft, bottomRight };
  }

  function getDisplayPointNumber(idx, perspective) {
    return perspective === Engine.WHITE ? idx + 1 : 24 - idx;
  }

  function isPlayerHomePoint(idx, player) {
    return player === Engine.WHITE ? idx >= 0 && idx <= 5 : idx >= 18 && idx <= 23;
  }

  // --- Rendering ---
  function renderDirectionUI() {
    if (direction === 'right') {
      els.boardFrame.classList.add('dir-right');
      els.boardFrame.classList.remove('dir-left');
      els.btnDirection.textContent = 'Toplama: Sağa →';
      els.trayDirArrow.textContent = 'SAĞA TOPLA →';
    } else {
      els.boardFrame.classList.remove('dir-right');
      els.boardFrame.classList.add('dir-left');
      els.btnDirection.textContent = 'Toplama: ← Sola';
      els.trayDirArrow.textContent = '← SOLA TOPLA';
    }
  }

  function renderSoundUI() {
    els.btnSound.textContent = soundEnabled ? '🔊 Ses' : '🔇 Sessiz';
  }

  function renderHUD() {
    const bottomRole = getPerspective();
    const topRole = Engine.opponentOf(bottomRole);

    const topSeat = seats[topRole];
    const bottomSeat = seats[bottomRole];

    const defaultTopName = topRole === Engine.WHITE ? 'Beyaz Oyuncu' : 'Siyah Oyuncu';
    const defaultBottomName = bottomRole === Engine.WHITE ? 'Beyaz Oyuncu' : 'Siyah Oyuncu';

    els.swatchTop.className = 'checker-swatch ' + (topRole === Engine.WHITE ? 'swatch-white' : 'swatch-black');
    els.swatchBottom.className = 'checker-swatch ' + (bottomRole === Engine.WHITE ? 'swatch-white' : 'swatch-black');

    if (mode === 'online') {
      els.nameTop.textContent = topSeat ? topSeat.name : 'Rakip bekleniyor...';
      els.nameBottom.textContent = bottomSeat ? bottomSeat.name + ' (Sen)' : defaultBottomName;

      els.statusDotTop.className = 'status-dot ' + (topSeat ? (topSeat.connected ? 'online' : 'away') : '');
      els.statusDotBottom.className = 'status-dot ' + (bottomSeat && bottomSeat.connected ? 'online' : 'away');
    } else {
      els.nameTop.textContent = defaultTopName;
      els.nameBottom.textContent = defaultBottomName;
      els.statusDotTop.className = 'status-dot online';
      els.statusDotBottom.className = 'status-dot online';
    }

    els.cardTop.classList.toggle('active-turn', game.phase !== 'finished' && game.turn === topRole);
    els.cardBottom.classList.toggle('active-turn', game.phase !== 'finished' && game.turn === bottomRole);

    // Turn Banner
    const turnName =
      mode === 'online'
        ? seats[game.turn]
          ? seats[game.turn].name
          : game.turn === Engine.WHITE
            ? 'Beyaz'
            : 'Siyah'
        : game.turn === Engine.WHITE
          ? 'Beyaz'
          : 'Siyah';

    let bannerText = '';
    let isYourTurn = false;

    if (mode === 'online' && !roomReady) {
      bannerText = 'Arkadaşın bekleniyor (1/2)...';
    } else if (game.phase === 'finished' && game.winner) {
      const wName =
        mode === 'online' && seats[game.winner.player]
          ? seats[game.winner.player].name
          : game.winner.player === Engine.WHITE
            ? 'Beyaz'
            : 'Siyah';
      bannerText = game.winner.isMars ? `🔥 MARS! ${wName} kazandı!` : `🏆 ${wName} kazandı!`;
    } else if (canInteractNow()) {
      isYourTurn = true;
      bannerText = mode === 'local' ? `Sıra: ${turnName}` : 'Sıra Sende';
    } else {
      bannerText = `Sıra: ${turnName}`;
    }

    els.turnBanner.textContent = bannerText;
    els.turnBanner.classList.toggle('your-turn', isYourTurn);

    // Mode Badge
    if (mode === 'local') {
      els.modeBadge.textContent = 'Yerel Mod • Aynı Ekranda 2 Kişi';
    } else if (roomReady) {
      els.modeBadge.textContent = 'Online Masa • 2/2 Dolu';
    } else {
      els.modeBadge.textContent = 'Online Masa • 1/2 Bekleniyor';
    }
  }

  function createCheckerElement(color, labelText, isMovable, isSelected) {
    const el = document.createElement('div');
    el.className = 'checker ' + (color === Engine.WHITE ? 'checker-white' : 'checker-black');
    if (isMovable) el.classList.add('movable');
    if (isSelected) el.classList.add('selected');
    if (labelText) el.textContent = labelText;
    return el;
  }

  function renderBoard() {
    const perspective = getPerspective();
    const quads = getQuadrantIndices(perspective, direction);
    const legalMoves = getCurrentLegalMoves();

    // Auto-select bar if player must enter from bar
    if (canInteractNow() && game.phase === 'move' && game.bar[game.turn] > 0) {
      const hasBarMove = legalMoves.some(function (m) {
        return m.from === 'bar';
      });
      if (hasBarMove) {
        selectedFrom = 'bar';
      }
    } else if (selectedFrom !== null) {
      const stillValidSource = legalMoves.some(function (m) {
        return m.from === selectedFrom;
      });
      if (!stillValidSource) {
        selectedFrom = null;
      }
    }

    const movableSources = new Set();
    legalMoves.forEach(function (m) {
      movableSources.add(m.from);
    });

    const targetMap = new Map(); // to -> { die, hit }
    if (selectedFrom !== null) {
      legalMoves.forEach(function (m) {
        if (m.from === selectedFrom) {
          const existing = targetMap.get(m.to);
          if (!existing || m.die < existing.die) {
            targetMap.set(m.to, { die: m.die, hit: m.hit });
          }
        }
      });
    }

    function renderQuadrant(container, indices, isTopRow, colOffset) {
      container.innerHTML = '';

      indices.forEach(function (ptIdx, pos) {
        const ptEl = document.createElement('div');
        const globalCol = colOffset + pos;
        const isDark = isTopRow ? globalCol % 2 === 0 : globalCol % 2 === 1;
        ptEl.className = 'point ' + (isDark ? 'tri-dark' : 'tri-light');

        if (isPlayerHomePoint(ptIdx, perspective)) {
          ptEl.classList.add('home-mark');
        }
        if (game.lastMove && game.lastMove.from === ptIdx) {
          ptEl.classList.add('last-from');
        }
        if (game.lastMove && game.lastMove.to === ptIdx) {
          ptEl.classList.add('last-to');
        }

        const targetInfo = targetMap.get(ptIdx);
        if (targetInfo) {
          ptEl.classList.add('target');
          if (targetInfo.hit) ptEl.classList.add('target-hit');
        }

        const tri = document.createElement('div');
        tri.className = 'point-triangle';
        ptEl.appendChild(tri);

        // Checkers stack
        const val = game.points[ptIdx];
        const count = Math.abs(val);
        if (count > 0) {
          const color = val > 0 ? Engine.WHITE : Engine.BLACK;
          const stack = document.createElement('div');
          stack.className = 'checkers-stack';

          const visibleCount = Math.min(count, 5);
          const canMoveFromHere = movableSources.has(ptIdx);

          for (let c = 0; c < visibleCount; c++) {
            const isTopPiece = c === visibleCount - 1;
            const label = isTopPiece && count > 5 ? String(count) : '';
            const checkerEl = createCheckerElement(
              color,
              label,
              isTopPiece && canMoveFromHere,
              isTopPiece && selectedFrom === ptIdx
            );
            stack.appendChild(checkerEl);
          }
          ptEl.appendChild(stack);
        }

        if (targetInfo) {
          const dot = document.createElement('div');
          dot.className = 'target-indicator';
          dot.textContent = targetInfo.hit ? '×' : String(targetInfo.die);
          ptEl.appendChild(dot);
        }

        ptEl.addEventListener('click', function () {
          handlePointClick(ptIdx, targetInfo, movableSources.has(ptIdx));
        });

        ptEl.addEventListener('dblclick', function (ev) {
          ev.preventDefault();
          handleQuickDoubleClick(ptIdx);
        });

        container.appendChild(ptEl);
      });
    }

    renderQuadrant(els.quadTopLeft, quads.topLeft, true, 0);
    renderQuadrant(els.quadTopRight, quads.topRight, true, 6);
    renderQuadrant(els.quadBottomLeft, quads.bottomLeft, false, 0);
    renderQuadrant(els.quadBottomRight, quads.bottomRight, false, 6);

    // Center Bar
    const bottomRole = perspective;
    const topRole = Engine.opponentOf(perspective);

    function renderBarSlot(slotEl, role) {
      slotEl.innerHTML = '';
      const count = game.bar[role];
      if (count <= 0) return;

      const isActiveBar = canInteractNow() && game.turn === role && movableSources.has('bar');
      const visible = Math.min(count, 4);
      for (let i = 0; i < visible; i++) {
        const isTop = i === visible - 1;
        const label = isTop && count > 1 ? String(count) : '';
        const ch = createCheckerElement(role, label, isTop && isActiveBar, isTop && isActiveBar && selectedFrom === 'bar');
        if (isTop && isActiveBar) {
          ch.addEventListener('click', function () {
            selectedFrom = selectedFrom === 'bar' ? null : 'bar';
            renderBoard();
          });
          ch.addEventListener('dblclick', function (ev) {
            ev.preventDefault();
            handleQuickDoubleClick('bar');
          });
        }
        slotEl.appendChild(ch);
      }
    }

    renderBarSlot(els.barTop, topRole);
    renderBarSlot(els.barBottom, bottomRole);

    // Bear-off Trays (Right side by default)
    function renderTray(trayEl, countEl, stackEl, role) {
      const count = game.borneOff[role];
      countEl.textContent = String(count);
      stackEl.innerHTML = '';

      for (let i = 0; i < count; i++) {
        const chip = document.createElement('div');
        chip.className = 'tray-chip ' + (role === Engine.WHITE ? 'tray-chip-white' : 'tray-chip-black');
        stackEl.appendChild(chip);
      }

      const offTarget = game.turn === role ? targetMap.get('off') : null;
      trayEl.classList.toggle('target', Boolean(offTarget));
      trayEl.dataset.canBearOff = offTarget ? '1' : '0';
      trayEl.dataset.die = offTarget ? String(offTarget.die) : '';
    }

    renderTray(els.trayTop, els.trayTopCount, els.trayTopStack, topRole);
    renderTray(els.trayBottom, els.trayBottomCount, els.trayBottomStack, bottomRole);
  }

  // Pip layouts for 3x3 dice grid (indices 0..8)
  const DIE_PIPS = {
    1: [4],
    2: [2, 6],
    3: [2, 4, 6],
    4: [0, 2, 6, 8],
    5: [0, 2, 4, 6, 8],
    6: [0, 2, 3, 5, 6, 8]
  };

  function createDieElement(value, isUsed, animate) {
    const dieEl = document.createElement('div');
    dieEl.className = 'die' + (isUsed ? ' die-used' : '') + (animate ? ' die-roll-anim' : '');
    const activeSet = DIE_PIPS[value] || [];
    for (let i = 0; i < 9; i++) {
      const pip = document.createElement('span');
      pip.className = 'pip' + (activeSet.indexOf(i) !== -1 ? ' on' : '');
      dieEl.appendChild(pip);
    }
    return dieEl;
  }

  function renderDiceAndButtons() {
    const diceSig = game.dice.join('-') + '|' + game.turn + '|' + game.phase;
    const isFreshRoll = game.dice.length === 2 && game.usedDice.length === 0 && diceSig !== lastDiceSignature;
    if (game.dice.length === 2) {
      lastDiceSignature = diceSig;
    } else {
      lastDiceSignature = '';
    }

    els.diceArea.innerHTML = '';
    if (game.dice.length === 2) {
      const d1 = game.dice[0];
      const d2 = game.dice[1];
      const allDice = d1 === d2 ? [d1, d1, d1, d1] : [d1, d2];
      const remCopy = game.remainingDice.slice();

      allDice.forEach(function (val) {
        const idx = remCopy.indexOf(val);
        const isActive = idx !== -1;
        if (isActive) remCopy.splice(idx, 1);
        els.diceArea.appendChild(createDieElement(val, !isActive, isFreshRoll));
      });
    }

    const mine = canInteractNow();
    els.btnRoll.disabled = !(mine && game.phase === 'roll');
    els.btnUndo.disabled = !(mine && game.canUndo);
    els.btnEndTurn.disabled = !(mine && game.canEndTurn);
    els.btnEndTurn.textContent = game.noMovesNotice ? '✓ Sırayı Geç' : '✓ Sırayı Bitir';

    // Winner / Mars Overlays
    if (marsPreviewActive) {
      els.winnerModal.classList.add('hidden');
      if (marsStage === 'result') {
        renderMarsResult(true);
      }
    } else if (game.phase === 'finished' && game.winner) {
      const wRole = game.winner.player;
      const wName =
        mode === 'online' && seats[wRole]
          ? seats[wRole].name
          : wRole === Engine.WHITE
            ? 'Beyaz Oyuncu'
            : 'Siyah Oyuncu';

      if (game.winner.isMars) {
        els.winnerModal.classList.add('hidden');
        const key = `${wRole}-${game.winner.isMars}`;
        if (marsShownKey !== key) {
          startMarsSequence(key, wName, false);
        } else if (marsStage === 'result') {
          renderMarsResult(false);
        }
      } else {
        hideMarsOverlay();
        els.winnerEmoji.textContent = '🏆';
        els.winnerTitle.textContent = `${wName} Kazandı!`;
        els.winnerDesc.textContent = 'Yeni el birazdan otomatik başlıyor...';
        els.winnerModal.classList.remove('hidden');
      }
    } else {
      hideMarsOverlay();
      els.winnerModal.classList.add('hidden');
    }
  }

  function hideMarsOverlay() {
    const wasPreview = marsPreviewActive;
    if (marsTimer) {
      clearTimeout(marsTimer);
      marsTimer = null;
    }
    marsStage = 'idle';
    marsShownKey = null;
    marsPreviewActive = false;
    marsLocalRoleOverride = null;
    els.marsOverlay.classList.add('hidden');
    els.marsOverlay.classList.remove('is-winner', 'is-loser');
    els.marsBannerStage.classList.remove('hidden');
    els.marsResultStage.classList.add('hidden');
    els.marsLocalSwitch.classList.add('hidden');
    if (wasPreview && mode === 'local' && localRawState.phase !== 'finished') {
      resetLocalTurnTimer();
    }
  }

  function isViewingAsMarsWinner() {
    if (marsLocalRoleOverride === 'winner') return true;
    if (marsLocalRoleOverride === 'loser') return false;
    if (marsPreviewActive) return true;
    if (!game.winner) return true;
    if (mode === 'online') {
      return myRole === game.winner.player;
    }
    return localPerspective === game.winner.player;
  }

  function renderMarsResult(isPreview) {
    const isWin = isViewingAsMarsWinner();
    els.marsBannerStage.classList.add('hidden');
    els.marsResultStage.classList.remove('hidden');
    els.marsOverlay.classList.toggle('is-winner', isWin);
    els.marsOverlay.classList.toggle('is-loser', !isWin);

    els.marsResultWord.textContent = isWin ? 'TEBRİKLER' : 'EZİK!!!';

    if (isPreview) {
      els.marsResultSub.textContent = isWin
        ? 'Kazanan oyuncunun ekranında bu yazı görünür.'
        : 'Yenilen oyuncunun ekranında bu yazı görünür.';
      els.btnMarsRematch.textContent = 'Kapat';
      els.marsLocalSwitch.classList.remove('hidden');
    } else {
      els.marsResultSub.textContent = 'Yeni el birazdan otomatik başlıyor...';
      els.btnMarsRematch.textContent = 'Hemen Yeni El';
      els.marsLocalSwitch.classList.toggle('hidden', mode !== 'local');
    }
  }

  function startMarsSequence(key, winnerName, isPreview) {
    if (marsTimer) {
      clearTimeout(marsTimer);
      marsTimer = null;
    }

    marsShownKey = key;
    marsPreviewActive = Boolean(isPreview);
    marsLocalRoleOverride = null;
    marsStage = 'banner';

    els.marsOverlay.classList.remove('hidden', 'is-winner', 'is-loser');
    els.marsBannerStage.classList.remove('hidden');
    els.marsResultStage.classList.add('hidden');
    els.marsBannerSub.textContent = isPreview
      ? 'Önizleme: Herkesin ekranında önce M A R S yazar...'
      : `${winnerName} rakibini mars etti!`;

    // Re-trigger slam animation cleanly
    const wordEl = els.marsBannerStage.querySelector('.mars-word');
    if (wordEl) {
      wordEl.style.animation = 'none';
      void wordEl.offsetWidth;
      wordEl.style.animation = '';
    }

    SoundFX.mars();

    marsTimer = setTimeout(function () {
      marsTimer = null;
      if (marsStage !== 'banner') return;
      marsStage = 'result';
      renderMarsResult(marsPreviewActive);
      if (isViewingAsMarsWinner()) {
        SoundFX.win();
      } else {
        SoundFX.loser();
      }
    }, 2100);
  }

  function getActiveTurnDeadline() {
    if (game.phase === 'finished') return null;
    if (mode === 'online') {
      return roomReady && typeof game.turnDeadline === 'number' ? game.turnDeadline : null;
    }
    return localTurnDeadline;
  }

  function clearLocalTurnTimer() {
    localTurnDeadline = null;
  }

  function resetLocalTurnTimer() {
    if (mode !== 'local' || localRawState.phase === 'finished') {
      localTurnDeadline = null;
    } else if (
      localRawState.phase === 'move' &&
      localRawState.noMovesNotice &&
      localRawState.usedDice.length === 0
    ) {
      localTurnDeadline = null;
    } else if (localRawState.phase === 'roll') {
      localTurnDeadline = Date.now() + ROLL_TIMEOUT_MS;
    } else {
      localTurnDeadline = Date.now() + MOVE_TIMEOUT_MS;
    }
    renderTurnTimer();
  }

  function scheduleLocalAutoPass() {
    if (localAutoPassTimer) clearTimeout(localAutoPassTimer);
    localAutoPassTimer = setTimeout(function () {
      localAutoPassTimer = null;
      if (mode === 'local' && localRawState.phase === 'move' && Engine.canEndTurn(localRawState)) {
        Engine.endTurn(localRawState);
        game = Engine.sanitizeForClient(localRawState);
        selectedFrom = null;
        resetLocalTurnTimer();
        renderAll();
      }
    }, 1900);
  }

  function handleLocalTurnTimeout() {
    if (mode !== 'local' || localRawState.phase === 'finished' || marsPreviewActive) return;

    const timedOutName = localRawState.turn === Engine.WHITE ? 'Beyaz' : 'Siyah';

    // 10s roll timeout -> auto-roll dice, then start 30s move timer (or auto-pass if blocked)
    if (localRawState.phase === 'roll') {
      const rollRes = Engine.rollDice(localRawState);
      if (!rollRes.ok) return;

      SoundFX.dice();
      selectedFrom = null;
      game = Engine.sanitizeForClient(localRawState);

      if (game.noMovesNotice) {
        clearLocalTurnTimer();
        scheduleLocalAutoPass();
      } else {
        resetLocalTurnTimer(); // Starts fresh 30s move timer
      }

      renderAll();
      return;
    }

    // 30s move timeout -> auto-play remaining moves & confirm turn
    const res = Engine.autoCompleteTurn(localRawState);
    if (!res.ok) return;

    if (localAutoPassTimer) {
      clearTimeout(localAutoPassTimer);
      localAutoPassTimer = null;
    }

    selectedFrom = null;
    game = Engine.sanitizeForClient(localRawState);

    if (res.won) {
      clearLocalTurnTimer();
      if (!res.winner || !res.winner.isMars) {
        SoundFX.win();
      }
      if (localAutoNewGameTimer) clearTimeout(localAutoNewGameTimer);
      const delay = res.winner && res.winner.isMars ? 5200 : 3200;
      localAutoNewGameTimer = setTimeout(function () {
        localAutoNewGameTimer = null;
        if (mode === 'local' && localRawState.phase === 'finished') {
          dispatchNewGame();
        }
      }, delay);
    } else {
      SoundFX.move();
      resetLocalTurnTimer(); // Starts next player's 10s roll timer
    }

    renderAll();
  }

  function renderTurnTimer() {
    const deadline = getActiveTurnDeadline();
    if (!deadline || game.phase === 'finished' || (mode === 'online' && !roomReady)) {
      els.turnTimer.classList.add('hidden');
      els.turnTimer.classList.remove('warning', 'danger');
      return;
    }

    const remainingMs = deadline - Date.now();
    const secs = Math.max(0, Math.ceil(remainingMs / 1000));
    const isRoll = game.phase === 'roll';
    const warnAt = isRoll ? 5 : 10;
    const dangerAt = isRoll ? 3 : 5;

    els.turnTimer.classList.remove('hidden');
    els.turnTimer.textContent = `⏱ ${secs}s`;
    els.turnTimer.title = isRoll
      ? 'Zar atmak için kalan süre (10 sn sonunda otomatik atılır)'
      : 'Oynamak için kalan süre (30 sn sonunda otomatik onaylanır)';
    els.turnTimer.classList.toggle('warning', secs <= warnAt && secs > dangerAt);
    els.turnTimer.classList.toggle('danger', secs <= dangerAt);

    if (mode === 'local' && remainingMs <= 0 && !marsPreviewActive) {
      handleLocalTurnTimeout();
    }
  }

  function startTurnClockLoop() {
    if (turnClockInterval) return;
    turnClockInterval = setInterval(renderTurnTimer, 250);
  }

  function renderAll() {
    renderDirectionUI();
    renderSoundUI();
    renderHUD();
    renderTurnTimer();
    renderBoard();
    renderDiceAndButtons();
  }

  // --- Interaction Handlers ---
  function handlePointClick(ptIdx, targetInfo, isMovableSource) {
    if (!canInteractNow() || game.phase !== 'move') return;

    // 1) If a checker is selected and this point is a legal destination -> move!
    if (selectedFrom !== null && targetInfo) {
      dispatchMove(selectedFrom, ptIdx, targetInfo.die);
      return;
    }

    // 2) Toggle selection if clicking same source
    if (selectedFrom === ptIdx) {
      selectedFrom = null;
      renderBoard();
      return;
    }

    // 3) Select new legal source
    if (isMovableSource) {
      selectedFrom = ptIdx;
      renderBoard();
      return;
    }

    // 4) Clicking elsewhere clears selection
    if (selectedFrom !== null) {
      selectedFrom = null;
      renderBoard();
    }
  }

  function handleQuickDoubleClick(from) {
    if (!canInteractNow() || game.phase !== 'move') return;
    const movesFrom = getCurrentLegalMoves().filter(function (m) {
      return m.from === from;
    });
    if (movesFrom.length === 0) return;

    // Prefer bearing off, otherwise play the highest die move
    movesFrom.sort(function (a, b) {
      if (a.to === 'off' && b.to !== 'off') return -1;
      if (b.to === 'off' && a.to !== 'off') return 1;
      return b.die - a.die;
    });

    dispatchMove(from, movesFrom[0].to, movesFrom[0].die);
  }

  function handleTrayClick(trayEl) {
    if (!canInteractNow() || game.phase !== 'move') return;
    if (selectedFrom === null || trayEl.dataset.canBearOff !== '1') return;
    const die = Number(trayEl.dataset.die) || undefined;
    dispatchMove(selectedFrom, 'off', die);
  }

  // --- Action Dispatchers (Online vs Local) ---
  function dispatchRoll() {
    if (!canInteractNow() || game.phase !== 'roll') return;

    if (mode === 'online') {
      socket.emit('roll_dice');
      return;
    }

    SoundFX.dice();

    // Local Mode
    const res = Engine.rollDice(localRawState);
    if (!res.ok) return;
    game = Engine.sanitizeForClient(localRawState);
    selectedFrom = null;
    resetLocalTurnTimer(); // Starts 30s move timer right after rolling (or clears if Gele)
    renderAll();

    if (game.noMovesNotice) {
      showToast('Gele! Oynanacak hamle yok, sıra geçiyor...');
      scheduleLocalAutoPass();
    }
  }

  function dispatchMove(from, to, die) {
    if (!canInteractNow() || game.phase !== 'move') return;

    if (mode === 'online') {
      selectedFrom = null;
      socket.emit('make_move', { from: from, to: to, die: die });
      return;
    }

    // Local Mode
    const res = Engine.makeMove(localRawState, from, to, die);
    if (!res.ok) {
      showToast(res.error);
      return;
    }

    if (res.won) {
      clearLocalTurnTimer();
      if (!res.winner || !res.winner.isMars) {
        SoundFX.win();
      }
      if (localAutoNewGameTimer) clearTimeout(localAutoNewGameTimer);
      const delay = res.winner && res.winner.isMars ? 5200 : 3200;
      localAutoNewGameTimer = setTimeout(function () {
        localAutoNewGameTimer = null;
        if (mode === 'local' && localRawState.phase === 'finished') {
          dispatchNewGame();
        }
      }, delay);
    } else if (res.move.to === 'off') {
      SoundFX.bearOff();
    } else if (res.move.hit) {
      SoundFX.hit();
    } else {
      SoundFX.move();
    }

    selectedFrom = null;
    game = Engine.sanitizeForClient(localRawState);
    renderAll();
  }

  function dispatchUndo() {
    if (!canInteractNow() || !game.canUndo) return;
    SoundFX.move();

    if (mode === 'online') {
      selectedFrom = null;
      socket.emit('undo_turn');
      return;
    }

    Engine.undoTurn(localRawState);
    selectedFrom = null;
    game = Engine.sanitizeForClient(localRawState);
    renderAll();
  }

  function dispatchEndTurn() {
    if (!canInteractNow() || !game.canEndTurn) return;
    if (localAutoPassTimer) {
      clearTimeout(localAutoPassTimer);
      localAutoPassTimer = null;
    }

    if (mode === 'online') {
      selectedFrom = null;
      socket.emit('end_turn');
      return;
    }

    Engine.endTurn(localRawState);
    selectedFrom = null;
    game = Engine.sanitizeForClient(localRawState);
    resetLocalTurnTimer();
    renderAll();
  }

  function dispatchNewGame() {
    if (localAutoPassTimer) {
      clearTimeout(localAutoPassTimer);
      localAutoPassTimer = null;
    }
    if (localAutoNewGameTimer) {
      clearTimeout(localAutoNewGameTimer);
      localAutoNewGameTimer = null;
    }

    if (mode === 'online') {
      socket.emit('new_game');
      return;
    }

    const nextStarter = localRawState.winner ? localRawState.winner.player : Engine.WHITE;
    localRawState = Engine.createInitialState(nextStarter);
    game = Engine.sanitizeForClient(localRawState);
    selectedFrom = null;
    resetLocalTurnTimer();
    renderAll();
  }

  // --- UI Event Listeners ---
  els.btnRoll.addEventListener('click', dispatchRoll);
  els.btnUndo.addEventListener('click', dispatchUndo);
  els.btnEndTurn.addEventListener('click', dispatchEndTurn);

  els.trayTop.addEventListener('click', function () {
    handleTrayClick(els.trayTop);
  });
  els.trayBottom.addEventListener('click', function () {
    handleTrayClick(els.trayBottom);
  });

  els.btnDirection.addEventListener('click', function () {
    direction = direction === 'right' ? 'left' : 'right';
    localStorage.setItem(DIR_KEY, direction);
    renderDirectionUI();
    renderBoard();
    showToast(direction === 'right' ? 'Toplama yönü: Sağa →' : 'Toplama yönü: ← Sola');
  });

  els.btnSound.addEventListener('click', function () {
    soundEnabled = !soundEnabled;
    localStorage.setItem(SOUND_KEY, soundEnabled ? 'on' : 'off');
    renderSoundUI();
  });

  els.btnCopyLink.addEventListener('click', function () {
    if (mode === 'local') {
      showToast('Online link paylaşmak için projeyi Render.com veya Node.js sunucusunda çalıştır.');
      return;
    }
    const url = window.location.href;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () {
        showToast('Masa linki kopyalandı! Arkadaşına gönderebilirsin.');
      }).catch(function () {
        showToast(url);
      });
    } else {
      showToast(url);
    }
  });

  els.btnNewGame.addEventListener('click', function () {
    if (game.phase !== 'finished' && !window.confirm('Mevcut eli sıfırlayıp yeni el başlatmak istiyor musun?')) {
      return;
    }
    dispatchNewGame();
  });

  els.btnRematch.addEventListener('click', function () {
    dispatchNewGame();
  });

  els.btnMarsRematch.addEventListener('click', function () {
    if (marsPreviewActive) {
      hideMarsOverlay();
      return;
    }
    dispatchNewGame();
  });

  els.btnTestMars.addEventListener('click', function () {
    startMarsSequence('preview-' + Date.now(), 'Beyaz Oyuncu', true);
  });

  els.btnMarsPreviewWin.addEventListener('click', function () {
    marsLocalRoleOverride = 'winner';
    renderMarsResult(marsPreviewActive);
    SoundFX.win();
  });

  els.btnMarsPreviewLose.addEventListener('click', function () {
    marsLocalRoleOverride = 'loser';
    renderMarsResult(marsPreviewActive);
    SoundFX.loser();
  });

  els.btnLeave.addEventListener('click', function () {
    if (mode === 'online' && socket) {
      socket.emit('leave_table');
    }
  });

  els.btnLocalPerspective.addEventListener('click', function () {
    localPerspective = localPerspective === Engine.WHITE ? Engine.BLACK : Engine.WHITE;
    els.btnLocalPerspective.textContent =
      localPerspective === Engine.WHITE ? 'Bakış: Beyaz' : 'Bakış: Siyah';
    renderAll();
  });

  els.emoteBar.querySelectorAll('.btn-emote').forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (mode === 'online' && socket) {
        socket.emit('send_emote', { text: btn.dataset.emote });
      }
    });
  });

  document.addEventListener('keydown', function (ev) {
    if (ev.target && (ev.target.tagName === 'INPUT' || ev.target.tagName === 'TEXTAREA')) return;
    if (ev.key === 'Escape' && marsPreviewActive) {
      hideMarsOverlay();
      return;
    }
    if (
      !els.joinModal.classList.contains('hidden') ||
      !els.fullModal.classList.contains('hidden') ||
      !els.marsOverlay.classList.contains('hidden')
    ) return;

    if (ev.code === 'Space') {
      ev.preventDefault();
      if (!els.btnRoll.disabled) {
        dispatchRoll();
      } else if (!els.btnEndTurn.disabled) {
        dispatchEndTurn();
      }
    } else if (ev.key === 'z' || ev.key === 'Z') {
      if (!els.btnUndo.disabled) {
        dispatchUndo();
      }
    }
  });

  // --- Online Socket.IO Setup & Local Fallback ---
  function startLocalMode(reasonText) {
    mode = 'local';
    roomReady = true;
    myRole = null;
    els.joinModal.classList.add('hidden');
    els.fullModal.classList.add('hidden');
    els.btnLeave.classList.add('hidden');
    els.emoteBar.classList.add('hidden');

    els.infoBanner.classList.remove('hidden');
    els.infoBannerText.textContent =
      reasonText ||
      'Yerel Test Modu aktif (aynı ekranda 2 kişi). Arkadaşınla internetten oynamak için sunucuyu başlat veya Render.com\'a yükle.';
    els.btnTestMars.classList.remove('hidden');
    els.btnLocalPerspective.classList.remove('hidden');

    localRawState = Engine.createInitialState(Engine.WHITE);
    game = Engine.sanitizeForClient(localRawState);
    resetLocalTurnTimer();
    renderAll();
  }

  function applyOnlineState(payload, prevGame) {
    seats = payload.seats || seats;
    roomReady = Boolean(payload.ready);
    const nextGame = payload.game;

    // Play feedback sounds for remote & local state transitions
    if (prevGame && nextGame) {
      if (nextGame.phase === 'finished' && prevGame.phase !== 'finished') {
        if (!nextGame.winner || !nextGame.winner.isMars) {
          SoundFX.win();
        }
      } else if (nextGame.dice.length === 2 && prevGame.dice.length === 0) {
        SoundFX.dice();
      } else if (nextGame.usedDice.length < prevGame.usedDice.length && nextGame.turn === prevGame.turn) {
        SoundFX.move();
      } else if (
        nextGame.lastMove &&
        (!prevGame.lastMove ||
          nextGame.lastMove.from !== prevGame.lastMove.from ||
          nextGame.lastMove.to !== prevGame.lastMove.to ||
          nextGame.usedDice.length !== prevGame.usedDice.length)
      ) {
        if (nextGame.lastMove.to === 'off') SoundFX.bearOff();
        else if (nextGame.lastMove.hit) SoundFX.hit();
        else SoundFX.move();
      }
    }

    game = nextGame;
    if (payload.note) {
      showToast(payload.note);
    }

    if (!roomReady) {
      els.infoBanner.classList.remove('hidden');
      els.infoBannerText.textContent =
        'Masada 1/2 oyuncu var. Yukarıdaki "Link Kopyala" butonuna basıp linki arkadaşına gönder!';
      els.btnTestMars.classList.add('hidden');
      els.btnLocalPerspective.classList.add('hidden');
    } else {
      els.infoBanner.classList.add('hidden');
    }

    renderAll();
  }

  function attemptJoinOnline(name, pin) {
    els.joinError.classList.add('hidden');
    const cleanName = (name || '').trim();
    if (cleanName) {
      localStorage.setItem(NAME_KEY, cleanName);
    }
    lastPinUsed = pin || '';
    socket.emit('join_table', {
      token: getOrCreateToken(),
      name: cleanName,
      pin: lastPinUsed
    });
  }

  els.joinForm.addEventListener('submit', function (ev) {
    ev.preventDefault();
    attemptJoinOnline(els.inputName.value, els.inputPin.value);
  });

  els.btnRetryJoin.addEventListener('click', function () {
    els.fullModal.classList.add('hidden');
    attemptJoinOnline(localStorage.getItem(NAME_KEY) || '', lastPinUsed);
  });

  function initOnlineMode() {
    if (typeof window.io !== 'function' || window.location.protocol === 'file:') {
      startLocalMode();
      return;
    }

    fetch('/api/config')
      .then(function (r) {
        return r.ok ? r.json() : { pinRequired: false };
      })
      .catch(function () {
        return { pinRequired: false };
      })
      .then(function (cfg) {
        pinRequired = Boolean(cfg && cfg.pinRequired);
        if (pinRequired) {
          els.pinField.classList.remove('hidden');
        }

        els.inputName.value = localStorage.getItem(NAME_KEY) || '';
        socket = window.io();

        let connectedOnce = false;
        const fallbackTimer = setTimeout(function () {
          if (!connectedOnce) {
            socket.disconnect();
            startLocalMode('Sunucuya bağlanılamadı — Yerel 2 Kişilik Mod açıldı.');
          }
        }, 3500);

        socket.on('connect', function () {
          connectedOnce = true;
          clearTimeout(fallbackTimer);

          const savedName = localStorage.getItem(NAME_KEY);
          if (savedName && !pinRequired) {
            attemptJoinOnline(savedName, '');
          } else {
            els.joinModal.classList.remove('hidden');
            els.inputName.focus();
          }
        });

        socket.on('joined', function (payload) {
          myRole = payload.role;
          els.joinModal.classList.add('hidden');
          els.fullModal.classList.add('hidden');
          els.btnTestMars.classList.add('hidden');
          els.btnLeave.classList.remove('hidden');
          els.emoteBar.classList.remove('hidden');
          applyOnlineState(payload, null);
        });

        socket.on('state_update', function (payload) {
          applyOnlineState(payload, game);
        });

        socket.on('room_full', function (payload) {
          els.joinModal.classList.add('hidden');
          els.fullModal.classList.remove('hidden');
          els.fullModalDesc.textContent =
            (payload && payload.message) || 'Masa şu an dolu (2/2 oyuncu oynuyor).';

          const s = payload && payload.seats;
          if (s && s.white && s.black) {
            els.fullPlayersList.textContent = `Şu an oynayanlar: ${s.white.name} (Beyaz) vs ${s.black.name} (Siyah)`;
          } else {
            els.fullPlayersList.textContent = 'Aktif oyuncular: 2 / 2';
          }
        });

        socket.on('join_error', function (payload) {
          els.joinModal.classList.remove('hidden');
          els.joinError.textContent = (payload && payload.message) || 'Masaya oturulamadı.';
          els.joinError.classList.remove('hidden');
        });

        socket.on('action_error', function (payload) {
          if (payload && payload.message) showToast(payload.message);
        });

        socket.on('emote', function (payload) {
          if (payload && payload.text) {
            showToast(`${payload.name}: ${payload.text}`, 4000);
          }
        });

        socket.on('left_table', function () {
          myRole = null;
          els.btnLeave.classList.add('hidden');
          els.emoteBar.classList.add('hidden');
          els.joinModal.classList.remove('hidden');
          showToast('Masadan kalktın.');
        });

        socket.on('session_replaced', function (payload) {
          showToast((payload && payload.message) || 'Oyun başka bir sekmede açıldı.', 6000);
        });

        socket.on('disconnect', function () {
          if (mode === 'online') {
            showToast('Sunucu bağlantısı koptu, yeniden bağlanılıyor...');
          }
        });
      });
  }

  // Boot
  startTurnClockLoop();
  renderAll();
  initOnlineMode();
})();
