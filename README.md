# PitchSide Scorer

A broadcast-style live cricket scorecard web application built with **Node.js**, **Express**, **SQLite**, and vanilla **HTML/CSS/JavaScript**. It supports real-time scoring, live spectator polling via unique Match IDs, match history, career statistics tracking, and score/JSON export.

## Features

* **Broadcast-Style Live UI:** Stadium-inspired dark interface with team monograms, Current Run Rate (CRR), target/required run rate (RRR) chase tracking, 6-ball over displays, over-by-over summaries, and boundary/wicket callouts.
* **Custom Cricket Rules:**
  * **Zero-Extra Wide / No-Ball Option:** Configurable rule where Wides (`Wd`) and No-Balls (`Nb`) add `0` runs and are re-bowled without counting as legal deliveries.
  * **Last Man Stands (LMS):** Configurable rule allowing the final remaining batter to bat solo after the 9th wicket falls.
  * **Custom Dismissals & Retired Hurt:** Record wickets with dismissal types (`Bowled`, `Caught`, `LBW`, `Run Out`, `Stumped`), optional fielders, strike swapping, manual/end-of-over bowler changes, and undo history.
* **Spectator Mode:** Join an active match using its **Match ID** (such as `PS-4821`) in read-only spectator mode with automatic periodic polling from the database.
* **Full Scorecard, Career Stats & History:** View innings batting and bowling tables, Player of the Match (POTM) calculation, aggregated player career stats from completed matches, saved match history, summary copying, and JSON export.

## Project Structure

```text
Scoreboard/
├── server.js
├── package.json
├── package-lock.json
├── .gitignore
├── matches.db          # Created automatically when running locally (ignored in Git)
└── public/
    ├── index.html
    ├── style.css
    └── script.js
```

## Local Setup & Running

1. **Install dependencies:**
   ```bash
   npm install
   ```
   *(If starting fresh without a `package.json`, run `npm init -y` and `npm install express sqlite3 cors`.)*

2. **Start the server:**
   ```bash
   npm start
   ```
   By default, the server runs at `http://localhost:3000` (or `process.env.PORT` when set by a hosting provider).

3. **Open the app:**
   * Visit **`http://localhost:3000`** in your browser.
   * To watch from another device on the same Wi-Fi network, open `http://<your-local-ip>:3000` and enter the **Match ID** to join as a spectator.

## Deployment Notes

* Push your source files (`server.js`, `package.json`, `package-lock.json`, `.gitignore`, and `public/`) to a GitHub repository while keeping `node_modules/` and `matches.db` in `.gitignore`.
* Host on a Node.js-compatible service (such as Render or Railway) using `npm install` as the build command and `npm start` as the start command.
* Note that ephemeral cloud containers can reset local files on restarts or redeploys unless persistent storage or a managed database is configured.

## Privacy Note

Avoid entering personal contact details, private information, or sensitive real-world locations in match, team, or player names when sharing a live link with others.
