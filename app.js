import {
  GAME_PARTS,
  SPANISH_ALPHABET,
  VOCABULARIO,
  WHEEL_SECTORS,
} from './data.js';

// --- Web Audio API Synthesized Sound Effects (No external audio files) ---
let audioCtx = null;

function getAudioCtx() {
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) {
      audioCtx = new AudioContextClass();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq, duration = 0.14, type = 'sine', gainValue = 0.08, delay = 0) {
  if (!appState.soundEnabled) return;
  const ctx = getAudioCtx();
  if (!ctx) return;

  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(gainValue, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

function playWheelTick() {
  playTone(620, 0.035, 'triangle', 0.05);
}

function playCorrectSound() {
  playTone(523.25, 0.14, 'triangle', 0.09, 0);
  playTone(659.25, 0.18, 'triangle', 0.09, 0.09);
}

function playWrongSound() {
  playTone(240, 0.18, 'sine', 0.08, 0);
  playTone(196, 0.22, 'sine', 0.07, 0.12);
}

function playLetterHitSound() {
  playTone(587.33, 0.12, 'triangle', 0.09, 0);
  playTone(783.99, 0.15, 'triangle', 0.09, 0.08);
  playTone(1046.5, 0.22, 'triangle', 0.09, 0.16);
}

function playLetterMissSound() {
  playTone(310, 0.15, 'sine', 0.07, 0);
}

function playVictorySound() {
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((n, idx) => {
    playTone(n, 0.24, 'triangle', 0.1, idx * 0.11);
  });
}

// --- Helpers ---
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeLetter(ch) {
  const upper = ch.toUpperCase();
  if (upper === 'Ñ') return 'Ñ';
  return upper.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function normalizeWord(word) {
  return Array.from(word.trim())
    .map((ch) => normalizeLetter(ch))
    .join('');
}

function createPartState() {
  const initialSectorIndex = 3; // 500
  const initialAngle = (360 - (initialSectorIndex * 30 + 15)) % 360;
  return {
    phase: 'ANSWER_QUESTION', // ANSWER_QUESTION | PICK_LETTER | READY_NEXT | ROUND_SUMMARY
    questionIndex: 0,
    selectedOption: null,
    isCorrect: null,
    showTranslation: false,
    showCategoryTranslation: false,
    showInstructionTranslation: false,
    showSolutionTranslation: false,
    revealedLetters: new Set(),
    missedLetters: new Set(),
    recentlyRevealedLetter: null,
    lastLetterResult: null,
    wordSolved: false,
    wordSolvedModalOpen: false,
    guessWordOpen: false,
    guessWordInput: '',
    guessWordFeedback: null,
    finalRevealWord: false,
    score: 0,
    correctCount: 0,
    answeredCount: 0,
    history: [],
    wheelAngle: initialAngle,
    wheelSpinning: false,
    currentSector: WHEEL_SECTORS[initialSectorIndex],
  };
}

// --- Global App State ---
const appState = {
  activePartIndex: 0,
  soundEnabled: true,
  vocabOpen: false,
  vocabRevealed: new Set(),
  parts: GAME_PARTS.map(() => createPartState()),
};

let spinTimeoutId = null;
let tickIntervalIds = [];

function clearSpinTimers() {
  if (spinTimeoutId) {
    clearTimeout(spinTimeoutId);
    spinTimeoutId = null;
  }
  tickIntervalIds.forEach((id) => clearTimeout(id));
  tickIntervalIds = [];
}

function getCurrentPart() {
  return GAME_PARTS[appState.activePartIndex];
}

function getCurrentState() {
  return appState.parts[appState.activePartIndex];
}

function getUniqueSecretLetters(word) {
  return Array.from(new Set(Array.from(word).map((c) => normalizeLetter(c))));
}

function countRevealedTiles(word, revealedLetters) {
  let count = 0;
  for (const ch of word) {
    if (revealedLetters.has(normalizeLetter(ch))) {
      count++;
    }
  }
  return count;
}

function checkWordSolved(part, state) {
  const unique = getUniqueSecretLetters(part.secretWord);
  return unique.every((ch) => state.revealedLetters.has(ch));
}

// --- Wheel Spin Logic (Smooth DOM transform without tearing down SVG) ---
function spinWheel(onFinish) {
  const state = getCurrentState();
  if (state.wheelSpinning) return;

  clearSpinTimers();
  state.wheelSpinning = true;

  const targetIndex = Math.floor(Math.random() * WHEEL_SECTORS.length);
  const sector = WHEEL_SECTORS[targetIndex];
  const sectorCenter = targetIndex * 30 + 15;
  const targetMod = (360 - sectorCenter) % 360;
  const currentMod = ((state.wheelAngle % 360) + 360) % 360;
  let delta = (targetMod - currentMod + 360) % 360;
  if (delta < 60) delta += 360;
  const extraSpins = (3 + Math.floor(Math.random() * 2)) * 360;
  const jitter = Math.floor(Math.random() * 11) - 5; // stays well inside the 30deg slice
  const nextAngle = state.wheelAngle + extraSpins + delta + jitter;

  state.wheelAngle = nextAngle;

  // Apply transform directly to existing SVG rotor for smooth 60fps animation
  const rotor = document.getElementById('wheel-rotor');
  const spinBtn = document.getElementById('wheel-spin-btn');
  const sectorBadge = document.getElementById('sector-readout');

  if (rotor) {
    rotor.getBoundingClientRect();
    requestAnimationFrame(() => {
      const currentRotor = document.getElementById('wheel-rotor');
      if (currentRotor) {
        currentRotor.style.transform = `rotate(${nextAngle}deg)`;
      }
    });
  }
  if (spinBtn) {
    spinBtn.setAttribute('disabled', 'true');
  }
  if (sectorBadge) {
    sectorBadge.textContent = '...';
  }

  // Schedule decelerating peg tick sounds
  const tickDelays = [40, 100, 170, 250, 350, 470, 610, 770, 950];
  tickIntervalIds = tickDelays.map((ms) => setTimeout(() => playWheelTick(), ms));

  spinTimeoutId = setTimeout(() => {
    state.wheelSpinning = false;
    state.currentSector = sector;
    if (typeof onFinish === 'function') {
      onFinish(sector);
    } else {
      render();
    }
  }, 1180);
}

// --- Core Game Actions ---
function handleSelectPart(index) {
  if (index === appState.activePartIndex && !appState.vocabOpen) return;
  clearSpinTimers();
  const prevState = getCurrentState();
  prevState.wheelSpinning = false;

  appState.activePartIndex = index;
  appState.vocabOpen = false;
  render();
}

function handleRestartCurrentPart() {
  clearSpinTimers();
  appState.parts[appState.activePartIndex] = createPartState();
  render();
}

function handleAnswerOption(optionIndex) {
  const part = getCurrentPart();
  const state = getCurrentState();
  if (state.phase !== 'ANSWER_QUESTION' || state.wheelSpinning) return;

  const q = part.questions[state.questionIndex];
  const isCorrect = optionIndex === q.correctIndex;

  state.selectedOption = optionIndex;
  state.isCorrect = isCorrect;
  state.answeredCount += 1;
  state.lastLetterResult = null;
  state.recentlyRevealedLetter = null;
  state.guessWordFeedback = null;
  state.history.push({ id: q.id, correct: isCorrect });

  if (isCorrect) {
    state.correctCount += 1;
    // Award base points for correct answer
    if (state.currentSector.type === 'double') {
      state.score = state.score > 0 ? state.score * 2 : 500;
    } else {
      state.score += state.currentSector.value;
    }
    playCorrectSound();

    // If secret word is not solved yet, unlock the alphabet so the player chooses a letter themselves
    if (!state.wordSolved) {
      state.phase = 'PICK_LETTER';
    } else {
      state.phase = 'READY_NEXT';
    }
  } else {
    playWrongSound();
    // Even if wrong, keep playing without losing progress
    state.phase = 'READY_NEXT';
  }

  render();

  if (state.phase === 'PICK_LETTER') {
    const pickerEl = document.getElementById('letter-picker-section');
    if (pickerEl && window.innerWidth < 1024) {
      pickerEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }
}

function handlePickLetter(letter) {
  const part = getCurrentPart();
  const state = getCurrentState();
  if (state.phase !== 'PICK_LETTER' || state.wordSolved) return;

  const norm = normalizeLetter(letter);
  if (state.revealedLetters.has(norm) || state.missedLetters.has(norm)) return;

  const secretChars = Array.from(part.secretWord).map((c) => normalizeLetter(c));
  const matches = secretChars.filter((c) => c === norm).length;

  if (matches > 0) {
    state.revealedLetters.add(norm);
    state.recentlyRevealedLetter = norm;
    const bonus = matches * 100;
    state.score += bonus;
    state.lastLetterResult = { letter: norm, count: matches, bonus };

    if (checkWordSolved(part, state)) {
      state.wordSolved = true;
      state.wordSolvedModalOpen = true;
      state.score += 1000;
      playVictorySound();
    } else {
      playLetterHitSound();
    }
  } else {
    state.missedLetters.add(norm);
    state.recentlyRevealedLetter = null;
    state.lastLetterResult = { letter: norm, count: 0, bonus: 0 };
    playLetterMissSound();
  }

  state.phase = 'READY_NEXT';
  render();
}

function handleNextQuestion() {
  const part = getCurrentPart();
  const state = getCurrentState();
  if (state.wheelSpinning) return;

  const isLast = state.questionIndex >= part.questions.length - 1;
  if (isLast) {
    state.phase = 'ROUND_SUMMARY';
    render();
    return;
  }

  // Advance question immediately while spinning wheel for the new turn's points
  state.questionIndex += 1;
  state.phase = 'ANSWER_QUESTION';
  state.selectedOption = null;
  state.isCorrect = null;
  state.showTranslation = false;
  state.showCategoryTranslation = false;
  state.showSolutionTranslation = false;
  state.lastLetterResult = null;
  state.recentlyRevealedLetter = null;
  state.guessWordFeedback = null;
  render();

  spinWheel(() => {
    render();
  });
}

function handleGuessWholeWord(rawInput) {
  const part = getCurrentPart();
  const state = getCurrentState();
  const cleaned = normalizeWord(rawInput || '');
  if (!cleaned) return;

  const target = normalizeWord(part.secretWord);
  if (cleaned === target) {
    for (const ch of getUniqueSecretLetters(part.secretWord)) {
      state.revealedLetters.add(ch);
    }
    state.wordSolved = true;
    state.wordSolvedModalOpen = true;
    state.guessWordOpen = false;
    state.guessWordInput = '';
    state.guessWordFeedback = null;
    state.score += 1500;
    if (state.phase === 'PICK_LETTER') {
      state.phase = 'READY_NEXT';
    }
    playVictorySound();
    render();
  } else {
    // Wrong word guess: do NOT end the game, keep playing!
    playWrongSound();
    state.guessWordInput = '';
    state.guessWordFeedback = {
      es: `«${rawInput.trim()}» no es la palabra. ¡Sigue jugando!`,
      hy: `«${rawInput.trim()}» բառը չէ։ Խաղը շարունակվում է։`,
    };
    render();
  }
}

// --- SVG Builders ---
function renderWheelSvg(angle) {
  const cx = 160;
  const cy = 160;
  const r = 144;
  const count = WHEEL_SECTORS.length;
  const sliceDeg = 360 / count;

  const slices = WHEEL_SECTORS.map((sec, i) => {
    const startDeg = i * sliceDeg - 90;
    const endDeg = (i + 1) * sliceDeg - 90;
    const midDeg = startDeg + sliceDeg / 2;

    const startRad = (startDeg * Math.PI) / 180;
    const endRad = (endDeg * Math.PI) / 180;

    const x1 = cx + r * Math.cos(startRad);
    const y1 = cy + r * Math.sin(startRad);
    const x2 = cx + r * Math.cos(endRad);
    const y2 = cy + r * Math.sin(endRad);

    const pathD = `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;

    const textRadius = 104;
    const textRad = (midDeg * Math.PI) / 180;
    const tx = cx + textRadius * Math.cos(textRad);
    const ty = cy + textRadius * Math.sin(textRad);
    const textRotate = midDeg + 90;

    // Outer peg dot at boundary
    const pegR = 140;
    const px = cx + pegR * Math.cos(startRad);
    const py = cy + pegR * Math.sin(startRad);

    return `
      <path d="${pathD}" fill="${sec.color}" stroke="#FBBF24" stroke-width="1.4" stroke-opacity="0.7" />
      <text
        x="${tx.toFixed(1)}"
        y="${ty.toFixed(1)}"
        fill="#FFFBEB"
        font-size="${sec.label.length >= 4 ? '14' : '16'}"
        font-weight="700"
        font-family="Outfit, JetBrains Mono, sans-serif"
        text-anchor="middle"
        dominant-baseline="central"
        transform="rotate(${textRotate.toFixed(1)}, ${tx.toFixed(1)}, ${ty.toFixed(1)})"
      >${sec.label}</text>
      <circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="3.4" fill="#FDE68A" stroke="#260F14" stroke-width="1" />
    `;
  }).join('');

  return `
    <div class="relative mx-auto w-[272px] h-[272px] sm:w-[296px] sm:h-[296px] select-none">
      <!-- Top Pointer Needle -->
      <div class="absolute left-1/2 -top-2.5 -translate-x-1/2 z-20 pointer-events-none" aria-hidden="true">
        <svg width="28" height="32" viewBox="0 0 28 32" fill="none">
          <path d="M14 30L3 6C2.3 4.5 3.4 2.8 5 2.8H23C24.6 2.8 25.7 4.5 25 6L14 30Z" fill="#FBBF24" stroke="#260F14" stroke-width="2.5"/>
          <circle cx="14" cy="9" r="3" fill="#FFFBEB"/>
        </svg>
      </div>

      <svg viewBox="0 0 320 320" class="w-full h-full drop-shadow-[0_14px_30px_rgba(20,5,8,0.55)]" role="img" aria-label="Барабан Поле чудес">
        <!-- Outer Metallic Gold Ring -->
        <circle cx="160" cy="160" r="154" fill="#3B151A" stroke="#F59E0B" stroke-width="4.5" />
        <circle cx="160" cy="160" r="147" fill="none" stroke="#FEF3C7" stroke-opacity="0.45" stroke-width="1" />

        <!-- Rotating Drum -->
        <g id="wheel-rotor" class="wheel-rotor" style="transform: rotate(${angle}deg);">
          ${slices}
          <circle cx="160" cy="160" r="36" fill="#2A0F14" stroke="#FBBF24" stroke-width="3" />
        </g>
      </svg>

      <!-- Center Spin Button -->
      <button
        id="wheel-spin-btn"
        type="button"
        data-action="spin-wheel"
        ${getCurrentState().wheelSpinning ? 'disabled' : ''}
        class="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 w-[70px] h-[70px] rounded-full bg-amber-400 hover:bg-amber-300 active:scale-95 disabled:opacity-70 text-[#2A0F14] font-bold text-xs tracking-tight shadow-lg border-2 border-amber-100 transition-all cursor-pointer flex flex-col items-center justify-center leading-tight focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200"
        title="Պտտել թմբուկը / Girar la ruleta"
      >
        <span class="text-[13px] font-bold">Պտտել</span>
        <span class="text-[11px] font-semibold opacity-85">Girar</span>
      </button>
    </div>
  `;
}

// --- Component Renderers ---
function renderHeader() {
  return `
    <header class="sticky top-0 z-30 bg-[#2A0F14]/95 backdrop-blur border-b border-amber-400/20">
      <div class="max-w-[1240px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
        <!-- Zone 1: Brand Wordmark -->
        <button
          type="button"
          data-action="select-part"
          data-index="0"
          class="font-display text-lg sm:text-[21px] font-bold tracking-tight text-amber-50 whitespace-nowrap shrink-0 cursor-pointer hover:text-amber-300 transition-colors text-left"
        >
          Հրաշքների դաշտ · Español
        </button>

        <!-- Zone 2: Clean Single-Line Nav Links -->
        <nav class="hidden md:flex items-center gap-6 text-[15px] font-medium" aria-label="Բաժիններ">
          ${GAME_PARTS.map((part, idx) => {
            const isActive = !appState.vocabOpen && appState.activePartIndex === idx;
            return `
              <button
                type="button"
                data-action="select-part"
                data-index="${idx}"
                class="relative py-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  isActive
                    ? 'text-amber-300 font-semibold'
                    : 'text-amber-100/80 hover:text-white'
                }"
              >
                ${escapeHtml(part.shortLabel)}
                ${isActive ? '<span class="absolute left-0 right-0 -bottom-[18px] h-[2.5px] bg-amber-400"></span>' : ''}
              </button>
            `;
          }).join('')}
          <button
            type="button"
            data-action="toggle-vocab"
            class="relative py-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              appState.vocabOpen ? 'text-amber-300 font-semibold' : 'text-amber-100/80 hover:text-white'
            }"
          >
            Բառապաշար (20)
            ${appState.vocabOpen ? '<span class="absolute left-0 right-0 -bottom-[18px] h-[2.5px] bg-amber-400"></span>' : ''}
          </button>
        </nav>

        <!-- Zone 3: 1 Primary Action -->
        <div class="flex items-center shrink-0">
          <button
            type="button"
            data-action="restart-part"
            class="px-4 py-2 text-sm font-bold text-[#2A0F14] bg-amber-400 hover:bg-amber-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200"
          >
            Նոր խաղ
          </button>
        </div>
      </div>

      <!-- Mobile Horizontal Part Strip (kept compact for <15% viewport cap) -->
      <div class="md:hidden border-t border-amber-400/15 px-4 py-2 flex items-center gap-4 overflow-x-auto text-sm font-medium">
        ${GAME_PARTS.map((part, idx) => {
          const isActive = !appState.vocabOpen && appState.activePartIndex === idx;
          return `
            <button
              type="button"
              data-action="select-part"
              data-index="${idx}"
              class="whitespace-nowrap shrink-0 pb-0.5 cursor-pointer ${
                isActive ? 'text-amber-300 font-semibold border-b-2 border-amber-400' : 'text-amber-100/80'
              }"
            >
              ${escapeHtml(part.shortLabel)}
            </button>
          `;
        }).join('')}
        <button
          type="button"
          data-action="toggle-vocab"
          class="whitespace-nowrap shrink-0 pb-0.5 cursor-pointer ${
            appState.vocabOpen ? 'text-amber-300 font-semibold border-b-2 border-amber-400' : 'text-amber-100/80'
          }"
        >
          Բառապաշար
        </button>
      </div>
    </header>
  `;
}

function renderWordBoard(part, state) {
  const letters = Array.from(part.secretWord);
  const revealedCount = countRevealedTiles(part.secretWord, state.revealedLetters);

  const tilesHtml = letters
    .map((ch) => {
      const norm = normalizeLetter(ch);
      const isOpen = state.revealedLetters.has(norm) || state.finalRevealWord;
      const isRecent = state.recentlyRevealedLetter === norm && isOpen;
      return `
        <div class="word-tile ${isOpen && !isRecent ? 'is-revealed' : ''} w-11 h-13 sm:w-13 sm:h-15 md:w-14 md:h-16" ${
          isRecent ? 'data-flip-now="true"' : ''
        }>
          <div class="word-tile-inner relative w-full h-full">
            <!-- Closed Tile (Front) -->
            <div class="word-tile-face absolute inset-0 rounded-lg bg-[#5A1E24] border border-amber-400/50 flex items-center justify-center shadow-inner">
              <div class="w-2.5 h-2.5 rounded-xs rotate-45 bg-amber-300/30 border border-amber-200/45"></div>
            </div>
            <!-- Open Tile (Back) -->
            <div class="word-tile-face word-tile-back absolute inset-0 rounded-lg ${
              isRecent
                ? 'bg-emerald-500 border-emerald-100 text-white'
                : 'bg-[#FFFDF7] border-amber-400 text-[#260F14]'
            } border-2 flex items-center justify-center font-display text-2xl sm:text-3xl font-extrabold shadow-md">
              ${escapeHtml(ch)}
            </div>
          </div>
        </div>
      `;
    })
    .join('');

  return `
    <section class="bg-[#3B151B] border border-amber-400/25 rounded-xl p-5 sm:p-6 shadow-[0_12px_30px_rgba(20,5,8,0.35)]">
      <!-- Top HUD Row: Clean unboxed metadata with typographic separators -->
      <div class="flex flex-wrap items-center justify-between gap-y-2.5 gap-x-6 pb-4 border-b border-amber-300/20">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-amber-100/90">
          <span class="font-bold text-white">${escapeHtml(part.titleHy)}</span>
          <span aria-hidden="true" class="text-amber-300/45">·</span>
          <span class="text-amber-200/85">${escapeHtml(part.level)}</span>
          <span aria-hidden="true" class="text-amber-300/45">·</span>
          <span class="font-mono-num text-amber-300 font-bold">Միավոր / Puntos: ${state.score}</span>
          <span aria-hidden="true" class="text-amber-300/45">·</span>
          <span class="font-mono-num">Ճիշտ / Aciertos: ${state.correctCount}/${state.answeredCount}</span>
          <span aria-hidden="true" class="text-amber-300/45">·</span>
          <span class="font-mono-num">Տառեր / Letras: ${revealedCount}/${letters.length}</span>
        </div>

        <div class="flex items-center gap-2.5">
          ${
            !state.wordSolved
              ? `
                <button
                  type="button"
                  data-action="toggle-guess-word"
                  class="px-3.5 py-2 text-xs sm:text-sm font-semibold text-amber-100 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/45 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Գուշակել բառը / Adivinar palabra
                </button>
              `
              : `<span class="text-sm font-bold text-emerald-300 whitespace-nowrap">✓ Բառը գուշակված է / ¡Palabra resuelta!</span>`
          }
          <button
            type="button"
            data-action="toggle-sound"
            aria-label="Ձայնի կարգավորում"
            class="px-3 py-2 text-xs sm:text-sm font-medium text-amber-100/90 hover:text-white bg-white/8 hover:bg-white/14 border border-amber-200/20 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            ${appState.soundEnabled ? 'Ձայնը՝ միացված' : 'Ձայնը՝ անջատված'}
          </button>
        </div>
      </div>

      <!-- Secret Word Tiles (Strictly NO Hints!) -->
      <div class="pt-5 pb-2 flex flex-col items-center">
        <div class="flex flex-wrap items-center justify-center gap-2 sm:gap-2.5" aria-label="Գաղտնի բառ">
          ${tilesHtml}
        </div>
        <p class="mt-3.5 text-sm text-amber-100/75 text-center">
          Գաղտնի բառ (${letters.length} տառ) · Առանց հուշումների / Palabra secreta (${letters.length} letras) · Sin pistas
        </p>
      </div>

      <!-- Optional Whole-Word Guess Inline Form -->
      ${
        state.guessWordOpen && !state.wordSolved
          ? `
            <form data-action="submit-word-guess" class="mt-4 pt-4 border-t border-amber-300/20 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5 max-w-lg mx-auto animate-pop">
              <input
                type="text"
                name="wordGuess"
                value="${escapeHtml(state.guessWordInput)}"
                autocomplete="off"
                spellcheck="false"
                placeholder="Գրիր իսպաներեն բառը / Escribe la palabra..."
                class="flex-1 px-4 py-2.5 text-base bg-[#260F14] text-white placeholder-amber-200/50 border border-amber-400/35 rounded-lg focus:outline-none focus:border-amber-300"
              />
              <button
                type="submit"
                class="px-4 py-2.5 text-sm font-bold bg-amber-400 hover:bg-amber-300 text-[#2A0F14] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Ստուգել / Comprobar
              </button>
              <button
                type="button"
                data-action="toggle-guess-word"
                class="px-3.5 py-2.5 text-sm font-medium text-amber-100 hover:text-white bg-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Փակել
              </button>
            </form>
          `
          : ''
      }

      ${
        state.guessWordFeedback
          ? `
            <div class="mt-3 text-center text-sm text-amber-200 animate-pop">
              <span class="font-semibold">${escapeHtml(state.guessWordFeedback.hy)}</span>
              <span class="mx-1.5 text-amber-300/50">·</span>
              <span class="text-amber-100/90">${escapeHtml(state.guessWordFeedback.es)}</span>
            </div>
          `
          : ''
      }
    </section>
  `;
}

function renderLeftColumn(part, state) {
  const canPickLetter = state.phase === 'PICK_LETTER' && !state.wordSolved;

  const lettersHtml = SPANISH_ALPHABET.map((letter) => {
    const isHit = state.revealedLetters.has(letter);
    const isMiss = state.missedLetters.has(letter);
    const isUsed = isHit || isMiss;

    let btnClass =
      'bg-[#4E1C23] text-amber-50 border-amber-300/20 hover:bg-[#66252E] hover:border-amber-300';
    let symbol = '';

    if (isHit) {
      btnClass = 'bg-emerald-600/30 text-emerald-100 border-emerald-400/80';
      symbol = '<span class="text-[11px] leading-none block text-emerald-300">✓</span>';
    } else if (isMiss) {
      btnClass = 'bg-[#260F14]/75 text-amber-200/35 border-amber-200/10 line-through';
      symbol = '<span class="text-[11px] leading-none block text-amber-200/40">×</span>';
    } else if (canPickLetter) {
      btnClass =
        'bg-amber-400/20 text-amber-50 border-amber-300 hover:bg-amber-400 hover:text-[#2A0F14] cursor-pointer';
    } else {
      btnClass = 'bg-[#4A1A21] text-amber-100/65 border-amber-300/15 opacity-80 cursor-not-allowed';
    }

    return `
      <button
        type="button"
        data-action="pick-letter"
        data-letter="${letter}"
        ${!canPickLetter || isUsed ? 'disabled' : ''}
        class="h-11 rounded-lg border font-display text-base font-bold transition-all flex flex-col items-center justify-center focus-visible:outline-2 focus-visible:outline-amber-200 ${btnClass}"
        aria-label="Տառ ${letter}"
      >
        <span class="leading-none">${letter}</span>
        ${symbol}
      </button>
    `;
  }).join('');

  return `
    <div class="lg:col-span-5 xl:col-span-4 flex flex-col gap-5">
      <!-- Wheel Panel -->
      <section class="bg-[#3B151B] border border-amber-400/25 rounded-xl p-5 shadow-[0_12px_28px_rgba(20,5,8,0.3)]">
        <div class="flex items-center justify-between gap-2 mb-4">
          <h2 class="font-display text-base font-bold text-white">Թմբուկ / La Ruleta</h2>
          <div class="text-sm text-amber-100/90 font-mono-num">
            Հատված:
            <span id="sector-readout" class="text-amber-300 font-bold ml-1">${
              state.wheelSpinning ? '...' : escapeHtml(state.currentSector.label)
            }</span>
          </div>
        </div>

        ${renderWheelSvg(state.wheelAngle)}

        <p class="mt-3.5 text-sm text-amber-100/75 text-center">
          Պտտիր թմբուկը միավորների համար · Gira para sumar puntos
        </p>
      </section>

      <!-- Alphabet Letter Picker -->
      <section
        id="letter-picker-section"
        class="bg-[#3B151B] rounded-xl p-5 border transition-colors shadow-[0_12px_28px_rgba(20,5,8,0.3)] ${
          canPickLetter
            ? 'border-amber-300 shadow-[0_0_0_2px_rgba(251,191,36,0.35)]'
            : 'border-amber-400/25'
        }"
      >
        <div class="mb-3.5">
          <div class="flex items-center justify-between gap-2">
            <h2 class="font-display text-base font-bold text-white">Իսպաներեն այբուբեն</h2>
            <span class="text-sm font-semibold ${canPickLetter ? 'text-amber-300' : 'text-amber-200/70'}">
              ${
                state.wordSolved
                  ? 'Բացված է'
                  : canPickLetter
                    ? 'Ընտրիր 1 տառ'
                    : 'Սպասում է պատասխանի'
              }
            </span>
          </div>
          <p class="mt-1.5 text-sm leading-snug ${canPickLetter ? 'text-amber-200' : 'text-amber-100/75'}">
            ${
              state.wordSolved
                ? 'Բառն արդեն բացված է, կարող ես շարունակել հարցերը։'
                : canPickLetter
                  ? 'Պատասխանդ ճիշտ է։ Ինքդ ընտրիր մեկ տառ ցուցակից՝ գաղտնի բառը բացելու համար։'
                  : 'Ճիշտ պատասխանից հետո այստեղ ինքդ կընտրես տառ։'
            }
          </p>
        </div>

        <div class="grid grid-cols-7 sm:grid-cols-9 lg:grid-cols-7 gap-1.5">
          ${lettersHtml}
        </div>
      </section>
    </div>
  `;
}

function renderQuestionCard(part, state) {
  if (state.phase === 'ROUND_SUMMARY') {
    return renderRoundSummary(part, state);
  }

  const q = part.questions[state.questionIndex];
  const optionLetters = ['A', 'B', 'C', 'D'];
  const isAnswered = state.phase !== 'ANSWER_QUESTION';
  const progressPct = Math.round(((state.questionIndex + (isAnswered ? 1 : 0)) / part.questions.length) * 100);

  // Format Spanish sentence: when answered, fill in the blank cleanly for Parts 1 & 2
  let spanishDisplay = escapeHtml(q.es);
  if (!part.isMath && isAnswered) {
    const answerText = escapeHtml(q.options[q.correctIndex]);
    spanishDisplay = spanishDisplay.replace(
      '___',
      `<span class="font-bold text-emerald-800 underline decoration-emerald-500 decoration-2 underline-offset-4">${answerText}</span>`
    );
  } else if (!part.isMath) {
    spanishDisplay = spanishDisplay.replace(
      '___',
      `<span class="inline-block min-w-[3.4rem] border-b-2 border-amber-600 text-center text-amber-800 font-bold px-1">___</span>`
    );
  }

  const optionsHtml = q.options
    .map((opt, idx) => {
      const isSelected = state.selectedOption === idx;
      const isRightOption = idx === q.correctIndex;

      let stateClass =
        'bg-[#FFF8EC] hover:bg-[#FDEFD6] border-[#E8D5B8] hover:border-amber-500 text-[#231411] cursor-pointer';
      let statusTag = '';

      if (isAnswered) {
        if (isRightOption) {
          stateClass = 'bg-emerald-50 border-emerald-600 text-emerald-950';
          statusTag = '<span class="text-sm font-bold text-emerald-800 whitespace-nowrap shrink-0">✓ Ճիշտ</span>';
        } else if (isSelected && !isRightOption) {
          stateClass = 'bg-rose-50 border-rose-500 text-rose-950';
          statusTag = '<span class="text-sm font-bold text-rose-800 whitespace-nowrap shrink-0">✗ Սխալ</span>';
        } else {
          stateClass = 'bg-[#FBF6EE] border-[#EDE2D0] text-[#8C7768]';
        }
      }

      return `
        <button
          type="button"
          data-action="answer-option"
          data-index="${idx}"
          ${isAnswered || state.wheelSpinning ? 'disabled' : ''}
          class="w-full min-h-[58px] px-4 py-3.5 rounded-xl border text-left transition-all flex items-center justify-between gap-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 ${stateClass}"
        >
          <span class="flex items-center gap-3.5 min-w-0">
            <span class="w-8 h-8 rounded-lg font-display text-sm font-bold flex items-center justify-center shrink-0 ${
              isAnswered && isRightOption
                ? 'bg-emerald-700 text-white'
                : isAnswered && isSelected
                  ? 'bg-rose-700 text-white'
                  : 'bg-[#F2DFC1] text-[#5C2B12]'
            }">${optionLetters[idx]}</span>
            <span class="text-[17px] font-semibold leading-snug">${escapeHtml(opt)}</span>
          </span>
          ${statusTag}
        </button>
      `;
    })
    .join('');

  // Build feedback bar
  let feedbackHtml = '';
  if (state.phase === 'PICK_LETTER') {
    feedbackHtml = `
      <div class="mt-6 p-4 sm:p-5 rounded-xl bg-emerald-50 border border-emerald-400 text-emerald-950 animate-pop">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <p class="text-base font-bold text-emerald-900">
              ✓ Ճիշտ է / ¡Correcto!
              ${
                state.currentSector.type === 'double'
                  ? ' (×2 միավոր)'
                  : ` (+${state.currentSector.value} միավոր)`
              }
            </p>
            <p class="mt-1 text-[15px] text-emerald-950 leading-relaxed">
              Հիմա ինքդ ընտրիր մեկ տառ իսպաներեն այբուբենից (ձախ կողմում)։
              <span class="text-emerald-800">· Ahora elige una letra del alfabeto.</span>
            </p>
          </div>
        </div>
        ${
          part.isMath && q.solutionEs
            ? renderMathSolutionBox(q, state)
            : ''
        }
      </div>
    `;
  } else if (state.phase === 'READY_NEXT') {
    const letterNote = state.lastLetterResult
      ? state.lastLetterResult.count > 0
        ? `<p class="mt-1.5 text-[15px] font-semibold text-emerald-900">✓ Տառ «${state.lastLetterResult.letter}» — գտնվեց ${state.lastLetterResult.count} անգամ (+${state.lastLetterResult.bonus} բոնուս)։</p>`
        : `<p class="mt-1.5 text-[15px] font-medium text-[#4A2E26]">× Տառ «${state.lastLetterResult.letter}» բառում չկա · La letra «${state.lastLetterResult.letter}» no está en la palabra.</p>`
      : '';

    const isLastQuestion = state.questionIndex >= part.questions.length - 1;

    feedbackHtml = `
      <div class="mt-6 p-4 sm:p-5 rounded-xl border animate-pop ${
        state.isCorrect
          ? 'bg-emerald-50 border-emerald-400 text-emerald-950'
          : 'bg-rose-50 border-rose-300 text-rose-950'
      }">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div class="min-w-0">
            <p class="text-base font-bold ${state.isCorrect ? 'text-emerald-900' : 'text-rose-900'}">
              ${
                state.isCorrect
                  ? '✓ Ճիշտ է / ¡Correcto!'
                  : `✗ Սխալ է / Incorrecto · Ճիշտ պատասխանը՝ ${optionLetters[q.correctIndex]}) ${escapeHtml(q.options[q.correctIndex])}`
              }
            </p>
            ${
              !state.isCorrect
                ? '<p class="mt-1 text-sm sm:text-[15px] text-rose-900">Ոչինչ, խաղը շարունակվում է։ · No pasa nada, el juego continúa.</p>'
                : ''
            }
            ${letterNote}
          </div>

          <button
            type="button"
            data-action="next-question"
            class="px-5 py-3 text-[15px] font-bold bg-[#7C1D24] hover:bg-[#991B1B] text-amber-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7C1D24]"
          >
            ${isLastQuestion ? 'Ամփոփել արդյունքները →' : 'Պտտել և հաջորդը →'}
          </button>
        </div>

        ${
          part.isMath && q.solutionEs
            ? renderMathSolutionBox(q, state)
            : ''
        }
      </div>
    `;
  }

  return `
    <div class="lg:col-span-7 xl:col-span-8 flex flex-col gap-5">
      <section class="bg-[#FFFDF7] text-[#231411] rounded-xl p-5 sm:p-8 shadow-[0_16px_38px_rgba(20,5,8,0.4)] border border-amber-200/70">
        <!-- Top Question Metadata (Unboxed, clean separators) -->
        <div class="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#EBDCC5]">
          <button
            type="button"
            data-action="toggle-category-translation"
            class="text-left text-sm sm:text-[15px] font-semibold text-[#6E3B26] hover:text-[#231411] transition-colors cursor-pointer"
            title="Կտտացրու՝ թեմայի թարգմանությունը տեսնելու համար"
          >
            <span>${escapeHtml(q.categoryEs)}</span>
            ${
              state.showCategoryTranslation
                ? `<span class="text-[#B45309] font-semibold"> — ${escapeHtml(q.categoryHy)}</span>`
                : `<span class="text-[#9A6B52] font-normal ml-1.5">(թարգմանել)</span>`
            }
          </button>

          <span class="font-mono-num text-sm font-bold text-[#7C3F23] whitespace-nowrap shrink-0">
            Հարց ${state.questionIndex + 1} / ${part.questions.length}
          </span>
        </div>

        <!-- Clickable Spanish Instruction -->
        <button
          type="button"
          data-action="toggle-instruction-translation"
          class="mt-3.5 text-left text-sm text-[#6E5347] hover:text-[#231411] transition-colors cursor-pointer block"
        >
          <span>${escapeHtml(part.instructionEs)}</span>
          ${
            state.showInstructionTranslation
              ? `<span class="block mt-1 text-[#231411] font-medium">${escapeHtml(part.instructionHy)}</span>`
              : ''
          }
        </button>

        <!-- Primary Click-to-Translate Spanish Question Block -->
        <div
          role="button"
          tabindex="0"
          data-action="toggle-translation"
          aria-expanded="${state.showTranslation ? 'true' : 'false'}"
          class="mt-4 p-5 sm:p-6 rounded-xl bg-[#FDF4E3] hover:bg-[#FCEBD0] border border-[#E7CFA7] hover:border-amber-500 transition-colors cursor-pointer group focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600"
        >
          <div class="flex items-start justify-between gap-4">
            <p class="text-xl sm:text-[23px] font-semibold leading-[1.55] text-[#1E100E]">
              ${spanishDisplay}
            </p>
            <span class="shrink-0 mt-1 text-sm font-bold text-[#B45309] group-hover:text-[#92400E] whitespace-nowrap flex items-center gap-1.5">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/>
              </svg>
              ${state.showTranslation ? 'Թաքցնել' : 'Թարգմանել'}
            </span>
          </div>

          <p class="mt-3 text-sm text-[#7A543E]">
            ${
              state.showTranslation
                ? 'Հայերեն թարգմանություն (կտտացրու՝ թաքցնելու համար)'
                : 'Կտտացրու իսպաներեն տեքստի վրա՝ հայերեն թարգմանությունը բացելու համար'
            }
          </p>

          ${
            state.showTranslation
              ? `
                <div class="translation-panel mt-3.5 pt-3.5 border-t border-[#E4C592] text-base sm:text-[18px] font-medium text-[#2A1713] leading-[1.65] animate-pop">
                  ${escapeHtml(q.hy)}
                </div>
              `
              : ''
          }
        </div>

        <!-- Answer Options -->
        <div class="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          ${optionsHtml}
        </div>

        <!-- Feedback & Next Step -->
        ${feedbackHtml}

        <!-- Progress Footer -->
        <div class="mt-6 pt-4 border-t border-[#EFE3D0] flex items-center justify-between gap-4">
          <div class="flex-1 h-2 bg-[#F3E6D3] rounded-full overflow-hidden">
            <div class="h-full bg-gradient-to-r from-[#D97706] to-[#EA580C] transition-all duration-300" style="width: ${progressPct}%"></div>
          </div>
          <span class="font-mono-num text-sm font-semibold text-[#6E5347] whitespace-nowrap shrink-0">
            ${progressPct}% · ${state.correctCount} ճիշտ
          </span>
        </div>
      </section>

      <!-- Subtle Keyboard & Game Note -->
      <div class="flex flex-wrap items-center justify-between gap-2 px-1 text-sm text-amber-100/75">
        <span>Ստեղներ՝ 1–4 պատասխանի համար · T թարգմանության համար · Enter հաջորդ հարցի համար</span>
        ${
          part.isMath
            ? `
              <button
                type="button"
                data-action="toggle-vocab"
                class="text-amber-300 hover:text-amber-200 font-semibold underline underline-offset-4 cursor-pointer whitespace-nowrap"
              >
                Բացել օգտակար բառապաշարը (20)
              </button>
            `
            : ''
        }
      </div>
    </div>
  `;
}

function renderMathSolutionBox(q, state) {
  return `
    <button
      type="button"
      data-action="toggle-solution-translation"
      class="mt-3 pt-3 border-t border-current/20 w-full text-left text-sm sm:text-[15px] cursor-pointer block"
      title="Կտտացրու՝ լուծման հայերեն տարբերակը տեսնելու համար"
    >
      <span class="font-semibold">Respuesta:</span>
      <span class="font-mono-num font-bold ml-1">${escapeHtml(q.solutionEs)}</span>
      ${
        state.showSolutionTranslation
          ? `<span class="block mt-1.5 text-[#2A1713] font-medium"><span class="font-bold">Պատասխան․</span> ${escapeHtml(q.solutionHy)}</span>`
          : `<span class="ml-2 text-sm opacity-80 underline underline-offset-2">(կտտացրու հայերենի համար)</span>`
      }
    </button>
  `;
}

function renderRoundSummary(part, state) {
  const accuracy = Math.round((state.correctCount / part.questions.length) * 100);
  const nextPartIdx = (appState.activePartIndex + 1) % GAME_PARTS.length;

  return `
    <div class="lg:col-span-7 xl:col-span-8">
      <section class="bg-[#FFFDF7] text-[#231411] rounded-xl p-6 sm:p-8 shadow-[0_16px_38px_rgba(20,5,8,0.4)] border border-amber-200/70 animate-pop">
        <p class="text-sm font-bold text-[#B45309]">
          ${escapeHtml(part.titleEs)} · Ավարտված է
        </p>
        <h2 class="mt-2 font-display text-2xl sm:text-3xl font-bold text-[#231411]">
          ${
            state.wordSolved
              ? 'Շնորհավորում ենք՝ բառը գուշակված է։'
              : 'Բոլոր 30 հարցերն ավարտված են։'
          }
        </h2>
        <p class="mt-2.5 text-base text-[#5C4136] leading-relaxed">
          ${
            state.wordSolved
              ? `Գաղտնի բառը՝ ${escapeHtml(part.secretWord)}։ Դուք ավարտեցիք այս բաժնի բոլոր հարցերը։`
              : state.finalRevealWord
                ? `Գաղտնի բառն էր՝ ${escapeHtml(part.secretWord)}։`
                : 'Կարող ես փորձել վերջին անգամ գուշակել գաղտնի բառը կամ բացել այն։'
          }
        </p>

        <!-- Summary Metrics -->
        <div class="mt-6 grid grid-cols-3 gap-4 py-5 border-y border-[#EBDCC5]">
          <div>
            <p class="text-sm text-[#7A543E]">Միավորներ</p>
            <p class="mt-1 font-mono-num text-2xl sm:text-3xl font-bold text-[#231411]">${state.score}</p>
          </div>
          <div>
            <p class="text-sm text-[#7A543E]">Ճիշտ պատասխաններ</p>
            <p class="mt-1 font-mono-num text-2xl sm:text-3xl font-bold text-emerald-700">${state.correctCount}/${part.questions.length}</p>
          </div>
          <div>
            <p class="text-sm text-[#7A543E]">Ճշգրտություն</p>
            <p class="mt-1 font-mono-num text-2xl sm:text-3xl font-bold text-[#B45309]">${accuracy}%</p>
          </div>
        </div>

        <div class="mt-6 flex flex-wrap items-center gap-3">
          ${
            !state.wordSolved && !state.finalRevealWord
              ? `
                <button
                  type="button"
                  data-action="reveal-secret-word"
                  class="px-4 py-2.5 text-sm sm:text-[15px] font-bold bg-amber-400 hover:bg-amber-300 text-[#2A0F14] rounded-lg transition-colors cursor-pointer"
                >
                  Բացել գաղտնի բառը / Mostrar palabra
                </button>
              `
              : ''
          }
          <button
            type="button"
            data-action="select-part"
            data-index="${nextPartIdx}"
            class="px-5 py-2.5 text-sm sm:text-[15px] font-bold bg-[#7C1D24] hover:bg-[#991B1B] text-amber-50 rounded-lg transition-colors cursor-pointer"
          >
            Անցնել՝ ${escapeHtml(GAME_PARTS[nextPartIdx].shortLabel)} →
          </button>
          <button
            type="button"
            data-action="restart-part"
            class="px-4 py-2.5 text-sm sm:text-[15px] font-semibold text-[#4A2E26] hover:text-[#231411] bg-[#F5E8D3] hover:bg-[#EBD6B7] rounded-lg transition-colors cursor-pointer"
          >
            Խաղալ նորից / Jugar de nuevo
          </button>
        </div>
      </section>
    </div>
  `;
}

function renderVocabView() {
  const allRevealed = appState.vocabRevealed.size === VOCABULARIO.length;

  const cardsHtml = VOCABULARIO.map((item, idx) => {
    const isOpen = appState.vocabRevealed.has(idx);
    return `
      <button
        type="button"
        data-action="toggle-vocab-item"
        data-index="${idx}"
        class="p-5 rounded-xl border text-left transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-300 ${
          isOpen
            ? 'bg-[#FFFDF7] text-[#231411] border-amber-400 shadow-md'
            : 'bg-[#3B151B] hover:bg-[#4F1D25] text-white border-amber-400/25 hover:border-amber-300'
        }"
      >
        <div class="flex items-start justify-between gap-2.5">
          <span class="text-lg font-bold leading-snug">${escapeHtml(item.es)}</span>
          <span class="text-sm font-semibold shrink-0 ${isOpen ? 'text-[#B45309]' : 'text-amber-300'}">
            ${isOpen ? 'Թաքցնել' : 'Թարգմանել'}
          </span>
        </div>
        ${
          isOpen
            ? `<p class="mt-3 pt-3 border-t border-[#EBDCC5] text-base font-medium text-[#3D241C] leading-relaxed animate-pop">${escapeHtml(item.hy)}</p>`
            : `<p class="mt-2.5 text-sm text-amber-100/70">Կտտացրու՝ հայերեն թարգմանությունը բացելու համար</p>`
        }
      </button>
    `;
  }).join('');

  return `
    <section class="max-w-[1240px] mx-auto px-4 sm:px-6 py-8">
      <div class="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-amber-400/25">
        <div>
          <h1 class="font-display text-2xl sm:text-3xl font-bold text-white">
            Vocabulario útil — Օգտակար բառապաշար
          </h1>
          <p class="mt-1.5 text-base text-amber-100/85">
            Կտտացրու ցանկացած իսպաներեն արտահայտության վրա՝ հայերեն թարգմանությունը տեսնելու համար։
          </p>
        </div>

        <div class="flex items-center gap-3">
          <button
            type="button"
            data-action="toggle-vocab-all"
            class="px-4 py-2.5 text-sm font-semibold text-amber-100 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/45 rounded-lg transition-colors cursor-pointer"
          >
            ${allRevealed ? 'Թաքցնել բոլորը' : 'Բացել բոլոր թարգմանությունները'}
          </button>
          <button
            type="button"
            data-action="toggle-vocab"
            class="px-4 py-2.5 text-sm font-bold text-[#2A0F14] bg-amber-400 hover:bg-amber-300 rounded-lg transition-colors cursor-pointer"
          >
            Վերադառնալ խաղին
          </button>
        </div>
      </div>

      <div class="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        ${cardsHtml}
      </div>
    </section>
  `;
}

function renderVictoryModal(part, state) {
  if (!state.wordSolvedModalOpen) return '';
  const nextPartIdx = (appState.activePartIndex + 1) % GAME_PARTS.length;
  const remainingQuestions = part.questions.length - 1 - state.questionIndex;

  return `
    <div class="fixed inset-0 z-50 bg-[#1B090C]/80 backdrop-blur-xs flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="victory-title">
      <div class="w-full max-w-md bg-[#FFFDF7] text-[#231411] rounded-2xl p-6 sm:p-7 shadow-2xl border-2 border-amber-400 animate-pop">
        <p class="text-sm font-bold text-emerald-700">
          ✓ Հրաշքների դաշտ · ¡Palabra descubierta!
        </p>
        <h2 id="victory-title" class="mt-2 font-display text-2xl sm:text-3xl font-bold text-[#231411]">
          Բառը գուշակված է։
        </h2>
        <div class="mt-4 py-3.5 px-4 rounded-xl bg-[#3B151B] text-amber-300 font-display text-2xl sm:text-3xl font-extrabold tracking-[0.18em] text-center border border-amber-400/40">
          ${escapeHtml(part.secretWord)}
        </div>
        <p class="mt-4 text-base text-[#4A2E26] leading-relaxed">
          Ընդհանուր միավորներ՝ <strong class="font-mono-num text-[#231411]">${state.score}</strong> ·
          Ճիշտ պատասխաններ՝ <strong class="font-mono-num text-[#231411]">${state.correctCount}/${state.answeredCount}</strong>։
        </p>

        <div class="mt-6 flex flex-col gap-2.5">
          ${
            remainingQuestions > 0
              ? `
                <button
                  type="button"
                  data-action="close-victory-modal"
                  class="w-full py-3 px-4 text-[15px] font-bold bg-amber-400 hover:bg-amber-300 text-[#2A0F14] rounded-lg transition-colors cursor-pointer"
                >
                  Շարունակել մնացած հարցերը (${remainingQuestions})
                </button>
              `
              : ''
          }
          <button
            type="button"
            data-action="select-part"
            data-index="${nextPartIdx}"
            class="w-full py-3 px-4 text-[15px] font-bold bg-[#7C1D24] hover:bg-[#991B1B] text-amber-50 rounded-lg transition-colors cursor-pointer"
          >
            Անցնել՝ ${escapeHtml(GAME_PARTS[nextPartIdx].shortLabel)} →
          </button>
          <button
            type="button"
            data-action="restart-part"
            class="w-full py-3 px-4 text-[15px] font-semibold text-[#4A2E26] hover:text-[#231411] bg-[#F5E8D3] hover:bg-[#EBD6B7] rounded-lg transition-colors cursor-pointer"
          >
            Խաղալ նորից / Jugar de nuevo
          </button>
        </div>
      </div>
    </div>
  `;
}

// --- Main Render Function ---
function render() {
  const root = document.getElementById('app');
  if (!root) return;

  const part = getCurrentPart();
  const state = getCurrentState();

  root.innerHTML = `
    <div class="min-h-screen flex flex-col">
      ${renderHeader()}

      <main class="flex-1">
        ${
          appState.vocabOpen
            ? renderVocabView()
            : `
              <div class="max-w-[1240px] mx-auto px-4 sm:px-6 py-6 sm:py-8 flex flex-col gap-6">
                ${renderWordBoard(part, state)}

                <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  ${renderLeftColumn(part, state)}
                  ${renderQuestionCard(part, state)}
                </div>
              </div>
            `
        }
      </main>

      ${renderVictoryModal(part, state)}
    </div>
  `;

  // Trigger 3D flip animation for newly revealed letters on the next paint frame
  const flipTargets = root.querySelectorAll('[data-flip-now="true"]');
  if (flipTargets.length > 0) {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        flipTargets.forEach((el) => {
          el.classList.add('is-revealed');
          el.removeAttribute('data-flip-now');
        });
      });
    });
    state.recentlyRevealedLetter = null;
  }
}

// --- Event Delegation ---
function setupEventListeners() {
  const root = document.getElementById('app');
  if (!root) return;

  root.addEventListener('click', (event) => {
    const target = event.target.closest('[data-action]');
    if (!target) return;

    const action = target.getAttribute('data-action');
    const state = getCurrentState();

    switch (action) {
      case 'select-part': {
        const idx = Number(target.getAttribute('data-index'));
        if (!Number.isNaN(idx)) handleSelectPart(idx);
        break;
      }
      case 'restart-part':
        handleRestartCurrentPart();
        break;
      case 'toggle-sound':
        appState.soundEnabled = !appState.soundEnabled;
        render();
        break;
      case 'toggle-vocab':
        appState.vocabOpen = !appState.vocabOpen;
        render();
        break;
      case 'toggle-vocab-item': {
        const idx = Number(target.getAttribute('data-index'));
        if (appState.vocabRevealed.has(idx)) {
          appState.vocabRevealed.delete(idx);
        } else {
          appState.vocabRevealed.add(idx);
        }
        render();
        break;
      }
      case 'toggle-vocab-all':
        if (appState.vocabRevealed.size === VOCABULARIO.length) {
          appState.vocabRevealed.clear();
        } else {
          VOCABULARIO.forEach((_, idx) => appState.vocabRevealed.add(idx));
        }
        render();
        break;
      case 'spin-wheel':
        spinWheel(() => render());
        break;
      case 'toggle-translation':
        state.showTranslation = !state.showTranslation;
        render();
        break;
      case 'toggle-category-translation':
        state.showCategoryTranslation = !state.showCategoryTranslation;
        render();
        break;
      case 'toggle-instruction-translation':
        state.showInstructionTranslation = !state.showInstructionTranslation;
        render();
        break;
      case 'toggle-solution-translation':
        state.showSolutionTranslation = !state.showSolutionTranslation;
        render();
        break;
      case 'answer-option': {
        const idx = Number(target.getAttribute('data-index'));
        if (!Number.isNaN(idx)) handleAnswerOption(idx);
        break;
      }
      case 'pick-letter': {
        const letter = target.getAttribute('data-letter');
        if (letter) handlePickLetter(letter);
        break;
      }
      case 'next-question':
        handleNextQuestion();
        break;
      case 'toggle-guess-word':
        state.guessWordOpen = !state.guessWordOpen;
        state.guessWordFeedback = null;
        render();
        if (state.guessWordOpen) {
          const input = root.querySelector('input[name="wordGuess"]');
          if (input) input.focus();
        }
        break;
      case 'close-victory-modal':
        state.wordSolvedModalOpen = false;
        render();
        break;
      case 'reveal-secret-word':
        state.finalRevealWord = true;
        render();
        break;
      default:
        break;
    }
  });

  root.addEventListener('submit', (event) => {
    const form = event.target.closest('form[data-action="submit-word-guess"]');
    if (!form) return;
    event.preventDefault();
    const input = form.querySelector('input[name="wordGuess"]');
    if (input) {
      handleGuessWholeWord(input.value);
    }
  });

  root.addEventListener('keydown', (event) => {
    const target = event.target.closest('[data-action="toggle-translation"]');
    if (target && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      const state = getCurrentState();
      state.showTranslation = !state.showTranslation;
      render();
    }
  });

  // Global keyboard shortcuts (disabled when typing in an input)
  window.addEventListener('keydown', (event) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || appState.vocabOpen) return;

    const state = getCurrentState();
    if (state.wordSolvedModalOpen) {
      if (event.key === 'Escape') {
        state.wordSolvedModalOpen = false;
        render();
      }
      return;
    }

    if (event.key === 't' || event.key === 'T') {
      if (state.phase !== 'ROUND_SUMMARY') {
        state.showTranslation = !state.showTranslation;
        render();
      }
      return;
    }

    if (state.phase === 'ANSWER_QUESTION' && !state.wheelSpinning) {
      const idxMap = { '1': 0, '2': 1, '3': 2, '4': 3 };
      if (event.key in idxMap) {
        handleAnswerOption(idxMap[event.key]);
      }
    } else if (state.phase === 'READY_NEXT' && event.key === 'Enter') {
      handleNextQuestion();
    }
  });
}

// --- Boot ---
setupEventListeners();
render();
