const state = {
    home: null,
    layout: "horizontal",
    settings: null,
    problems: [],
    results: [],
    currentIndex: 0,
    correctCount: 0,
    missedCount: 0,
    streak: 0,
    bestStreak: 0,
    paused: false,
    transitioning: false,
    hadWrongAnswer: false,
    timeWarningShown: false,
    feedbackTimeout: null,
    finishing: false,
    intervalId: null,
    problemStartedAt: null,
    sessionStartedAt: null,
    frozenProblemMs: 0,
    frozenSessionMs: 0,
    completedSessionMs: 0,
    loadingBatch: false,
};

let timeChart = null;
let progressChart = null;

const $ = (id) => document.getElementById(id);

function showScreen(screenId) {
    ["home-screen", "exercise-screen", "stats-screen"].forEach((id) => {
        $(id).classList.toggle("hidden", id !== screenId);
    });
}

function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
}

function mean(values) {
    if (!values.length) {
        return 0;
    }
    return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function formatClock(ms) {
    const totalSeconds = Math.floor(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function formatShortSeconds(seconds) {
    if (seconds == null || Number.isNaN(seconds)) {
        return "--";
    }
    if (seconds < 60) {
        return `${seconds.toFixed(1).replace(/\.0$/, "")}s`;
    }
    const minutes = Math.floor(seconds / 60);
    const remainder = Math.round(seconds % 60);
    return `${minutes}m ${String(remainder).padStart(2, "0")}s`;
}

function currentProblemMs() {
    if (!state.problemStartedAt) {
        return state.frozenProblemMs;
    }
    if (state.paused) {
        return state.frozenProblemMs;
    }
    return state.frozenProblemMs + (performance.now() - state.problemStartedAt);
}

function currentSessionMs() {
    if (!state.sessionStartedAt) {
        return state.frozenSessionMs;
    }
    if (state.paused) {
        return state.frozenSessionMs;
    }
    return state.frozenSessionMs + (performance.now() - state.sessionStartedAt);
}

function stopTicker() {
    if (state.intervalId) {
        clearInterval(state.intervalId);
        state.intervalId = null;
    }
}

function startTicker() {
    stopTicker();
    state.intervalId = setInterval(() => {
        updateExerciseMetrics();
        enforceTimePressure();
    }, 100);
}

function currentProblem() {
    return state.problems[state.currentIndex];
}

function updateExerciseMetrics() {
    const duration = state.settings?.duration_seconds;
    const remaining = duration ? duration * 1000 - currentSessionMs() : 0;
    $("session-timer-label").textContent = duration ? "Time left" : "Session timer";
    $("session-timer").textContent = formatClock(
        duration ? Math.max(0, Math.ceil(remaining / 1000) * 1000) : currentSessionMs()
    );
    const goalText = duration && remaining <= 0 &&
        currentProblem() && !state.finishing && !state.transitioning
        ? "Time’s up. Finish this problem to end the session."
        : "";
    if ($("session-goal-text").textContent !== goalText) $("session-goal-text").textContent = goalText;
    $("problem-timer").textContent = formatClock(currentProblemMs());
    $("progress-counter").textContent = duration
        ? String(state.results.length)
        : `${state.results.length} / ${state.settings?.session_size ?? state.problems.length}`;
    $("streak-counter").textContent = `Streak ${state.streak}`;
    $("task-limit-text").textContent = state.settings?.time_limit
        ? `Target ${state.settings.time_limit}s`
        : "No target";
}

function sessionTimeIsUp() {
    return Boolean(state.settings?.duration_seconds) &&
        currentSessionMs() >= state.settings.duration_seconds * 1000;
}

function updateExerciseView() {
    const problem = currentProblem();
    if (!problem) {
        return;
    }

    const prompt = $("problem-text");
    const vertical = state.layout === "vertical";
    $("problem-inline").hidden = vertical;
    $("problem-stacked").hidden = !vertical;
    $("problem-inline").textContent = problem.label;
    $("problem-top").textContent = problem.a;
    $("problem-bottom").textContent = problem.b;
    $("problem-stacked").setAttribute("aria-label", `${problem.a} minus ${problem.b}`);
    prompt.style.setProperty("--problem-width-font", `${Math.min(12, 102 / problem.label.length)}vw`);
    $("answer-input").value = "";
    $("pause-btn").textContent = state.paused ? "Resume" : "Pause";
    updateExerciseMetrics();

    if (!state.paused) {
        window.setTimeout(() => $("answer-input").focus(), 20);
    }
}

function setPaused(nextPaused) {
    if (state.paused === nextPaused) {
        return;
    }

    if (nextPaused) {
        state.frozenProblemMs = currentProblemMs();
        state.frozenSessionMs = currentSessionMs();
        state.paused = true;
        $("pause-overlay").classList.remove("hidden");
        $("answer-input").disabled = true;
        $("resume-btn").focus();
    } else {
        state.paused = false;
        state.problemStartedAt = performance.now();
        state.sessionStartedAt = performance.now();
        $("pause-overlay").classList.add("hidden");
        $("answer-input").disabled = false;
        window.setTimeout(() => $("answer-input").focus(), 20);
    }

    $("pause-btn").textContent = state.paused ? "Resume" : "Pause";
    updateExerciseMetrics();
}

function clearFeedback() {
    window.clearTimeout(state.feedbackTimeout);
    state.feedbackTimeout = null;
    const banner = $("feedback-banner");
    banner.textContent = "";
    banner.className = "feedback-banner";
    document.querySelector(".exercise-panel").classList.remove("flash-correct", "flash-wrong");
}

function flashFeedback(kind, text) {
    clearFeedback();
    const banner = $("feedback-banner");
    banner.textContent = text;
    banner.classList.add(kind === "ok" ? "ok" : "bad");
    document.querySelector(".exercise-panel").classList.add(
        kind === "ok" ? "flash-correct" : "flash-wrong"
    );
    if (kind === "ok") {
        state.feedbackTimeout = window.setTimeout(clearFeedback, 260);
    }
}

function resetProblemTimer() {
    state.hadWrongAnswer = false;
    state.timeWarningShown = false;
    state.frozenProblemMs = 0;
    state.problemStartedAt = performance.now();
}

function submitAnswer(value) {
    const problem = currentProblem();
    if (!problem || state.paused || state.transitioning || state.finishing || state.loadingBatch) {
        return;
    }

    if (value !== problem.a - problem.b) {
        state.hadWrongAnswer = true;
        state.streak = 0;
        flashFeedback("bad", "Not quite. Try again.");
        $("answer-input").select();
        updateExerciseMetrics();
        return;
    }

    state.transitioning = true;
    const firstTry = !state.hadWrongAnswer;
    state.results.push({
        problem_key: problem.key,
        a: problem.a,
        b: problem.b,
        label: problem.label,
        correct: firstTry,
        skipped: false,
        response_time: Number((currentProblemMs() / 1000).toFixed(3)),
    });

    if (firstTry) {
        state.correctCount += 1;
        state.streak += 1;
        state.bestStreak = Math.max(state.bestStreak, state.streak);
    } else {
        state.missedCount += 1;
    }
    flashFeedback("ok", "Correct");

    window.setTimeout(advanceAfterCorrectAnswer, 280);
}

async function advanceAfterCorrectAnswer() {
    state.currentIndex += 1;
    state.transitioning = false;
    if (sessionTimeIsUp() || (
        !state.settings.duration_seconds && state.currentIndex >= state.problems.length
    )) {
        await finishSession({ endedEarly: false });
        return;
    }

    if (state.currentIndex >= state.problems.length) {
        state.loadingBatch = true;
        $("answer-input").disabled = true;
        try {
            const payload = await fetchJson("/api/session/start", sessionRequest({
                ...state.settings, batch_only: true,
            }));
            if (sessionTimeIsUp()) {
                await finishSession({ endedEarly: false });
                return;
            }
            state.problems = payload.problems;
            state.currentIndex = 0;
        } catch (error) {
            window.alert(`Could not load more exercises: ${error.message}`);
            await finishSession({ endedEarly: true });
            return;
        } finally {
            state.loadingBatch = false;
            $("answer-input").disabled = state.paused;
        }
    }

    resetProblemTimer();
    updateExerciseView();
}

function enforceTimePressure() {
    if (!state.settings?.time_limit || state.paused || state.transitioning ||
        state.finishing || state.timeWarningShown || !currentProblem()) {
        return;
    }
    if ((currentProblemMs() / 1000) >= state.settings.time_limit) {
        state.timeWarningShown = true;
        if (!state.hadWrongAnswer) {
            flashFeedback("bad", "Time target reached. Keep going.");
        }
    }
}

async function fetchJson(url, options = {}) {
    const response = await fetch(url, options);
    const payload = await response.json();
    if (!response.ok) {
        throw new Error(payload.error || "Request failed.");
    }
    return payload;
}

function serverSettingsFromPayload(payload) {
    return {
        mode: payload.mode,
        min_a: payload.min_a,
        max_a: payload.max_a,
        session_size: payload.session_size,
        duration_seconds: payload.duration_seconds,
        time_limit: payload.time_limit,
    };
}

function sessionRequest(settings) {
    return {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
    };
}

async function startSession(settings) {
    try {
        const payload = await fetchJson("/api/session/start", sessionRequest(settings));

        state.settings = serverSettingsFromPayload(payload);
        state.home = payload.home;
        state.problems = payload.problems;
        state.results = [];
        state.currentIndex = 0;
        state.correctCount = 0;
        state.missedCount = 0;
        state.streak = 0;
        state.bestStreak = 0;
        state.paused = false;
        state.transitioning = false;
        state.finishing = false;
        state.loadingBatch = false;
        resetProblemTimer();
        clearFeedback();
        state.frozenSessionMs = 0;
        state.completedSessionMs = 0;
        state.sessionStartedAt = performance.now();

        $("answer-input").disabled = false;
        $("pause-overlay").classList.add("hidden");
        showScreen("exercise-screen");
        updateExerciseView();
        startTicker();
    } catch (error) {
        window.alert(error.message);
    }
}

function gatherSettingsFromForm() {
    const timed = $("goal-select").value === "time";
    return {
        mode: $("mode-select").value,
        min_a: Number($("min-a-input").value),
        max_a: Number($("max-a-input").value),
        session_size: timed ? null : Number($("session-size-input").value),
        duration_seconds: timed ? Number($("duration-input").value) * 60 : null,
        time_limit: $("time-pressure-checkbox").checked ? Number($("time-limit-input").value) : null,
    };
}

function updateModeDependentFields() {
    const timed = $("goal-select").value === "time";
    $("session-size-field").style.display = timed ? "none" : "flex";
    $("session-size-input").disabled = timed;
    $("duration-field").style.display = timed ? "flex" : "none";
    $("duration-input").disabled = !timed;
    const pressure = $("time-pressure-checkbox").checked;
    $("time-limit-field").style.display = pressure ? "flex" : "none";
    $("time-limit-input").disabled = !pressure;
    $("borrowing-rules").classList.toggle("hidden", $("mode-select").value !== "borrowing");
}

function buildSessionPayload(endedEarly) {
    const total = state.results.length;
    const avgTime = mean(state.results.map((result) => result.response_time));
    const accuracy = total ? ((state.correctCount / total) * 100) : 0;

    return {
        ...state.settings,
        session_size: state.settings.session_size ?? total,
        session_duration: Number((state.completedSessionMs / 1000).toFixed(3)),
        results: state.results,
        accuracy: Number(accuracy.toFixed(2)),
        avg_time: Number(avgTime.toFixed(3)),
        best_streak: state.bestStreak,
        ended_early: endedEarly,
    };
}

async function finishSession({ endedEarly }) {
    if (state.finishing) {
        return;
    }

    stopTicker();
    state.finishing = true;
    state.completedSessionMs = currentSessionMs();
    state.frozenSessionMs = state.completedSessionMs;
    state.frozenProblemMs = currentProblemMs();
    state.paused = true;

    if (!state.results.length) {
        state.finishing = false;
        showScreen("home-screen");
        await refreshHome();
        return;
    }

    try {
        const data = await fetchJson("/api/session/complete", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(buildSessionPayload(endedEarly)),
        });

        state.home = data.home;
        renderStats(data);
        showScreen("stats-screen");
    } catch (error) {
        window.alert(error.message);
        showScreen("home-screen");
        await refreshHome();
    } finally {
        state.finishing = false;
    }
}

function renderHome(data) {
    state.home = data;
    $("home-best-time").textContent = data.personal_best_avg_time == null
        ? "--"
        : `${Number(data.personal_best_avg_time).toFixed(2)}s`;
    $("home-total-sessions").textContent = data.total_sessions;
    $("home-focus-text").textContent = data.historical_focus_text;
}

function destroyCharts() {
    if (timeChart) {
        timeChart.destroy();
        timeChart = null;
    }
    if (progressChart) {
        progressChart.destroy();
        progressChart = null;
    }
}

function baseChartOptions() {
    return {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
            legend: { display: false },
        },
        scales: {
            x: {
                ticks: { color: "#91a4bc", maxRotation: 0, autoSkip: true },
                grid: { color: "rgba(255, 255, 255, 0.05)" },
            },
            y: {
                ticks: { color: "#91a4bc" },
                grid: { color: "rgba(255, 255, 255, 0.05)" },
            },
        },
    };
}

function renderTimeChart() {
    const context = $("time-chart").getContext("2d");
    timeChart = new Chart(context, {
        type: "line",
        data: {
            labels: state.results.map((result) => result.label),
            datasets: [{
                data: state.results.map((result) => result.response_time),
                borderColor: "#efc96f",
                backgroundColor: "rgba(239, 201, 111, 0.14)",
                borderWidth: 3,
                pointRadius: 3,
                tension: 0.28,
                fill: true,
            }],
        },
        options: {
            ...baseChartOptions(),
            plugins: {
                legend: { display: false },
                tooltip: {
                    callbacks: {
                        label: (context) => `${context.parsed.y.toFixed(2)}s`,
                    },
                },
            },
        },
    });
}

function renderProgressChart(history) {
    const context = $("progress-chart").getContext("2d");
    progressChart = new Chart(context, {
        type: "line",
        data: {
            labels: history.map((item, index) => item.label || `S${index + 1}`),
            datasets: [{
                data: history.map((item) => item.avg_time),
                borderColor: "#7bc1ff",
                backgroundColor: "rgba(123, 193, 255, 0.12)",
                borderWidth: 3,
                pointRadius: 3,
                tension: 0.28,
                fill: true,
            }],
        },
        options: {
            ...baseChartOptions(),
            plugins: {
                legend: { display: false },
                tooltip: {
                    callbacks: {
                        label: (context) => `${context.parsed.y.toFixed(2)}s avg`,
                    },
                },
            },
        },
    });
}

function heatColor(cell) {
    if (!cell || !cell.attempts) {
        return "rgba(255, 255, 255, 0.05)";
    }

    const accuracyPenalty = 1 - ((cell.accuracy || 0) / 100);
    const timePenalty = clamp((cell.avg_time || 0) / 10, 0, 1);
    const difficultyPenalty = clamp(((cell.difficulty || 1) - 0.2) / 4.5, 0, 1);
    const score = clamp(
        (accuracyPenalty * 0.55) + (timePenalty * 0.25) + (difficultyPenalty * 0.20),
        0,
        1
    );
    const hue = 120 - (120 * score);
    return `hsl(${hue}, 70%, 36%)`;
}

function renderHeatmap(heatmap) {
    const container = $("heatmap-grid");
    container.innerHTML = "";

    for (let a = 2; a <= 20; a += 1) {
        const row = document.createElement("div");
        row.className = "heatmap-row";

        const label = document.createElement("div");
        label.className = "heatmap-row-label";
        label.textContent = a;
        row.appendChild(label);

        const cells = heatmap
            .filter((cell) => cell.a === a)
            .sort((left, right) => left.b - right.b);

        cells.forEach((cell) => {
            const square = document.createElement("div");
            square.className = "heatmap-cell";
            square.style.background = heatColor(cell);
            square.textContent = cell.b;

            const accuracyText = cell.accuracy == null ? "--" : `${cell.accuracy.toFixed(1)}%`;
            const avgText = cell.avg_time == null ? "--" : `${cell.avg_time.toFixed(2)}s`;
            square.title = `${cell.label}\nAttempts: ${cell.attempts}\nAccuracy: ${accuracyText}\nAvg: ${avgText}`;
            row.appendChild(square);
        });

        container.appendChild(row);
    }
}

function renderStats(serverData) {
    destroyCharts();

    const total = state.results.length;
    const avgTime = mean(state.results.map((result) => result.response_time));
    const accuracy = total ? ((state.correctCount / total) * 100) : 0;

    $("correct-count").textContent = String(state.correctCount);
    $("missed-count").textContent = String(state.missedCount);
    $("avg-time").textContent = formatShortSeconds(avgTime);
    $("task-time").textContent = state.settings.time_limit ? `${state.settings.time_limit}s` : "--";
    $("accuracy-value").textContent = `${accuracy.toFixed(1)}%`;
    $("session-duration").textContent = formatShortSeconds(state.completedSessionMs / 1000);
    $("best-streak").textContent = String(state.bestStreak);
    $("personal-best-value").textContent = serverData.personal_best_avg_time == null
        ? "--"
        : `${Number(serverData.personal_best_avg_time).toFixed(2)}s`;
    $("summary-sentence").textContent = serverData.summary;
    $("best-badge").classList.toggle("hidden", !serverData.is_new_best);

    renderTimeChart();
    renderProgressChart(serverData.home.recent_sessions || []);
    renderHeatmap(serverData.home.heatmap || []);
}

async function refreshHome() {
    try {
        const data = await fetchJson("/api/home");
        renderHome(data);
    } catch (error) {
        window.alert(error.message);
    }
}

function parseAnswer(rawValue) {
    const trimmed = rawValue.trim();
    if (trimmed === "") {
        return null;
    }
    const numeric = Number(trimmed);
    if (!Number.isFinite(numeric)) {
        return null;
    }
    return numeric;
}

async function handleEarlyFinish() {
    const confirmed = window.confirm("End the session now and score only the completed problems?");
    if (!confirmed) {
        return;
    }
    await finishSession({ endedEarly: true });
}

function bindEvents() {
    $("start-form").addEventListener("submit", async (event) => {
        event.preventDefault();
        updateModeDependentFields();
        state.layout = $("layout-select").value;
        await startSession(gatherSettingsFromForm());
    });

    $("layout-select").addEventListener("change", () => {
        try {
            localStorage.setItem("subtraction-hud-layout", $("layout-select").value);
        } catch {
            // The layout still works when browser storage is unavailable.
        }
    });
    $("mode-select").addEventListener("change", updateModeDependentFields);
    $("goal-select").addEventListener("change", updateModeDependentFields);
    $("time-pressure-checkbox").addEventListener("change", updateModeDependentFields);

    $("answer-form").addEventListener("submit", (event) => {
        event.preventDefault();
        if (state.paused || state.transitioning || state.finishing || state.loadingBatch) {
            return;
        }

        const value = parseAnswer($("answer-input").value);
        if (value == null) {
            flashFeedback("bad", "Enter a number");
            return;
        }

        submitAnswer(value);
    });

    $("pause-btn").addEventListener("click", () => {
        if (state.transitioning || state.finishing || state.loadingBatch) return;
        setPaused(!state.paused);
    });

    $("resume-btn").addEventListener("click", () => setPaused(false));

    $("restart-btn").addEventListener("click", async () => {
        if (!state.settings || state.transitioning || state.finishing || state.loadingBatch) {
            return;
        }
        const confirmed = window.confirm("Restart this session from the beginning?");
        if (!confirmed) {
            return;
        }
        stopTicker();
        await startSession({ ...state.settings });
    });

    $("play-again-btn").addEventListener("click", async () => {
        if (!state.settings) {
            return;
        }
        await startSession({ ...state.settings });
    });

    $("home-btn").addEventListener("click", async () => {
        stopTicker();
        showScreen("home-screen");
        await refreshHome();
    });

    document.addEventListener("keydown", async (event) => {
        if ($("exercise-screen").classList.contains("hidden")) {
            return;
        }
        if (event.altKey || event.ctrlKey || event.metaKey) {
            return;
        }
        if (state.transitioning || state.finishing || state.loadingBatch) {
            return;
        }

        if (event.key === "Escape") {
            event.preventDefault();
            await handleEarlyFinish();
            return;
        }

        if (event.key.toLowerCase() === "p" && !event.repeat) {
            event.preventDefault();
            setPaused(!state.paused);
            return;
        }

    });
}

window.addEventListener("load", async () => {
    try {
        if (localStorage.getItem("subtraction-hud-layout") === "vertical") {
            $("layout-select").value = "vertical";
        }
    } catch {
        // Keep the default layout when browser storage is unavailable.
    }
    bindEvents();
    updateModeDependentFields();
    await refreshHome();
});
