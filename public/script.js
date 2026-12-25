const STORAGE_KEY = "pitchside_scorecard_v3";
const API_URL = "/api/matches";

let state = loadState();
let historyStack = [];
let autoPoll = true;
let isSpectator = false;

function generateMatchId() {
  return "PS-" + Math.floor(1000 + Math.random() * 9000);
}

function createInnings(battingTeam, bowlingTeam, striker, nonStriker, bowler) {
  return {
    battingTeam,
    bowlingTeam,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    wides: 0,
    noBalls: 0,
    thisOver: [],
    completedOvers: [],
    batters: [
      { name: striker || "Batter 1", runs: 0, balls: 0, fours: 0, sixes: 0, status: "Not Out", dismissal: "" },
      { name: nonStriker || "Batter 2", runs: 0, balls: 0, fours: 0, sixes: 0, status: "Not Out", dismissal: "" }
    ],
    strikerIdx: 0,
    nonStrikerIdx: 1,
    bowlers: [
      { name: bowler || "Bowler 1", balls: 0, runs: 0, wickets: 0 }
    ],
    bowlerIdx: 0
  };
}

function loadState() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

function saveSnapshot() {
  historyStack.push(JSON.stringify(state));
  if (historyStack.length > 50) historyStack.shift();
}

function formatOvers(balls) {
  return `${Math.floor(balls / 6)}.${balls % 6}`;
}

function showOverlay(text, color) {
  const el = document.getElementById("overlay");
  const txt = document.getElementById("overlayText");
  txt.textContent = text;
  txt.style.color = color;
  el.classList.remove("hidden");
  txt.style.animation = "none";
  txt.offsetHeight;
  txt.style.animation = null;
  setTimeout(() => el.classList.add("hidden"), 750);
}

function getCurrentInnings() {
  return state.innings[state.currentInnings];
}

function computePOTM() {
  if (!state || !state.innings.length) return null;
  const scores = new Map();

  const addPoints = (name, team, pts, summary) => {
    const key = `${name} (${team})`;
    const cur = scores.get(key) || { name, team, pts: 0, notes: [] };
    cur.pts += pts;
    cur.notes.push(summary);
    scores.set(key, cur);
  };

  state.innings.forEach((inn) => {
    inn.batters.forEach((b) => {
      const pts = b.runs + b.fours * 1 + b.sixes * 2 + (b.runs >= 30 ? 8 : 0);
      addPoints(b.name, inn.battingTeam, pts, `${b.runs} (${b.balls})`);
    });
    inn.bowlers.forEach((bw) => {
      const econ = bw.balls > 0 ? (bw.runs / bw.balls) * 6 : 0;
      const econBonus = bw.balls >= 6 && econ <= 6 ? 6 : 0;
      const pts = bw.wickets * 18 + econBonus;
      addPoints(bw.name, inn.bowlingTeam, pts, `${bw.wickets}-${bw.runs} (${formatOvers(bw.balls)})`);
    });
  });

  let best = null;
  scores.forEach((val) => {
    if (!best || val.pts > best.pts) best = val;
  });
  return best;
}

async function saveState() {
  if (!state) return;
  if (!state.id) state.id = generateMatchId();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));

  const statusEl = document.getElementById("liveSyncStatus");
  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: state.id,
        teamA: state.teamA || state.innings[0]?.battingTeam,
        teamB: state.teamB || state.innings[0]?.bowlingTeam,
        state
      })
    });
    if (res.ok) {
      const payload = await res.json();
      if (payload.state) {
        state = payload.state;
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      }
      if (statusEl) statusEl.textContent = "DB Synced";
    }
  } catch {
    if (statusEl) statusEl.textContent = "Offline";
  }
}

function addRuns(runs) {
  if (!state || state.finished || isSpectator) return;
  saveSnapshot();

  const inn = getCurrentInnings();
  const batter = inn.batters[inn.strikerIdx];
  const bowler = inn.bowlers[inn.bowlerIdx];

  inn.runs += runs;
  inn.legalBalls += 1;
  batter.runs += runs;
  batter.balls += 1;
  if (runs === 4) { batter.fours += 1; showOverlay("FOUR!", "#38bdf8"); }
  if (runs === 6) { batter.sixes += 1; showOverlay("SIX!", "#a78bfa"); }

  bowler.runs += runs;
  bowler.balls += 1;
  inn.thisOver.push(String(runs));

  if (runs % 2 === 1 && !(state.lastManRule && inn.wickets === 9)) swapStrike();
  checkEndOfOverAndInnings();
  saveState();
  render();
}

function addExtra(type) {
  if (!state || state.finished || isSpectator) return;
  saveSnapshot();

  const inn = getCurrentInnings();
  const bowler = inn.bowlers[inn.bowlerIdx];
  const extraRuns = state.zeroExtraRule ? 0 : 1;

  inn.runs += extraRuns;
  bowler.runs += extraRuns;

  if (type === "Wd") {
    inn.wides += 1;
    inn.thisOver.push("Wd");
  } else {
    inn.noBalls += 1;
    inn.thisOver.push("Nb");
  }

  saveState();
  render();
}

function confirmWicket() {
  if (!state || state.finished || isSpectator) return;
  saveSnapshot();

  const inn = getCurrentInnings();
  const batter = inn.batters[inn.strikerIdx];
  const bowler = inn.bowlers[inn.bowlerIdx];
  const type = document.getElementById("dismissalType").value;
  const fielder = document.getElementById("fielderName").value.trim();

  inn.wickets += 1;
  inn.legalBalls += 1;
  batter.balls += 1;
  batter.status = "Out";
  batter.dismissal = fielder ? `${type} (${fielder}) b ${bowler.name}` : `${type} b ${bowler.name}`;

  if (type !== "Run Out") bowler.wickets += 1;
  bowler.balls += 1;
  inn.thisOver.push("W");

  document.getElementById("wicketPanel").classList.add("hidden");
  document.getElementById("fielderName").value = "";
  showOverlay("WICKET!", "#f43f5e");

  if (inn.wickets < 10) {
    if (state.lastManRule && inn.wickets === 9) {
      const activeIdx = inn.strikerIdx;
      const otherIdx = inn.nonStrikerIdx;
      if (inn.batters[activeIdx].status === "Out") {
        inn.strikerIdx = otherIdx;
      }
    } else {
      const nextName = prompt("Next batter name:", `Batter ${inn.batters.length + 1}`) || `Batter ${inn.batters.length + 1}`;
      inn.batters.push({ name: nextName, runs: 0, balls: 0, fours: 0, sixes: 0, status: "Not Out", dismissal: "" });
      inn.strikerIdx = inn.batters.length - 1;
    }
  }

  checkEndOfOverAndInnings();
  saveState();
  render();
}

function retireHurt() {
  if (!state || state.finished || isSpectator) return;
  saveSnapshot();
  const inn = getCurrentInnings();
  const batter = inn.batters[inn.strikerIdx];
  batter.status = "Retired Hurt";
  batter.dismissal = "Retired Hurt";

  const nextName = prompt("Replacement batter name:", `Batter ${inn.batters.length + 1}`) || `Batter ${inn.batters.length + 1}`;
  inn.batters.push({ name: nextName, runs: 0, balls: 0, fours: 0, sixes: 0, status: "Not Out", dismissal: "" });
  inn.strikerIdx = inn.batters.length - 1;
  saveState();
  render();
}

function swapStrike() {
  const inn = getCurrentInnings();
  const temp = inn.strikerIdx;
  inn.strikerIdx = inn.nonStrikerIdx;
  inn.nonStrikerIdx = temp;
}

function changeBowler() {
  if (!state || state.finished || isSpectator) return;
  const inn = getCurrentInnings();
  const nextBowler = prompt("Enter new bowler name:", `Bowler ${inn.bowlers.length + 1}`);
  if (!nextBowler || !nextBowler.trim()) return;

  saveSnapshot();
  const cleanName = nextBowler.trim();
  const existingIdx = inn.bowlers.findIndex(
    b => b.name.toLowerCase() === cleanName.toLowerCase()
  );

  if (existingIdx === -1) {
    inn.bowlers.push({ name: cleanName, balls: 0, runs: 0, wickets: 0 });
    inn.bowlerIdx = inn.bowlers.length - 1;
  } else {
    inn.bowlerIdx = existingIdx;
  }

  saveState();
  render();
}

function checkEndOfOverAndInnings() {
  const inn = getCurrentInnings();
  const maxBalls = state.overs * 6;
  const maxWickets = 10;

  if (state.currentInnings === 1 && inn.runs > state.innings[0].runs) {
    state.finished = true;
    state.resultText = `${inn.battingTeam} won by ${10 - inn.wickets} wickets!`;
    return;
  }

  if (inn.wickets >= maxWickets || inn.legalBalls >= maxBalls) {
    if (inn.thisOver.length) {
      inn.completedOvers.push({
        overNum: inn.completedOvers.length + 1,
        bowler: inn.bowlers[inn.bowlerIdx].name,
        balls: [...inn.thisOver],
        totalRuns: inn.runs
      });
      inn.thisOver = [];
    }

    if (state.currentInnings === 0) {
      const s1 = prompt(`${inn.bowlingTeam} Striker:`, "Batter 1") || "Batter 1";
      const s2 = prompt(`${inn.bowlingTeam} Non-Striker:`, "Batter 2") || "Batter 2";
      const b1 = prompt(`${inn.battingTeam} Opening Bowler:`, "Bowler 1") || "Bowler 1";
      state.innings.push(createInnings(inn.bowlingTeam, inn.battingTeam, s1, s2, b1));
      state.currentInnings = 1;
    } else {
      state.finished = true;
      const first = state.innings[0].runs;
      const second = inn.runs;
      if (first > second) {
        state.resultText = `${state.innings[0].battingTeam} won by ${first - second} runs!`;
      } else if (second > first) {
        state.resultText = `${inn.battingTeam} won by ${10 - inn.wickets} wickets!`;
      } else {
        state.resultText = "Match Tied!";
      }
    }
    return;
  }

  if (inn.legalBalls > 0 && inn.legalBalls % 6 === 0) {
    inn.completedOvers.push({
      overNum: inn.completedOvers.length + 1,
      bowler: inn.bowlers[inn.bowlerIdx].name,
      balls: [...inn.thisOver],
      totalRuns: inn.runs
    });
    inn.thisOver = [];
    if (!(state.lastManRule && inn.wickets === 9)) swapStrike();

    const nextBowler = prompt("End of over! Next bowler name:", `Bowler ${inn.bowlers.length + 1}`) || `Bowler ${inn.bowlers.length + 1}`;
    const existing = inn.bowlers.findIndex(b => b.name.toLowerCase() === nextBowler.toLowerCase());
    if (existing === -1) {
      inn.bowlers.push({ name: nextBowler, balls: 0, runs: 0, wickets: 0 });
      inn.bowlerIdx = inn.bowlers.length - 1;
    } else {
      inn.bowlerIdx = existing;
    }
  }
}

function updateFormatPreview() {
  const overs = parseInt(document.getElementById("oversInput").value, 10) || 6;
  const zeroExtra = document.getElementById("zeroExtraRule").checked;
  const lastMan = document.getElementById("lastManRule").checked;
  const rules = [];
  if (zeroExtra) rules.push("0-Run Wd/Nb");
  if (lastMan) rules.push("LMS");
  const suffix = rules.length ? rules.join(" • ") : "Standard Rules";
  document.getElementById("formatPreviewBadge").textContent = `${overs} ${overs === 1 ? "Over" : "Overs"} • ${suffix}`;
}

function switchTab(tab) {
  document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.tab === tab);
  });
  ["setupScreen", "liveScreen", "scorecardScreen", "careerScreen", "historyScreen"].forEach(id => {
    document.getElementById(id).classList.toggle("hidden", id !== `${tab}Screen`);
  });

  if (tab === "scorecard") renderScorecard();
  if (tab === "career") loadCareer();
  if (tab === "history") loadHistory();
}

function applyRoleUI() {
  const roleBadge = document.getElementById("roleBadge");
  roleBadge.textContent = isSpectator ? "Spectator" : "Scorer";
  roleBadge.classList.toggle("spectator", isSpectator);

  document.querySelectorAll(".scorer-only").forEach(el => {
    el.classList.toggle("hidden", isSpectator);
  });
  document.getElementById("spectatorNotice").classList.toggle("hidden", !isSpectator);
}

function render() {
  if (!state) return;
  applyRoleUI();

  const inn = getCurrentInnings();
  const striker = inn.batters[inn.strikerIdx] || { name: "Batter", runs: 0, balls: 0 };
  const nonStriker = inn.batters[inn.nonStrikerIdx] || { name: "Batter 2", runs: 0, balls: 0 };
  const bowler = inn.bowlers[inn.bowlerIdx] || { name: "Bowler", wickets: 0, runs: 0, balls: 0 };

  document.getElementById("inningsBadge").textContent = state.currentInnings === 0 ? "1st Innings" : "2nd Innings";
  document.getElementById("matchIdBadge").textContent = state.id || "";
  document.getElementById("battingTeamName").textContent = inn.battingTeam;

  const words = inn.battingTeam.trim().split(/\s+/);
  const crest = words.length > 1
    ? (words[0][0] + words[1][0]).toUpperCase()
    : inn.battingTeam.slice(0, 2).toUpperCase();
  document.getElementById("teamCrest").textContent = crest || "TM";

  document.getElementById("runsWickets").textContent = `${inn.runs}/${inn.wickets}`;
  document.getElementById("oversText").textContent = `(${formatOvers(inn.legalBalls)} / ${state.overs})`;

  const crr = inn.legalBalls > 0 ? ((inn.runs / inn.legalBalls) * 6).toFixed(2) : "0.00";
  document.getElementById("crrValue").textContent = crr;

  const chaseBar = document.getElementById("chaseBar");
  if (state.currentInnings === 1 && !state.finished) {
    const target = state.innings[0].runs + 1;
    const need = Math.max(0, target - inn.runs);
    const remBalls = Math.max(0, state.overs * 6 - inn.legalBalls);
    const rrr = remBalls > 0 ? ((need / remBalls) * 6).toFixed(2) : "0.00";
    chaseBar.textContent = `Target: ${target} • Need ${need} in ${remBalls} balls • RRR: ${rrr}`;
    chaseBar.classList.remove("hidden");
  } else {
    chaseBar.classList.add("hidden");
  }

  const resBanner = document.getElementById("resultBanner");
  if (state.finished) {
    const potm = computePOTM();
    resBanner.textContent = `${state.resultText || "Match Finished"}${potm ? ` • POTM: ${potm.name} (${potm.notes.join(", ")})` : ""}`;
    resBanner.classList.remove("hidden");
  } else {
    resBanner.classList.add("hidden");
  }

  document.getElementById("strikerName").textContent = `${striker.name}*`;
  document.getElementById("strikerStats").textContent = `${striker.runs} (${striker.balls})`;
  document.getElementById("nonStrikerName").textContent = nonStriker.name;
  document.getElementById("nonStrikerStats").textContent = `${nonStriker.runs} (${nonStriker.balls})`;
  document.getElementById("bowlerName").textContent = bowler.name;
  document.getElementById("bowlerStats").textContent = `${bowler.wickets}-${bowler.runs} (${formatOvers(bowler.balls)})`;

  const ballContainer = document.getElementById("thisOverBalls");
  ballContainer.innerHTML = "";
  inn.thisOver.forEach(b => {
    const div = document.createElement("div");
    div.className = "ball";
    if (b === "4") div.classList.add("four");
    else if (b === "6") div.classList.add("six");
    else if (b === "W") div.classList.add("out");
    else if (b === "Wd" || b === "Nb") div.classList.add("extra");
    div.textContent = b;
    ballContainer.appendChild(div);
  });

  const overSummaryEl = document.getElementById("overSummaryList");
  if (!inn.completedOvers.length) {
    overSummaryEl.innerHTML = `<p class="muted">Completed overs will appear here.</p>`;
  } else {
    overSummaryEl.innerHTML = inn.completedOvers.map(o => `
      <div class="over-row">
        <span><strong>Over ${o.overNum}</strong> (${o.bowler}): ${o.balls.join(" ")}</span>
        <span>Score: <strong>${o.totalRuns}</strong></span>
      </div>
    `).join("");
  }
}

function renderScorecard() {
  const container = document.getElementById("scorecardContent");
  if (!state) {
    container.innerHTML = `<div class="card"><p class="muted">No active match.</p></div>`;
    return;
  }

  container.innerHTML = state.innings.map((inn, idx) => {
    const extraRuns = state.zeroExtraRule ? 0 : inn.wides + inn.noBalls;
    const batRows = inn.batters.map(b => `
      <tr>
        <td>
          <div>${b.name} ${b.status === "Not Out" ? "<strong>*</strong>" : ""}</div>
          <div class="history-meta">${b.dismissal || b.status}</div>
        </td>
        <td>${b.runs}</td>
        <td>${b.balls}</td>
        <td>${b.fours}</td>
        <td>${b.sixes}</td>
      </tr>
    `).join("");

    const bowlRows = inn.bowlers.map(bw => `
      <tr>
        <td>${bw.name}</td>
        <td>${formatOvers(bw.balls)}</td>
        <td>${bw.runs}</td>
        <td>${bw.wickets}</td>
      </tr>
    `).join("");

    return `
      <div class="card">
        <div class="row-between">
          <h3>${idx === 0 ? "1st" : "2nd"} Innings — ${inn.battingTeam}</h3>
          <strong>${inn.runs}/${inn.wickets} (${formatOvers(inn.legalBalls)})</strong>
        </div>
        <table>
          <thead><tr><th>Batter</th><th>R</th><th>B</th><th>4s</th><th>6s</th></tr></thead>
          <tbody>${batRows}</tbody>
        </table>
        <p class="muted" style="margin-top:8px;">
          Extras: ${extraRuns} (Wd: ${inn.wides}, Nb: ${inn.noBalls})
        </p>
        <div class="divider"></div>
        <span class="section-label">${inn.bowlingTeam} Bowling</span>
        <table>
          <thead><tr><th>Bowler</th><th>O</th><th>R</th><th>W</th></tr></thead>
          <tbody>${bowlRows}</tbody>
        </table>
      </div>
    `;
  }).join("");
}

async function loadMatchFromDB(matchId, asSpectator = false) {
  const cleanId = matchId.trim().toUpperCase();
  const res = await fetch(`${API_URL}/${cleanId}`);
  if (!res.ok) {
    alert("Match not found!");
    return;
  }
  const data = await res.json();
  state = data.state;
  isSpectator = asSpectator;
  historyStack = [];
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  render();
  switchTab("live");
}

async function loadHistory() {
  const listEl = document.getElementById("historyList");
  listEl.innerHTML = `<p class="muted">Loading...</p>`;
  try {
    const res = await fetch(API_URL);
    const matches = await res.json();
    if (!matches.length) {
      listEl.innerHTML = `<p class="muted">No saved matches yet.</p>`;
      return;
    }
    listEl.innerHTML = matches.map(m => `
      <div class="history-item">
        <div>
          <div class="history-title">${m.team_a} vs ${m.team_b} ${m.finished ? "• Finished" : "• Live"}</div>
          <div class="history-meta">${m.id} • ${new Date(m.updated_at).toLocaleString()}</div>
        </div>
        <div class="history-actions">
          <button class="btn-small" onclick="loadMatchFromDB('${m.id}', false)">Score</button>
          <button class="btn-small" onclick="loadMatchFromDB('${m.id}', true)">Watch</button>
          <button class="btn-danger" onclick="deleteMatch('${m.id}')">Delete</button>
        </div>
      </div>
    `).join("");
  } catch {
    listEl.innerHTML = `<p class="muted">Could not reach server.</p>`;
  }
}

async function deleteMatch(matchId) {
  if (!confirm(`Delete match ${matchId}?`)) return;
  await fetch(`${API_URL}/${matchId}`, { method: "DELETE" });
  if (state && state.id === matchId) {
    state = null;
    localStorage.removeItem(STORAGE_KEY);
  }
  loadHistory();
}

async function loadCareer() {
  const el = document.getElementById("careerContent");
  el.innerHTML = `<p class="muted">Loading career stats...</p>`;
  try {
    const res = await fetch("/api/career");
    const rows = await res.json();
    if (!rows.length) {
      el.innerHTML = `<p class="muted">Complete a match to record career stats.</p>`;
      return;
    }
    el.innerHTML = `
      <table>
        <thead><tr><th>Player</th><th>M</th><th>R</th><th>SR</th><th>W</th></tr></thead>
        <tbody>
          ${rows.map(r => {
            const sr = r.balls > 0 ? ((r.runs / r.balls) * 100).toFixed(1) : "0.0";
            return `<tr><td>${r.name} <span class="muted">(${r.team})</span></td><td>${r.matches}</td><td>${r.runs}</td><td>${sr}</td><td>${r.wickets}</td></tr>`;
          }).join("")}
        </tbody>
      </table>
    `;
  } catch {
    el.innerHTML = `<p class="muted">Could not load career stats.</p>`;
  }
}

function copySummary() {
  if (!state) return;
  const lines = [`PitchSide Scorer (${state.id})`];
  state.innings.forEach((inn, i) => {
    lines.push(`${i === 0 ? "1st" : "2nd"} Inn — ${inn.battingTeam}: ${inn.runs}/${inn.wickets} (${formatOvers(inn.legalBalls)})`);
  });
  if (state.resultText) lines.push(`Result: ${state.resultText}`);
  navigator.clipboard.writeText(lines.join("\n"));
  alert("Match summary copied!");
}

function exportJson() {
  if (!state) return;
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${state.id || "match"}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

setInterval(async () => {
  if (!autoPoll || !state || !state.id || !isSpectator) return;
  const liveVisible = !document.getElementById("liveScreen").classList.contains("hidden");
  if (!liveVisible) return;
  try {
    const res = await fetch(`${API_URL}/${state.id}`);
    if (res.ok) {
      const data = await res.json();
      state = data.state;
      render();
    }
  } catch {}
}, 4000);

document.getElementById("oversInput").addEventListener("input", updateFormatPreview);
document.getElementById("zeroExtraRule").addEventListener("change", updateFormatPreview);
document.getElementById("lastManRule").addEventListener("change", updateFormatPreview);

document.getElementById("startMatchBtn").addEventListener("click", () => {
  const teamA = document.getElementById("teamAInput").value.trim() || "Team A";
  const teamB = document.getElementById("teamBInput").value.trim() || "Team B";
  const overs = parseInt(document.getElementById("oversInput").value, 10) || 6;
  const batFirst = document.getElementById("batFirstSelect").value;
  const zeroExtraRule = document.getElementById("zeroExtraRule").checked;
  const lastManRule = document.getElementById("lastManRule").checked;
  const striker = document.getElementById("strikerInput").value.trim();
  const nonStriker = document.getElementById("nonStrikerInput").value.trim();
  const bowler = document.getElementById("bowlerInput").value.trim();

  isSpectator = false;
  historyStack = [];
  state = {
    id: generateMatchId(),
    teamA,
    teamB,
    overs,
    zeroExtraRule,
    lastManRule,
    currentInnings: 0,
    finished: false,
    careerRecorded: false,
    innings: [createInnings(batFirst === "A" ? teamA : teamB, batFirst === "A" ? teamB : teamA, striker, nonStriker, bowler)]
  };
  saveState();
  render();
  switchTab("live");
});

document.getElementById("joinSpectatorBtn").addEventListener("click", () => {
  const id = document.getElementById("joinMatchIdInput").value;
  if (id) loadMatchFromDB(id, true);
});

document.getElementById("spectatorPollBtn").addEventListener("click", (e) => {
  autoPoll = !autoPoll;
  e.target.textContent = `Auto-Poll: ${autoPoll ? "ON" : "OFF"}`;
});

document.querySelectorAll(".tab-btn").forEach(btn => btn.addEventListener("click", () => switchTab(btn.dataset.tab)));
document.querySelectorAll(".key[data-run]").forEach(btn => btn.addEventListener("click", () => addRuns(parseInt(btn.dataset.run, 10))));
document.getElementById("wideBtn").addEventListener("click", () => addExtra("Wd"));
document.getElementById("noBallBtn").addEventListener("click", () => addExtra("Nb"));
document.getElementById("wicketBtn").addEventListener("click", () => {
  if (!isSpectator) document.getElementById("wicketPanel").classList.remove("hidden");
});
document.getElementById("cancelWicketBtn").addEventListener("click", () => document.getElementById("wicketPanel").classList.add("hidden"));
document.getElementById("confirmWicketBtn").addEventListener("click", confirmWicket);
document.getElementById("retireBtn").addEventListener("click", retireHurt);
document.getElementById("swapBtn").addEventListener("click", () => {
  if (!state || isSpectator) return;
  swapStrike();
  saveState();
  render();
});
document.getElementById("changeBowlerBtn").addEventListener("click", changeBowler);
document.getElementById("undoBtn").addEventListener("click", () => {
  if (!historyStack.length || isSpectator) return;
  state = JSON.parse(historyStack.pop());
  saveState();
  render();
});
document.getElementById("refreshHistoryBtn").addEventListener("click", loadHistory);
document.getElementById("refreshCareerBtn").addEventListener("click", loadCareer);
document.getElementById("copySummaryBtn").addEventListener("click", copySummary);
document.getElementById("downloadJsonBtn").addEventListener("click", exportJson);

updateFormatPreview();

if (state) {
  render();
  switchTab("live");
}