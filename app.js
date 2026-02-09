const mapSvgHost = document.getElementById('mapSvg');
const overlay = document.getElementById('overlay');
const mapFrame = document.querySelector('.map-frame');
const countryName = document.getElementById('countryName');
const capitalName = document.getElementById('capitalName');
const questionIndexEl = document.getElementById('questionIndex');
const questionTotalEl = document.getElementById('questionTotal');
const totalPointsEl = document.getElementById('totalPoints');
const lastPointsEl = document.getElementById('lastPoints');
const timeLeftEl = document.getElementById('timeLeft');
const timerRing = document.getElementById('timerRing');
const timerProgress = document.getElementById('timerProgress');
const scoreListIntro = document.getElementById('scoreListIntro');
const scoreListHud = document.getElementById('scoreListHud');
const feedbackEl = document.getElementById('feedback');
const scoreRibbon = document.getElementById('scoreRibbon');
const ribbonPoints = document.getElementById('ribbonPoints');
const ribbonStreak = document.getElementById('ribbonStreak');
const nameModal = document.getElementById('nameModal');
const nameInput = document.getElementById('nameInput');
const saveNameBtn = document.getElementById('saveNameBtn');
const skipNameBtn = document.getElementById('skipNameBtn');
const rankLine = document.getElementById('rankLine');
const toggleHudBtn = document.getElementById('toggleHudBtn');

const startBtn = document.getElementById('startBtn');
const nextBtn = document.getElementById('nextBtn');
const resetBtn = document.getElementById('resetBtn');

const TOTAL_QUESTIONS = 20;
const MARKER_RADIUS = 6;
const HIT_RADIUS_PX = 18;
const TIME_LIMIT_MS = 20000;
const SCORE_SCALE_KM = 800;
const SCORE_KEY = 'capital-clicker-scores';
const STREAK_THRESHOLD_KM = 200;
const STREAK_BONUS_STEP = 50;
const NEXT_DELAY_MS = 2000;

let capitals = [];
let questions = [];
let current = null;
let currentIndex = -1;
let totalPoints = 0;
let lastPoints = 0;
let hasAnswered = false;
let gameStarted = false;
let debugEnabled = false;
let timerId = null;
let questionStart = 0;
let timeLeftMs = TIME_LIMIT_MS;
let highScores = [];
let pendingScore = null;
let pendingId = null;
let streakCount = 0;
let autoNextId = null;

let mapSvgEl = null;
let mapAspect = 0;
let mapBox = { x: 0, y: 0, w: 0, h: 0, scale: 1, offsetX: 0, offsetY: 0, imageW: 0, imageH: 0 };
let highlightTimer = null;

const DEBUG_CITIES = [
  { name: 'London', lat: 51.5074, lon: -0.1278 },
  { name: 'Cairo', lat: 30.0444, lon: 31.2357 },
  { name: 'Tokyo', lat: 35.6762, lon: 139.6503 },
  { name: 'New York', lat: 40.7128, lon: -74.006 },
  { name: 'Sydney', lat: -33.8688, lon: 151.2093 },
  { name: 'Buenos Aires', lat: -34.6037, lon: -58.3816 },
];

const playLayer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
const debugLayer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
overlay.appendChild(playLayer);
overlay.appendChild(debugLayer);

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function parseCSV(text) {
  const rows = [];
  let currentCell = '';
  let currentRow = [];
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    const next = text[i + 1];

    if (char === '"') {
      if (inQuotes && next === '"') {
        currentCell += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === ',' && !inQuotes) {
      currentRow.push(currentCell);
      currentCell = '';
      continue;
    }

    if ((char === '\n' || char === '\r') && !inQuotes) {
      if (char === '\r' && next === '\n') i += 1;
      currentRow.push(currentCell);
      if (currentRow.length > 1 || currentRow[0] !== '') {
        rows.push(currentRow);
      }
      currentRow = [];
      currentCell = '';
      continue;
    }

    currentCell += char;
  }

  if (currentCell.length || currentRow.length) {
    currentRow.push(currentCell);
    rows.push(currentRow);
  }

  return rows;
}

function updateMapMetrics() {
  const rect = mapFrame.getBoundingClientRect();
  const frameW = rect.width;
  const frameH = rect.height;
  if (!frameW || !frameH || !mapAspect || !mapBox.imageW || !mapBox.imageH) return;

  overlay.setAttribute('viewBox', `0 0 ${frameW} ${frameH}`);

  const scale = Math.max(frameW / mapBox.imageW, frameH / mapBox.imageH);
  const renderW = mapBox.imageW * scale;
  const renderH = mapBox.imageH * scale;
  const offsetX = (frameW - renderW) / 2;
  const offsetY = 0;

  mapBox.w = frameW;
  mapBox.h = frameH;
  mapBox.x = 0;
  mapBox.y = 0;
  mapBox.scale = scale;
  mapBox.offsetX = offsetX;
  mapBox.offsetY = offsetY;

  renderDebug();
}

function latLonToPoint(lat, lon) {
  const xImage = ((lon + 180) / 360) * mapBox.imageW;
  const yImage = ((90 - lat) / 180) * mapBox.imageH;
  const x = mapBox.offsetX + xImage * mapBox.scale;
  const y = mapBox.offsetY + yImage * mapBox.scale;
  return { x, y };
}

function clearOverlay() {
  while (playLayer.firstChild) playLayer.removeChild(playLayer.firstChild);
}

function drawMarker(point, className, showPulse = false) {
  if (className === 'miss' || className === 'correct') {
    const halo = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    halo.setAttribute('class', `marker-halo ${className}`.trim());
    halo.setAttribute('cx', point.x);
    halo.setAttribute('cy', point.y);
    halo.setAttribute('r', 16);
    playLayer.appendChild(halo);
  }

  const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  circle.setAttribute('class', `marker ${className}`.trim());
  circle.setAttribute('cx', point.x);
  circle.setAttribute('cy', point.y);
  circle.setAttribute('r', MARKER_RADIUS);
  playLayer.appendChild(circle);

  if (className === 'correct') {
    const core = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    core.setAttribute('class', 'marker-core');
    core.setAttribute('cx', point.x);
    core.setAttribute('cy', point.y);
    core.setAttribute('r', 2.5);
    playLayer.appendChild(core);
  }

  if (showPulse) {
    const pulse = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    pulse.setAttribute('class', 'pulse');
    pulse.setAttribute('cx', point.x);
    pulse.setAttribute('cy', point.y);
    pulse.setAttribute('r', 4);
    playLayer.appendChild(pulse);
  }
}

function drawDistanceLine(fromPoint, toPoint, distanceKm) {
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
  line.setAttribute('class', 'distance-line');
  line.setAttribute('x1', fromPoint.x);
  line.setAttribute('y1', fromPoint.y);
  line.setAttribute('x2', toPoint.x);
  line.setAttribute('y2', toPoint.y);
  playLayer.appendChild(line);

  const length = line.getTotalLength();
  line.style.strokeDasharray = `${length}`;
  line.style.strokeDashoffset = `${length}`;
  requestAnimationFrame(() => {
    line.style.strokeDashoffset = '0';
  });

  const midX = (fromPoint.x + toPoint.x) / 2;
  const midY = (fromPoint.y + toPoint.y) / 2;
  const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  label.setAttribute('class', 'distance-label');
  label.setAttribute('x', midX + 8);
  label.setAttribute('y', midY - 8);
  label.textContent = `${Math.round(distanceKm)} km`;
  playLayer.appendChild(label);
}

function renderDebug() {
  while (debugLayer.firstChild) debugLayer.removeChild(debugLayer.firstChild);
  if (!debugEnabled || !mapBox.w || !mapBox.h) return;

  DEBUG_CITIES.forEach((city) => {
    const point = latLonToPoint(city.lat, city.lon);
    const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    dot.setAttribute('class', 'marker debug');
    dot.setAttribute('cx', point.x);
    dot.setAttribute('cy', point.y);
    dot.setAttribute('r', 4);
    debugLayer.appendChild(dot);

    const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    label.setAttribute('class', 'debug-label');
    label.setAttribute('x', point.x + 6);
    label.setAttribute('y', point.y - 6);
    label.textContent = city.name;
    debugLayer.appendChild(label);
  });
}

function flashCountry(iso) {
  if (!mapSvgEl || !iso) return;
  mapSvgEl.querySelectorAll('.country.highlight').forEach((el) => el.classList.remove('highlight'));
  const target = mapSvgEl.querySelector(`.country.${iso}`);
  if (!target) return;
  target.classList.remove('highlight');
  // Force reflow to restart animation
  void target.offsetWidth;
  target.classList.add('highlight');
  if (highlightTimer) clearTimeout(highlightTimer);
  highlightTimer = setTimeout(() => {
    target.classList.remove('highlight');
  }, 900);
}

function updateStats() {
  questionIndexEl.textContent = current ? currentIndex + 1 : 0;
  questionTotalEl.textContent = TOTAL_QUESTIONS;
  totalPointsEl.textContent = totalPoints;
  lastPointsEl.textContent = lastPoints;
}

function renderHighScores() {
  const lists = [scoreListIntro, scoreListHud].filter(Boolean);
  const items = highScores.slice(0, 10);
  lists.forEach((list) => {
    while (list.firstChild) list.removeChild(list.firstChild);
    if (!items.length) {
      const li = document.createElement('li');
      li.textContent = 'No scores yet';
      list.appendChild(li);
      return;
    }
    items.forEach((score, index) => {
      const li = document.createElement('li');
      li.textContent = `${index + 1}. ${score.name} — ${score.score}`;
      list.appendChild(li);
    });
  });
}

function loadHighScores() {
  try {
    const raw = localStorage.getItem(SCORE_KEY);
    highScores = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(highScores)) highScores = [];
    highScores = highScores
      .map((item) => {
        if (typeof item === 'number') {
          return { name: 'Player', score: item };
        }
        if (item && typeof item === 'object') {
          return { name: item.name || 'Player', score: Number(item.score) || 0 };
        }
        return null;
      })
      .filter(Boolean);
  } catch {
    highScores = [];
  }
  renderHighScores();
}

function saveHighScores() {
  try {
    localStorage.setItem(SCORE_KEY, JSON.stringify(highScores.slice(0, 10)));
  } catch {
    // ignore storage errors
  }
}

function qualifiesForTop(score) {
  if (!Number.isFinite(score)) return false;
  if (highScores.length < 10) return true;
  const last = highScores[highScores.length - 1]?.score ?? 0;
  return score >= last;
}

function addScore(name, score) {
  highScores.push({ name, score: Math.round(score) });
  highScores.sort((a, b) => b.score - a.score);
  highScores = highScores.slice(0, 10);
  saveHighScores();
  renderHighScores();
}

function openNameModal(score) {
  pendingScore = Math.round(score);
  pendingId = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  nameInput.value = '';
  if (rankLine) {
    const temp = highScores
      .map((item) => ({ ...item, _pending: false }))
      .concat({ name: '', score: pendingScore, _pending: true, _id: pendingId });
    temp.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a._pending && !b._pending) return -1;
      if (!a._pending && b._pending) return 1;
      return 0;
    });
    const rank = temp.findIndex((item) => item._pending) + 1;
    rankLine.textContent = `You placed #${rank}`;
  }
  nameModal.classList.remove('hidden');
  nameInput.focus();
}

function closeNameModal() {
  nameModal.classList.add('hidden');
  pendingScore = null;
  pendingId = null;
}

function finalizePending(name) {
  if (pendingScore === null) return;
  addScore(name, pendingScore);
  closeNameModal();
}

function updateTimerDisplay() {
  timeLeftEl.textContent = (timeLeftMs / 1000).toFixed(1);
  if (timerProgress) {
    const radius = 18;
    const circumference = 2 * Math.PI * radius;
    const ratio = Math.max(0, Math.min(1, timeLeftMs / TIME_LIMIT_MS));
    timerProgress.style.strokeDasharray = `${circumference}`;
    timerProgress.style.strokeDashoffset = `${circumference * (1 - ratio)}`;
  }
  if (timerRing) {
    timerRing.classList.toggle('warn', timeLeftMs <= 5000 && timeLeftMs > 2000);
    timerRing.classList.toggle('danger', timeLeftMs <= 2000);
  }
}

function setFeedback(text, type) {
  feedbackEl.textContent = text;
  feedbackEl.className = `feedback ${type || ''}`.trim();
}

function animateNumber(el, from, to, duration = 600) {
  if (!el) return;
  const start = performance.now();
  const diff = to - from;
  const step = (now) => {
    const t = Math.min(1, (now - start) / duration);
    const value = Math.round(from + diff * (1 - Math.pow(1 - t, 2)));
    el.textContent = value;
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function showRibbon(points, streak, bonus) {
  if (!scoreRibbon || !ribbonPoints || !ribbonStreak) return;
  ribbonPoints.textContent = `+${points}`;
  if (streak > 1 && bonus > 0) {
    ribbonStreak.textContent = `Streak x${streak} (+${bonus})`;
    ribbonStreak.style.display = 'inline';
  } else {
    ribbonStreak.textContent = '';
    ribbonStreak.style.display = 'none';
  }
  scoreRibbon.classList.remove('show');
  // force restart animation
  void scoreRibbon.offsetWidth;
  scoreRibbon.classList.add('show');
}

function distanceKm(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function scoreFromDistanceAndTime(km, timeMs) {
  const base = Math.round(1000 / (1 + km / SCORE_SCALE_KM));
  const timeRatio = Math.max(0, Math.min(1, timeMs / TIME_LIMIT_MS));
  const points = Math.round(base * timeRatio);
  return Math.max(0, points);
}

function stopTimer() {
  if (timerId) {
    clearInterval(timerId);
    timerId = null;
  }
}

function clearAutoNext() {
  if (autoNextId) {
    clearTimeout(autoNextId);
    autoNextId = null;
  }
}

function scheduleNext() {
  clearAutoNext();
  if (!gameStarted) return;
  autoNextId = setTimeout(() => {
    autoNextId = null;
    nextQuestion();
  }, NEXT_DELAY_MS);
}

function startTimer() {
  stopTimer();
  questionStart = performance.now();
  timeLeftMs = TIME_LIMIT_MS;
  updateTimerDisplay();

  timerId = setInterval(() => {
    const elapsed = performance.now() - questionStart;
    timeLeftMs = Math.max(0, TIME_LIMIT_MS - elapsed);
    updateTimerDisplay();

    if (timeLeftMs <= 0) {
      stopTimer();
      handleTimeout();
    }
  }, 50);
}

function nextQuestion() {
  if (!gameStarted) return;
  clearAutoNext();

  if (currentIndex + 1 >= questions.length) {
    stopTimer();
    current = null;
    hasAnswered = false;
    nextBtn.disabled = true;
    capitalName.textContent = 'Game over';
    countryName.textContent = '';
    setFeedback(`Game over! Total: ${totalPoints} points.`, 'good');
    if (qualifiesForTop(totalPoints)) {
      openNameModal(totalPoints);
    }
    updateStats();
    return;
  }

  clearOverlay();
  currentIndex += 1;
  current = questions[currentIndex];
  hasAnswered = false;
  nextBtn.disabled = true;

  capitalName.textContent = current.capital;
  countryName.textContent = current.country;
  setFeedback('Click the map to place your guess.', '');
  startTimer();
  updateStats();
}

function startGame() {
  if (!capitals.length) return;
  gameStarted = true;
  document.body.classList.remove('intro');
  document.body.classList.add('play');
  document.body.classList.remove('hud-expanded');
  clearAutoNext();
  updateMapMetrics();

  questions = shuffle([...capitals]).slice(0, TOTAL_QUESTIONS);
  currentIndex = -1;
  totalPoints = 0;
  lastPoints = 0;
  streakCount = 0;
  hasAnswered = false;
  nextQuestion();
}

function resetGame() {
  clearOverlay();
  stopTimer();
  clearAutoNext();
  gameStarted = false;
  questions = [];
  current = null;
  currentIndex = -1;
  totalPoints = 0;
  lastPoints = 0;
  streakCount = 0;
  timeLeftMs = TIME_LIMIT_MS;
  hasAnswered = false;
  document.body.classList.remove('play');
  document.body.classList.remove('hud-expanded');
  document.body.classList.add('intro');
  capitalName.textContent = 'Ready?';
  countryName.textContent = '';
  setFeedback('');
  updateStats();
  updateTimerDisplay();
  nextBtn.disabled = true;
  renderDebug();
}

function handleTimeout() {
  if (!current || hasAnswered) return;
  hasAnswered = true;
  lastPoints = 0;
  streakCount = 0;
  nextBtn.disabled = false;

  const targetPoint = latLonToPoint(current.lat, current.lon);
  drawMarker(targetPoint, 'target', true);
  flashCountry(current.id);
  setFeedback(`Time's up. +0 points.`, 'bad');
  updateStats();
  scheduleNext();
}

function handleMapClick(event) {
  if (!current || !mapBox.w || !mapBox.h || hasAnswered) return;

  const rect = overlay.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;

  if (x < mapBox.x || x > mapBox.x + mapBox.w || y < mapBox.y || y > mapBox.y + mapBox.h) {
    setFeedback('Click inside the map area.', 'bad');
    return;
  }

  const targetPoint = latLonToPoint(current.lat, current.lon);
  const dx = targetPoint.x - x;
  const dy = targetPoint.y - y;
  const hit = Math.sqrt(dx * dx + dy * dy) <= HIT_RADIUS_PX;

  const xImage = (x - mapBox.offsetX) / mapBox.scale;
  const yImage = (y - mapBox.offsetY) / mapBox.scale;
  const clampedX = Math.max(0, Math.min(mapBox.imageW, xImage));
  const clampedY = Math.max(0, Math.min(mapBox.imageH, yImage));
  const clickLon = (clampedX / mapBox.imageW) * 360 - 180;
  const clickLat = 90 - (clampedY / mapBox.imageH) * 180;
  const dist = distanceKm(clickLat, clickLon, current.lat, current.lon);
  const basePoints = scoreFromDistanceAndTime(dist, timeLeftMs);
  if (dist <= STREAK_THRESHOLD_KM) {
    streakCount += 1;
  } else {
    streakCount = 0;
  }
  const bonus = streakCount > 1 ? (streakCount - 1) * STREAK_BONUS_STEP : 0;
  const points = basePoints + bonus;

  const prevTotal = totalPoints;
  lastPoints = points;
  totalPoints += points;
  hasAnswered = true;
  stopTimer();
  nextBtn.disabled = false;

  drawMarker({ x, y }, hit ? 'correct' : 'miss');
  drawMarker(targetPoint, 'target', true);
  drawDistanceLine({ x, y }, targetPoint, dist);
  flashCountry(current.id);

  const rounded = Math.round(dist);
  const tone = hit || dist < 200 ? 'good' : 'bad';
  setFeedback(`You were ${rounded} km away. +${points} points.`, tone);
  updateStats();
  animateNumber(lastPointsEl, 0, points, 500);
  animateNumber(totalPointsEl, prevTotal, totalPoints, 650);
  showRibbon(points, streakCount, bonus);
  scheduleNext();
}

async function loadCapitals() {
  let text = '';
  if (window.CAPITALS_CSV) {
    text = window.CAPITALS_CSV;
  } else {
    const response = await fetch('data/capitals.csv');
    text = await response.text();
  }
  const rows = parseCSV(text);
  const header = rows.shift();
  const idx = {
    id: header.indexOf('id'),
    country: header.indexOf('country'),
    capital: header.indexOf('capital'),
    lat: header.indexOf('lat'),
    lon: header.indexOf('lon'),
  };

  capitals = rows
    .filter((row) => row.length >= 5)
    .map((row) => ({
      id: row[idx.id],
      country: row[idx.country],
      capital: row[idx.capital],
      lat: Number(row[idx.lat]),
      lon: Number(row[idx.lon]),
    }))
    .filter((item) => Number.isFinite(item.lat) && Number.isFinite(item.lon));

  capitalName.textContent = 'Ready?';
  countryName.textContent = '';
  startBtn.disabled = false;
  updateStats();
}

function ensureMapReady() {
  if (!window.WORLD_SVG || !mapSvgHost) return;
  mapSvgHost.innerHTML = window.WORLD_SVG;
  mapSvgEl = mapSvgHost.querySelector('svg');
  if (!mapSvgEl) return;

  mapSvgEl.setAttribute('preserveAspectRatio', 'xMidYMin slice');
  mapSvgEl.removeAttribute('width');
  mapSvgEl.removeAttribute('height');

  const viewBox = mapSvgEl.getAttribute('viewBox');
  if (viewBox) {
    const parts = viewBox.split(/\\s+/).map(Number);
    if (parts.length === 4) {
      mapBox.imageW = parts[2];
      mapBox.imageH = parts[3];
    }
  }
  if (!mapBox.imageW || !mapBox.imageH) {
    mapBox.imageW = 360;
    mapBox.imageH = 180;
  }
  mapAspect = mapBox.imageW / mapBox.imageH;
  updateMapMetrics();
}

startBtn.addEventListener('click', startGame);
nextBtn.addEventListener('click', nextQuestion);
resetBtn.addEventListener('click', resetGame);
overlay.addEventListener('click', handleMapClick);
document.addEventListener('keydown', (event) => {
  if (event.key === 'd' || event.key === 'D') {
    debugEnabled = !debugEnabled;
    renderDebug();
    setFeedback(`Debug markers ${debugEnabled ? 'on' : 'off'}.`, '');
  }
});
if (toggleHudBtn) {
  toggleHudBtn.addEventListener('click', () => {
    document.body.classList.toggle('hud-expanded');
    toggleHudBtn.textContent = document.body.classList.contains('hud-expanded') ? 'Hide' : 'Details';
  });
}
saveNameBtn.addEventListener('click', () => {
  const name = nameInput.value.trim() || 'Player';
  finalizePending(name);
});
skipNameBtn.addEventListener('click', () => finalizePending('Anonymous'));
nameInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    saveNameBtn.click();
  }
});
nameModal.addEventListener('click', (event) => {
  if (event.target === nameModal) {
    finalizePending('Anonymous');
  }
});
document.addEventListener('keydown', (event) => {
  if (!nameModal.classList.contains('hidden') && event.key === 'Escape') {
    finalizePending('Anonymous');
  }
});

questionTotalEl.textContent = TOTAL_QUESTIONS;
startBtn.disabled = true;
nextBtn.disabled = true;
updateTimerDisplay();
loadHighScores();

ensureMapReady();
if (typeof ResizeObserver !== 'undefined') {
  const ro = new ResizeObserver(() => updateMapMetrics());
  ro.observe(mapFrame);
} else {
  window.addEventListener('resize', updateMapMetrics);
}

loadCapitals().catch(() => {
  capitalName.textContent = 'Failed to load data.';
  countryName.textContent = '';
  setFeedback('Check that data/capitals.js exists or run a local server.', 'bad');
});
