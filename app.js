/**
 * 포커스 루틴 — 집중 시간 및 루틴 트래커
 *
 * 핵심 학습 포인트:
 * 1) 외부 서버 없이 localStorage만으로 모든 데이터를 저장/복원합니다.
 * 2) History API(pushState / popstate)로 모바일 뒤로가기 흐름을 제어합니다.
 *    - 홈 외 화면에서 뒤로가기 → 홈으로 이동
 *    - 홈 화면에서 뒤로가기 → 종료 확인 안내
 * 3) SVG 원형 진행률(strokeDashoffset)로 타이머를 시각화합니다.
 */

const STORAGE_KEY = "focus_routine_tracker_v1";
const RING_RADIUS = 102;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const VIEW_TITLES = {
  home: "집중 타이머",
  routines: "오늘의 루틴",
  stats: "주간 통계",
  menu: "메뉴 및 설정",
};

const MODE_LABELS = {
  focus: "집중 시간",
  short: "짧은 휴식",
  long: "긴 휴식",
};

/* ---------- 날짜 유틸 ---------- */
function getTodayKey(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatKoreanDate() {
  return new Date().toLocaleDateString("ko-KR", {
    month: "long",
    day: "numeric",
    weekday: "short",
  });
}

function formatClock(totalSeconds) {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function formatTimeShort(isoString) {
  const d = new Date(isoString);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/* ---------- 기본 상태 & 로컬 저장소 ---------- */
function createDefaultState() {
  return {
    settings: {
      focusMin: 25,
      shortMin: 5,
      longMin: 15,
      soundEnabled: true,
    },
    routines: [
      { id: "r1", title: "물 한 잔 마시기", category: "건강", history: {} },
      { id: "r2", title: "오늘 할 일 3가지 정리", category: "업무", history: {} },
      { id: "r3", title: "집중 공부 1세션 완료", category: "학습", history: {} },
    ],
    sessions: [], // { id, date, time, mode, minutes }
  };
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultState();
    const parsed = JSON.parse(raw);
    return {
      settings: { ...createDefaultState().settings, ...(parsed.settings || {}) },
      routines: Array.isArray(parsed.routines) ? parsed.routines : [],
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
    };
  } catch (err) {
    console.warn("로컬 데이터 로드 실패, 기본값 사용:", err);
    return createDefaultState();
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

/* ---------- 런타임 변수 ---------- */
let state = loadState();
let currentView = "home";
let currentMode = "focus";
let totalSeconds = state.settings.focusMin * 60;
let remainingSeconds = totalSeconds;
let timerId = null;
let isRunning = false;

/* ---------- DOM 참조 ---------- */
const headerTitle = document.getElementById("headerTitle");
const todayDateText = document.getElementById("todayDateText");
const ringProgress = document.getElementById("ringProgress");
const timerLabel = document.getElementById("timerLabel");
const timerDisplay = document.getElementById("timerDisplay");
const timerHint = document.getElementById("timerHint");
const btnToggle = document.getElementById("btnToggle");
const btnReset = document.getElementById("btnReset");
const btnComplete = document.getElementById("btnComplete");

const todaySessionsEl = document.getElementById("todaySessions");
const todayMinutesEl = document.getElementById("todayMinutes");
const todayRoutineRateEl = document.getElementById("todayRoutineRate");
const quickRoutineSubEl = document.getElementById("quickRoutineSub");

const routineForm = document.getElementById("routineForm");
const routineInput = document.getElementById("routineInput");
const routineCategory = document.getElementById("routineCategory");
const routineList = document.getElementById("routineList");
const routineEmpty = document.getElementById("routineEmpty");
const routineProgressText = document.getElementById("routineProgressText");
const routineProgressFill = document.getElementById("routineProgressFill");

const weekTotalMinEl = document.getElementById("weekTotalMin");
const weekTotalSessionsEl = document.getElementById("weekTotalSessions");
const bestStreakEl = document.getElementById("bestStreak");
const weeklyChart = document.getElementById("weeklyChart");
const sessionLogList = document.getElementById("sessionLogList");
const logEmpty = document.getElementById("logEmpty");
const logCountText = document.getElementById("logCountText");

const setFocusMin = document.getElementById("setFocusMin");
const setShortMin = document.getElementById("setShortMin");
const setLongMin = document.getElementById("setLongMin");
const setSound = document.getElementById("setSound");
const btnSaveSettings = document.getElementById("btnSaveSettings");
const btnExport = document.getElementById("btnExport");
const inputImport = document.getElementById("inputImport");
const btnClearAll = document.getElementById("btnClearAll");

const navMenu = document.getElementById("navMenu");
const navHome = document.getElementById("navHome");
const navBack = document.getElementById("navBack");
const exitModal = document.getElementById("exitModal");
const btnExitCancel = document.getElementById("btnExitCancel");
const btnExitConfirm = document.getElementById("btnExitConfirm");
const toastEl = document.getElementById("toast");

let toastTimer = null;
function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add("hidden"), 2200);
}

/* ---------- 간단한 완료 알림음 (외부 파일 불필요) ---------- */
function playChime() {
  if (!state.settings.soundEnabled) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.18);
    gain.gain.setValueAtTime(0.18, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.52);
  } catch (_) {
    // 브라우저 자동재생 정책 등으로 실패해도 조용히 무시
  }
}

/* ---------- 화면 전환 & 뒤로가기 규칙 ---------- */
function switchView(viewName, { pushHistory = true } = {}) {
  if (!VIEW_TITLES[viewName]) return;
  currentView = viewName;

  document.querySelectorAll(".view").forEach((el) => {
    el.classList.toggle("active", el.id === `view-${viewName}`);
  });

  headerTitle.textContent = VIEW_TITLES[viewName];
  navMenu.classList.toggle("active", viewName === "menu");
  navHome.classList.toggle("active", viewName === "home");

  if (viewName === "routines") renderRoutines();
  if (viewName === "stats") renderStats();
  if (viewName === "menu") syncSettingsUI();
  if (viewName === "home") renderHomeSummary();

  if (pushHistory) {
    history.pushState({ view: viewName }, "", `#${viewName}`);
  }
}

function handleBackAction() {
  if (currentView !== "home") {
    switchView("home", { pushHistory: true });
    showToast("홈 화면으로 이동했습니다.");
  } else {
    exitModal.classList.remove("hidden");
  }
}

// 스마트폰 하드웨어/브라우저 뒤로가기 감지
window.addEventListener("popstate", () => {
  if (!exitModal.classList.contains("hidden")) {
    exitModal.classList.add("hidden");
    return;
  }
  if (currentView !== "home") {
    switchView("home", { pushHistory: false });
    history.pushState({ view: "home" }, "", "#home");
  } else {
    exitModal.classList.remove("hidden");
    history.pushState({ view: "home" }, "", "#home");
  }
});

/* ---------- 타이머 로직 ---------- */
function getModeMinutes(mode) {
  if (mode === "short") return state.settings.shortMin;
  if (mode === "long") return state.settings.longMin;
  return state.settings.focusMin;
}

function setMode(mode) {
  stopTimer();
  currentMode = mode;
  totalSeconds = getModeMinutes(mode) * 60;
  remainingSeconds = totalSeconds;

  document.querySelectorAll(".mode-tab").forEach((btn) => {
    const active = btn.dataset.mode === mode;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", String(active));
  });

  const isBreak = mode !== "focus";
  timerLabel.textContent = MODE_LABELS[mode];
  timerLabel.classList.toggle("break-mode", isBreak);
  ringProgress.classList.toggle("break-mode", isBreak);
  timerHint.textContent = isBreak ? "잠시 숨을 고르고 쉬어가세요" : "시작 버튼을 눌러 집중을 시작하세요";
  renderTimer();
}

function renderTimer() {
  timerDisplay.textContent = formatClock(remainingSeconds);
  const progress = totalSeconds > 0 ? (totalSeconds - remainingSeconds) / totalSeconds : 0;
  const offset = RING_CIRCUMFERENCE * (1 - progress);
  ringProgress.style.strokeDashoffset = String(offset);
  btnToggle.textContent = isRunning ? "일시정지" : "시작";
}

function startTimer() {
  if (isRunning) return;
  isRunning = true;
  timerHint.textContent = currentMode === "focus" ? "집중 진행 중..." : "휴식 진행 중...";
  renderTimer();

  timerId = setInterval(() => {
    if (remainingSeconds > 0) {
      remainingSeconds -= 1;
      renderTimer();
    } else {
      completeCurrentSession();
    }
  }, 1000);
}

function stopTimer() {
  isRunning = false;
  if (timerId) {
    clearInterval(timerId);
    timerId = null;
  }
  renderTimer();
}

function resetTimer() {
  stopTimer();
  totalSeconds = getModeMinutes(currentMode) * 60;
  remainingSeconds = totalSeconds;
  timerHint.textContent = "초기화되었습니다.";
  renderTimer();
}

function completeCurrentSession() {
  stopTimer();
  playChime();

  const configuredMin = getModeMinutes(currentMode);
  const elapsedSec = totalSeconds - remainingSeconds;
  // 일찍 '완료' 버튼을 눌렀을 때도 최소 1분 이상으로 기록 (학습/테스트 편의)
  const recordedMin = elapsedSec >= 60 ? Math.round(elapsedSec / 60) : configuredMin;

  state.sessions.unshift({
    id: `s_${Date.now()}`,
    date: getTodayKey(),
    time: new Date().toISOString(),
    mode: currentMode,
    minutes: recordedMin,
  });
  // 최근 300건만 유지하여 저장소 용량 절약
  if (state.sessions.length > 300) state.sessions = state.sessions.slice(0, 300);
  saveState();

  renderHomeSummary();
  showToast(`${MODE_LABELS[currentMode]} ${recordedMin}분 기록 완료!`);

  // 집중이 끝나면 짧은 휴식으로, 휴식이 끝나면 집중으로 자동 전환
  setMode(currentMode === "focus" ? "short" : "focus");
}

/* ---------- 오늘의 요약 ---------- */
function getTodayRoutineStats() {
  const today = getTodayKey();
  const total = state.routines.length;
  const done = state.routines.filter((r) => r.history && r.history[today]).length;
  const rate = total > 0 ? Math.round((done / total) * 100) : 0;
  return { total, done, rate };
}

function renderHomeSummary() {
  const today = getTodayKey();
  const focusToday = state.sessions.filter((s) => s.date === today && s.mode === "focus");
  const totalMin = focusToday.reduce((sum, s) => sum + s.minutes, 0);
  const routineStats = getTodayRoutineStats();

  todaySessionsEl.textContent = `${focusToday.length}회`;
  todayMinutesEl.textContent = `${totalMin}분`;
  todayRoutineRateEl.textContent = `${routineStats.rate}%`;
  quickRoutineSubEl.textContent = `${routineStats.done}/${routineStats.total} 완료 (${routineStats.rate}%)`;
}

/* ---------- 루틴(습관) 관리 ---------- */
function calcStreak(routine) {
  let streak = 0;
  for (let i = 0; i < 365; i += 1) {
    const key = getTodayKey(-i);
    if (routine.history && routine.history[key]) {
      streak += 1;
    } else if (i === 0) {
      // 오늘 아직 안 했어도 어제까지 연속이면 유지해서 보여줌
      continue;
    } else {
      break;
    }
  }
  return streak;
}

function renderRoutines() {
  const today = getTodayKey();
  const { total, done, rate } = getTodayRoutineStats();
  routineProgressText.textContent = `${done} / ${total} (${rate}%)`;
  routineProgressFill.style.width = `${rate}%`;

  routineList.innerHTML = "";
  routineEmpty.classList.toggle("hidden", total > 0);

  state.routines.forEach((routine) => {
    const isDone = Boolean(routine.history && routine.history[today]);
    const streak = calcStreak(routine);

    const li = document.createElement("li");
    li.className = `routine-item${isDone ? " done" : ""}`;

    const checkBtn = document.createElement("button");
    checkBtn.type = "button";
    checkBtn.className = "routine-check";
    checkBtn.setAttribute("aria-label", `${routine.title} 완료 체크`);
    checkBtn.textContent = isDone ? "✓" : "";
    checkBtn.addEventListener("click", () => {
      if (!routine.history) routine.history = {};
      if (routine.history[today]) {
        delete routine.history[today];
      } else {
        routine.history[today] = true;
      }
      saveState();
      renderRoutines();
      renderHomeSummary();
    });

    const body = document.createElement("div");
    body.className = "routine-body";

    const title = document.createElement("p");
    title.className = "routine-title";
    title.textContent = routine.title;

    const meta = document.createElement("div");
    meta.className = "routine-meta";
    const tag = document.createElement("span");
    tag.className = "tag";
    tag.textContent = routine.category;
    const streakSpan = document.createElement("span");
    streakSpan.textContent = streak > 0 ? `연속 ${streak}일` : "오늘 시작해 보세요";
    meta.append(tag, streakSpan);
    body.append(title, meta);

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn-del";
    delBtn.setAttribute("aria-label", `${routine.title} 삭제`);
    delBtn.textContent = "✕";
    delBtn.addEventListener("click", () => {
      state.routines = state.routines.filter((item) => item.id !== routine.id);
      saveState();
      renderRoutines();
      renderHomeSummary();
      showToast("루틴을 삭제했습니다.");
    });

    li.append(checkBtn, body, delBtn);
    routineList.appendChild(li);
  });
}

/* ---------- 주간 통계 ---------- */
function renderStats() {
  const days = [];
  for (let i = 6; i >= 0; i -= 1) {
    const key = getTodayKey(-i);
    const d = new Date();
    d.setDate(d.getDate() - i);
    const dayLabel = d.toLocaleDateString("ko-KR", { weekday: "short" });
    const dayFocus = state.sessions.filter((s) => s.date === key && s.mode === "focus");
    const minutes = dayFocus.reduce((sum, s) => sum + s.minutes, 0);
    days.push({ key, dayLabel, minutes, count: dayFocus.length, isToday: i === 0 });
  }

  const weekMin = days.reduce((sum, d) => sum + d.minutes, 0);
  const weekCount = days.reduce((sum, d) => sum + d.count, 0);
  const bestStreak = state.routines.reduce((max, r) => Math.max(max, calcStreak(r)), 0);

  weekTotalMinEl.textContent = `${weekMin}분`;
  weekTotalSessionsEl.textContent = `${weekCount}회`;
  bestStreakEl.textContent = `${bestStreak}일`;

  const maxMin = Math.max(30, ...days.map((d) => d.minutes));
  weeklyChart.innerHTML = "";
  days.forEach((d) => {
    const col = document.createElement("div");
    col.className = "bar-col";

    const val = document.createElement("span");
    val.className = "bar-value";
    val.textContent = d.minutes > 0 ? `${d.minutes}` : "";

    const track = document.createElement("div");
    track.className = "bar-track";
    const fill = document.createElement("div");
    fill.className = `bar-fill${d.isToday ? " today" : ""}`;
    fill.style.height = `${Math.round((d.minutes / maxMin) * 100)}%`;
    track.appendChild(fill);

    const label = document.createElement("span");
    label.className = "bar-day";
    label.textContent = d.isToday ? "오늘" : d.dayLabel;

    col.append(val, track, label);
    weeklyChart.appendChild(col);
  });

  // 최근 기록 리스트 (최대 15건)
  const recent = state.sessions.slice(0, 15);
  logCountText.textContent = `${state.sessions.length}건`;
  logEmpty.classList.toggle("hidden", recent.length > 0);
  sessionLogList.innerHTML = "";

  recent.forEach((s) => {
    const li = document.createElement("li");
    li.className = "log-item";
    const left = document.createElement("span");
    left.textContent = `${s.date} ${formatTimeShort(s.time)} · ${MODE_LABELS[s.mode] || s.mode}`;
    const right = document.createElement("strong");
    right.textContent = `${s.minutes}분`;
    li.append(left, right);
    sessionLogList.appendChild(li);
  });
}

/* ---------- 설정 & 데이터 백업/복원 ---------- */
function syncSettingsUI() {
  setFocusMin.value = state.settings.focusMin;
  setShortMin.value = state.settings.shortMin;
  setLongMin.value = state.settings.longMin;
  setSound.checked = Boolean(state.settings.soundEnabled);
}

function initEvents() {
  // 모드 탭
  document.querySelectorAll(".mode-tab").forEach((btn) => {
    btn.addEventListener("click", () => setMode(btn.dataset.mode));
  });

  // 타이머 컨트롤
  btnToggle.addEventListener("click", () => (isRunning ? stopTimer() : startTimer()));
  btnReset.addEventListener("click", resetTimer);
  btnComplete.addEventListener("click", completeCurrentSession);

  // 빠른 이동 & 메뉴 내 이동
  document.querySelectorAll("[data-go]").forEach((btn) => {
    btn.addEventListener("click", () => switchView(btn.dataset.go));
  });

  // 하단 고정 바 (메뉴 · 홈 · 뒤로가기)
  navMenu.addEventListener("click", () => switchView("menu"));
  navHome.addEventListener("click", () => switchView("home"));
  navBack.addEventListener("click", handleBackAction);

  // 종료 모달
  btnExitCancel.addEventListener("click", () => exitModal.classList.add("hidden"));
  btnExitConfirm.addEventListener("click", () => {
    exitModal.classList.add("hidden");
    window.close();
    showToast("브라우저 보안상 자동 종료가 제한될 수 있습니다. 탭을 닫아주세요.");
  });

  // 루틴 추가
  routineForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const title = routineInput.value.trim();
    if (!title) return;
    state.routines.push({
      id: `r_${Date.now()}`,
      title,
      category: routineCategory.value,
      history: {},
    });
    routineInput.value = "";
    saveState();
    renderRoutines();
    renderHomeSummary();
    showToast("새 루틴을 추가했습니다.");
  });

  // 설정 저장
  btnSaveSettings.addEventListener("click", () => {
    const f = Math.min(120, Math.max(1, Number(setFocusMin.value) || 25));
    const s = Math.min(30, Math.max(1, Number(setShortMin.value) || 5));
    const l = Math.min(60, Math.max(1, Number(setLongMin.value) || 15));
    state.settings = {
      focusMin: f,
      shortMin: s,
      longMin: l,
      soundEnabled: setSound.checked,
    };
    saveState();
    setMode(currentMode);
    showToast("설정을 저장했습니다.");
  });

  // JSON 백업 다운로드
  btnExport.addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `focus-routine-backup-${getTodayKey()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("백업 파일을 저장했습니다.");
  });

  // JSON 백업 복원
  inputImport.addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const imported = JSON.parse(String(reader.result));
        if (!imported.settings || !Array.isArray(imported.routines)) {
          throw new Error("형식 오류");
        }
        state = imported;
        saveState();
        syncSettingsUI();
        setMode("focus");
        renderHomeSummary();
        showToast("백업 데이터를 복원했습니다.");
      } catch (_) {
        showToast("올바른 JSON 백업 파일이 아닙니다.");
      }
      inputImport.value = "";
    };
    reader.readAsText(file);
  });

  // 전체 초기화
  btnClearAll.addEventListener("click", () => {
    if (!confirm("저장된 모든 타이머 기록과 루틴을 초기화할까요?")) return;
    state = createDefaultState();
    saveState();
    syncSettingsUI();
    setMode("focus");
    renderHomeSummary();
    renderRoutines();
    renderStats();
    showToast("모든 데이터를 초기화했습니다.");
  });
}

/* ---------- 초기화 ---------- */
function init() {
  ringProgress.style.strokeDasharray = `${RING_CIRCUMFERENCE} ${RING_CIRCUMFERENCE}`;
  todayDateText.textContent = formatKoreanDate();

  initEvents();
  syncSettingsUI();
  setMode("focus");
  renderHomeSummary();

  // 초기 히스토리 엔트리 설정 (홈에서 뒤로가기 감지용)
  history.replaceState({ view: "home" }, "", "#home");
  history.pushState({ view: "home" }, "", "#home");

  // 오프라인 설치(PWA)용 서비스 워커 등록
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}

init();
