const express = require("express");
const sqlite3 = require("sqlite3").verbose();
const cors = require("cors");
const path = require("path");
const PORT = process.env.PORT || 3000;
const app = express();

app.use(cors());
app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "public")));

const db = new sqlite3.Database("./matches.db", (err) => {
  if (err) {
    console.error("Database connection error:", err.message);
  } else {
    console.log("Connected to SQLite database.");
  }
});

db.serialize(() => {
  db.run(`
    CREATE TABLE IF NOT EXISTS matches (
      id TEXT PRIMARY KEY,
      team_a TEXT,
      team_b TEXT,
      finished INTEGER DEFAULT 0,
      data TEXT,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS career_stats (
      player_key TEXT PRIMARY KEY,
      name TEXT,
      team TEXT,
      matches INTEGER DEFAULT 0,
      runs INTEGER DEFAULT 0,
      balls INTEGER DEFAULT 0,
      fours INTEGER DEFAULT 0,
      sixes INTEGER DEFAULT 0,
      wickets INTEGER DEFAULT 0,
      bowling_runs INTEGER DEFAULT 0,
      bowling_balls INTEGER DEFAULT 0
    )
  `);
});

function upsertCareerStatsFromMatch(matchState) {
  if (!matchState || !Array.isArray(matchState.innings)) return;

  const perPlayer = new Map();

  const ensureEntry = (name, team) => {
    const cleanName = (name || "").trim();
    const cleanTeam = (team || "Unknown").trim();
    if (!cleanName) return null;
    const key = `${cleanName.toLowerCase()}__${cleanTeam.toLowerCase()}`;
    if (!perPlayer.has(key)) {
      perPlayer.set(key, {
        player_key: key,
        name: cleanName,
        team: cleanTeam,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        wickets: 0,
        bowling_runs: 0,
        bowling_balls: 0
      });
    }
    return perPlayer.get(key);
  };

  matchState.innings.forEach((inn) => {
    (inn.batters || []).forEach((b) => {
      const entry = ensureEntry(b.name, inn.battingTeam);
      if (!entry) return;
      entry.runs += Number(b.runs || 0);
      entry.balls += Number(b.balls || 0);
      entry.fours += Number(b.fours || 0);
      entry.sixes += Number(b.sixes || 0);
    });

    (inn.bowlers || []).forEach((bw) => {
      const entry = ensureEntry(bw.name, inn.bowlingTeam);
      if (!entry) return;
      entry.wickets += Number(bw.wickets || 0);
      entry.bowling_runs += Number(bw.runs || 0);
      entry.bowling_balls += Number(bw.balls || 0);
    });
  });

  const sql = `
    INSERT INTO career_stats (
      player_key, name, team, matches, runs, balls, fours, sixes, wickets, bowling_runs, bowling_balls
    )
    VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(player_key) DO UPDATE SET
      name = excluded.name,
      team = excluded.team,
      matches = career_stats.matches + 1,
      runs = career_stats.runs + excluded.runs,
      balls = career_stats.balls + excluded.balls,
      fours = career_stats.fours + excluded.fours,
      sixes = career_stats.sixes + excluded.sixes,
      wickets = career_stats.wickets + excluded.wickets,
      bowling_runs = career_stats.bowling_runs + excluded.bowling_runs,
      bowling_balls = career_stats.bowling_balls + excluded.bowling_balls
  `;

  perPlayer.forEach((p) => {
    db.run(sql, [
      p.player_key,
      p.name,
      p.team,
      p.runs,
      p.balls,
      p.fours,
      p.sixes,
      p.wickets,
      p.bowling_runs,
      p.bowling_balls
    ]);
  });
}

app.post("/api/matches", (req, res) => {
  const { id, teamA, teamB, state } = req.body;
  if (!id || !state) {
    return res.status(400).json({ error: "Match id and state are required." });
  }

  const isFinished = state.finished ? 1 : 0;
  const shouldRecordCareer = Boolean(state.finished && !state.careerRecorded);

  if (shouldRecordCareer) {
    state.careerRecorded = true;
    upsertCareerStatsFromMatch(state);
  }

  const sql = `
    INSERT INTO matches (id, team_a, team_b, finished, data, updated_at)
    VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(id) DO UPDATE SET
      team_a = excluded.team_a,
      team_b = excluded.team_b,
      finished = excluded.finished,
      data = excluded.data,
      updated_at = CURRENT_TIMESTAMP
  `;

  db.run(sql, [id, teamA, teamB, isFinished, JSON.stringify(state)], function (err) {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ success: true, id, state });
  });
});

app.get("/api/matches/:id", (req, res) => {
  db.get("SELECT * FROM matches WHERE id = ?", [req.params.id], (err, row) => {
    if (err) return res.status(500).json({ error: err.message });
    if (!row) return res.status(404).json({ error: "Match not found" });
    res.json({
      id: row.id,
      teamA: row.team_a,
      teamB: row.team_b,
      finished: Boolean(row.finished),
      state: JSON.parse(row.data),
      updatedAt: row.updated_at
    });
  });
});

app.get("/api/matches", (req, res) => {
  db.all(
    "SELECT id, team_a, team_b, finished, updated_at FROM matches ORDER BY updated_at DESC LIMIT 25",
    [],
    (err, rows) => {
      if (err) return res.status(500).json({ error: err.message });
      res.json(rows);
    }
  );
});

app.delete("/api/matches/:id", (req, res) => {
  db.run("DELETE FROM matches WHERE id = ?", [req.params.id], function (err) {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ success: true, deleted: this.changes });
  });
});

app.get("/api/career", (req, res) => {
  db.all(
    "SELECT * FROM career_stats ORDER BY runs DESC, wickets DESC LIMIT 50",
    [],
    (err, rows) => {
      if (err) return res.status(500).json({ error: err.message });
      res.json(rows);
    }
  );
});

app.listen(PORT, () => {
  console.log(`PitchSide Scorer running at http://localhost:${PORT}`);
});