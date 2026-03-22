/* =============================================
   FT Wordle — Frontend (API Client)
   All game logic runs on the Python backend.
   ============================================= */

const API = "";          // Same origin — Flask serves this file
const MAX_ROWS = 6;
const WORD_LENGTH = 5;

const KEYBOARD_ROWS = [
  ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
  ["A", "S", "D", "F", "G", "H", "J", "K", "L"],
  ["ENTER", "Z", "X", "C", "V", "B", "N", "M", "⌫"]
];

// ─────────────────────────────────────────
//  State
// ─────────────────────────────────────────
let sessionId = null;
let currentRow = 0;
let currentCol = 0;
let currentGuess = [];
let gameOver = false;
let revealInProgress = false;
const keyStates = {};   // letter → 'correct' | 'present' | 'absent'

// Solver state (maintained on client, verified by backend)
let solverPossible = null;   // null = not started yet

// ─────────────────────────────────────────
//  Boot
// ─────────────────────────────────────────
window.addEventListener("DOMContentLoaded", () => {
  buildKeyboard();
  startGame();
});

// ─────────────────────────────────────────
//  Game Init
// ─────────────────────────────────────────
async function startGame() {
  gameOver = false;
  revealInProgress = false;
  currentRow = 0;
  currentCol = 0;
  currentGuess = [];
  solverPossible = null;
  Object.keys(keyStates).forEach(k => delete keyStates[k]);

  buildBoard();
  buildKeyboard();
  document.getElementById("result-overlay").classList.remove("active");
  document.getElementById("modal-solver").classList.remove("active");

  try {
    const res = await fetch(`${API}/api/new-game`, { method: "POST" });
    const data = await res.json();
    sessionId = data.session_id;
  } catch (e) {
    showNotification("Cannot connect to Python server!", 4000);
  }
}

// ─────────────────────────────────────────
//  Board & Keyboard DOM
// ─────────────────────────────────────────
function buildBoard() {
  const board = document.getElementById("board");
  board.innerHTML = "";
  for (let r = 0; r < MAX_ROWS; r++) {
    const row = document.createElement("div");
    row.className = "row";
    row.id = `row-${r}`;
    for (let c = 0; c < WORD_LENGTH; c++) {
      const tile = document.createElement("div");
      tile.className = "tile";
      tile.id = `tile-${r}-${c}`;
      row.appendChild(tile);
    }
    board.appendChild(row);
  }
}

function buildKeyboard() {
  const kb = document.getElementById("keyboard");
  kb.innerHTML = "";
  KEYBOARD_ROWS.forEach(rowKeys => {
    const row = document.createElement("div");
    row.className = "keyboard-row";
    rowKeys.forEach(key => {
      const btn = document.createElement("button");
      btn.className = "key" + (key === "ENTER" || key === "⌫" ? " wide" : "");
      btn.textContent = key;
      btn.id = `key-${key}`;
      btn.addEventListener("click", () => handleKey(key));
      row.appendChild(btn);
    });
    kb.appendChild(row);
  });
}

// ─────────────────────────────────────────
//  Keyboard Input
// ─────────────────────────────────────────
document.addEventListener("keydown", e => {
  if (gameOver || revealInProgress) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;

  const active = document.activeElement;
  if (active && (active.id === "solver-guess-input" || active.id === "solver-pattern-input")) return;

  if (e.key === "Enter") handleKey("ENTER");
  else if (e.key === "Backspace") handleKey("⌫");
  else if (/^[a-zA-Z]$/.test(e.key)) handleKey(e.key.toUpperCase());
});

function handleKey(key) {
  if (gameOver || revealInProgress) return;
  if (key === "⌫") deleteLetter();
  else if (key === "ENTER") submitGuess();
  else if (/^[A-Z]$/.test(key)) addLetter(key);
}

function addLetter(letter) {
  if (currentCol >= WORD_LENGTH) return;
  currentGuess.push(letter.toLowerCase());
  const tile = document.getElementById(`tile-${currentRow}-${currentCol}`);
  tile.textContent = letter;
  tile.classList.add("has-letter");
  currentCol++;
}

function deleteLetter() {
  if (currentCol <= 0) return;
  currentCol--;
  currentGuess.pop();
  const tile = document.getElementById(`tile-${currentRow}-${currentCol}`);
  tile.textContent = "";
  tile.classList.remove("has-letter");
}

// ─────────────────────────────────────────
//  Submit Guess → Python API
// ─────────────────────────────────────────
async function submitGuess() {
  if (currentCol < WORD_LENGTH) {
    showNotification("Not enough letters");
    shakeRow(currentRow);
    return;
  }
  if (!sessionId) {
    showNotification("Still connecting to server...");
    return;
  }

  const guessWord = currentGuess.join("");

  let data;
  try {
    const res = await fetch(`${API}/api/guess`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session_id: sessionId, guess: guessWord }),
    });
    data = await res.json();
  } catch (e) {
    showNotification("Server error, try again");
    return;
  }

  if (data.error) {
    showNotification(data.error === "Not in word list" ? "Not in word list" : data.error);
    shakeRow(currentRow);
    return;
  }

  revealInProgress = true;
  await revealRow(currentRow, guessWord, data.pattern);
  revealInProgress = false;

  updateKeyboard(guessWord, data.pattern);
  currentRow++;
  currentGuess = [];
  currentCol = 0;

  if (data.game_over) {
    gameOver = true;
    setTimeout(() => showResult(data.won, data.guess_count, data.target), 400);
  }
}

// ─────────────────────────────────────────
//  Tile Animations
// ─────────────────────────────────────────
function revealRow(rowIndex, guess, pattern) {
  return new Promise(resolve => {
    const stateMap = ["absent", "present", "correct"];
    const delay = 350;

    for (let c = 0; c < WORD_LENGTH; c++) {
      const tile = document.getElementById(`tile-${rowIndex}-${c}`);
      const state = stateMap[pattern[c]];

      setTimeout(() => {
        tile.classList.add("flip-reveal");
        setTimeout(() => {
          tile.classList.add(state);
          tile.classList.remove("flip-reveal");
          if (pattern[c] === 2) setTimeout(() => tile.classList.add("correct-bounce"), 50);
        }, 250);
        if (c === WORD_LENGTH - 1) setTimeout(resolve, delay * (WORD_LENGTH - 1) + 600);
      }, c * delay);
    }
  });
}

function shakeRow(rowIndex) {
  const row = document.getElementById(`row-${rowIndex}`);
  row.querySelectorAll(".tile").forEach(tile => {
    tile.classList.remove("shake");
    void tile.offsetWidth;
    tile.classList.add("shake");
    tile.addEventListener("animationend", () => tile.classList.remove("shake"), { once: true });
  });
}

// ─────────────────────────────────────────
//  Keyboard Color Tracking
// ─────────────────────────────────────────
const STATE_PRIORITY = { correct: 3, present: 2, absent: 1 };

function updateKeyboard(guess, pattern) {
  const stateMap = ["absent", "present", "correct"];
  for (let i = 0; i < WORD_LENGTH; i++) {
    const letter = guess[i].toUpperCase();
    const newState = stateMap[pattern[i]];
    const current = keyStates[letter];
    if (!current || STATE_PRIORITY[newState] > STATE_PRIORITY[current]) {
      keyStates[letter] = newState;
      const btn = document.getElementById(`key-${letter}`);
      if (btn) btn.className = `key ${newState}`;
    }
  }
}

// ─────────────────────────────────────────
//  Notifications
// ─────────────────────────────────────────
function showNotification(msg, duration = 2000) {
  const container = document.getElementById("notifications");
  const notif = document.createElement("div");
  notif.className = "notification";
  notif.textContent = msg;
  container.appendChild(notif);
  setTimeout(() => notif.remove(), duration);
}

// ─────────────────────────────────────────
//  Result Screen
// ─────────────────────────────────────────
const winMessages = { 1: "Genius! 🔥", 2: "Magnificent!", 3: "Impressive!", 4: "Splendid!", 5: "Great!", 6: "Phew!" };

function showResult(won, guessCount, target) {
  const overlay = document.getElementById("result-overlay");
  const icon = document.getElementById("result-icon");
  const title = document.getElementById("result-title");
  const wordDisplay = document.getElementById("result-word-display");
  const detail = document.getElementById("result-detail");

  wordDisplay.textContent = (target || "?????").toUpperCase();

  if (won) {
    icon.textContent = "◆";
    icon.className = "result-icon win";
    title.textContent = winMessages[guessCount] || "Brilliant!";
    detail.textContent = `Solved in ${guessCount} guess${guessCount === 1 ? "" : "es"}`;
  } else {
    icon.textContent = "✕";
    icon.className = "result-icon lose";
    title.textContent = "Game Over";
    detail.textContent = "Better luck next time!";
  }
  overlay.classList.add("active");
}

// ─────────────────────────────────────────
//  Modals
// ─────────────────────────────────────────
function openModal(id) { document.getElementById(id).classList.add("active"); }
function closeModal(id) { document.getElementById(id).classList.remove("active"); }

document.getElementById("btn-how-to-play").addEventListener("click", () => openModal("modal-how-to-play"));
document.getElementById("close-how-to-play").addEventListener("click", () => closeModal("modal-how-to-play"));
document.getElementById("modal-how-to-play").addEventListener("click", e => {
  if (e.target === e.currentTarget) closeModal("modal-how-to-play");
});

document.getElementById("btn-solver").addEventListener("click", () => {
  openModal("modal-solver");
  initSolverIfNeeded().then(() => updateSolverUI());
});
document.getElementById("close-solver").addEventListener("click", () => closeModal("modal-solver"));
document.getElementById("modal-solver").addEventListener("click", e => {
  if (e.target === e.currentTarget) closeModal("modal-solver");
});

document.getElementById("btn-new-game").addEventListener("click", () => {
  startGame();
  showNotification("New game started!", 1500);
});

document.getElementById("result-new-game").addEventListener("click", () => {
  document.getElementById("result-overlay").classList.remove("active");
  startGame();
});

document.getElementById("result-solver-btn").addEventListener("click", () => {
  document.getElementById("result-overlay").classList.remove("active");
  openModal("modal-solver");
  initSolverIfNeeded().then(() => updateSolverUI());
});

// ─────────────────────────────────────────
//  AI Solver — calls Python API
// ─────────────────────────────────────────
async function initSolverIfNeeded() {
  if (solverPossible !== null) return;
  // Get the initial top 5 from the server (uses full target list)
  try {
    const res = await fetch(`${API}/api/solver/top5`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),    // empty → server uses full target list
    });
    const data = await res.json();
    // Keep track of possible words on the client side for filtering
    // We re-request suggestions from server as we filter
    document.getElementById("solver-remaining").textContent = data.remaining;
    document.getElementById("solver-entropy").textContent = `${data.total_entropy} bits`;
    renderSuggestions(data.suggestions);
    // We'll locally track the possible list as an empty placeholder
    // and let the server's filter endpoint do the work
    solverPossible = [];  // flag: initialised
  } catch (e) {
    document.getElementById("solver-suggestions").innerHTML =
      '<div class="solver-suggestion-placeholder">Server not reachable</div>';
  }
}

async function updateSolverUI() {
  // Called after each filter step — ask server for updated top 5
  if (!solverCandidates || solverCandidates.length === 0) {
    document.getElementById("solver-remaining").textContent = "—";
    document.getElementById("solver-entropy").textContent = "— bits";
    document.getElementById("solver-suggestions").innerHTML =
      '<div class="solver-suggestion-placeholder">Start game to see suggestions</div>';
    return;
  }

  try {
    const res = await fetch(`${API}/api/solver/top5`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ possible: solverCandidates }),
    });
    const data = await res.json();
    document.getElementById("solver-remaining").textContent = data.remaining;
    document.getElementById("solver-entropy").textContent = `${data.total_entropy} bits`;
    renderSuggestions(data.suggestions);
  } catch (e) {
    document.getElementById("solver-suggestions").innerHTML =
      '<div class="solver-suggestion-placeholder">Server error</div>';
  }
}

// Track possible words list for the solver
let solverCandidates = null;  // null = not started, array = active solver session

async function openSolverPanel() {
  openModal("modal-solver");
  if (solverCandidates === null) await resetSolverCandidates();
  else await updateSolverUI();
}

async function resetSolverCandidates() {
  // Ask server for initial top 5 from the full word list
  try {
    const res = await fetch(`${API}/api/solver/top5`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const data = await res.json();
    solverCandidates = null;   // We don't download all words — server holds the truth
    document.getElementById("solver-remaining").textContent = data.remaining;
    document.getElementById("solver-entropy").textContent = `${data.total_entropy} bits`;
    renderSuggestions(data.suggestions);
    // For the filter workflow, we need the actual word list locally
    // so let's fetch & cache the target word list once
    if (!window._cachedTargets) {
      const tres = await fetch(`${API}/targets_5_letter.json`);
      window._cachedTargets = await tres.json();
    }
    solverCandidates = window._cachedTargets.map(w => w.toLowerCase());
  } catch (e) {
    document.getElementById("solver-suggestions").innerHTML =
      '<div class="solver-suggestion-placeholder">Server not reachable</div>';
  }
}

function renderSuggestions(suggestions) {
  const el = document.getElementById("solver-suggestions");
  el.innerHTML = "";
  if (!suggestions || suggestions.length === 0) {
    el.innerHTML = '<div class="solver-suggestion-placeholder">No suggestions available</div>';
    return;
  }
  const maxE = suggestions[0].entropy || 1;
  suggestions.forEach((item, idx) => {
    const div = document.createElement("div");
    div.className = `solver-suggestion${idx === 0 ? " top-pick" : ""}`;
    const pct = maxE > 0 ? (item.entropy / maxE) * 100 : 100;
    div.innerHTML = `
      <span class="suggestion-word${idx === 0 ? " top" : ""}">${item.word.toUpperCase()}</span>
      <div class="suggestion-entropy">
        <div class="suggestion-bar"><div class="suggestion-bar-fill" style="width:${pct.toFixed(1)}%"></div></div>
        <span>${item.entropy.toFixed(2)} bits</span>
      </div>`;
    div.addEventListener("click", () => {
      document.getElementById("solver-guess-input").value = item.word.toUpperCase();
    });
    el.appendChild(div);
  });
}

// Submit guess+pattern → filter via Python API
document.getElementById("solver-submit").addEventListener("click", async () => {
  const guessInput = document.getElementById("solver-guess-input");
  const patternInput = document.getElementById("solver-pattern-input");
  const messageEl = document.getElementById("solver-message");
  const guess = guessInput.value.trim().toLowerCase();
  const patStr = patternInput.value.trim().toLowerCase();

  messageEl.className = "solver-message";
  messageEl.textContent = "";

  if (guess.length !== 5) {
    messageEl.className = "solver-message error";
    messageEl.textContent = "Guess must be exactly 5 letters.";
    return;
  }
  if (!/^[gyb]{5}$/.test(patStr)) {
    messageEl.className = "solver-message error";
    messageEl.textContent = "Pattern must be 5 chars using g, y, b.";
    return;
  }
  if (patStr === "ggggg") {
    messageEl.className = "solver-message success";
    messageEl.textContent = "🎉 Word found! Reset to start over.";
    solverCandidates = [];
    document.getElementById("solver-remaining").textContent = "0";
    document.getElementById("solver-entropy").textContent = "0.00 bits";
    document.getElementById("solver-suggestions").innerHTML =
      '<div class="solver-suggestion-placeholder">Word found! reset to play again.</div>';
    return;
  }

  const pattern = patStr.split("").map(c => c === "g" ? 2 : c === "y" ? 1 : 0);

  // Make sure candidates are loaded
  if (solverCandidates === null) await resetSolverCandidates();

  try {
    const res = await fetch(`${API}/api/solver/filter`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ possible: solverCandidates, guess, pattern }),
    });
    const data = await res.json();

    if (data.possible.length === 0) {
      messageEl.className = "solver-message error";
      messageEl.textContent = "No words match that pattern. Check your input.";
      return;
    }

    solverCandidates = data.possible;
    guessInput.value = "";
    patternInput.value = "";
    messageEl.className = "solver-message success";
    messageEl.textContent = `✓ Applied. ${data.possible.length} word${data.possible.length === 1 ? "" : "s"} remaining.`;
    await updateSolverUI();
  } catch (e) {
    messageEl.className = "solver-message error";
    messageEl.textContent = "Server error. Is the Python server running?";
  }
});

document.getElementById("solver-pattern-input").addEventListener("keydown", e => {
  if (e.key === "Enter") document.getElementById("solver-submit").click();
});

document.getElementById("solver-reset").addEventListener("click", async () => {
  solverCandidates = null;
  document.getElementById("solver-guess-input").value = "";
  document.getElementById("solver-pattern-input").value = "";
  document.getElementById("solver-message").textContent = "";
  document.getElementById("solver-message").className = "solver-message";
  await resetSolverCandidates();
});

// Override the btn-solver click to use our proper init
document.getElementById("btn-solver").removeEventListener("click", null);
document.getElementById("btn-solver").addEventListener("click", openSolverPanel);
document.getElementById("result-solver-btn").addEventListener("click", () => {
  document.getElementById("result-overlay").classList.remove("active");
  openSolverPanel();
});
