# 🏆 Chore Quest

A gamified family chore board. Kids check off chores to earn points, level up, keep streaks
alive, grab **Bonus Quests** for extra points, compete on a weekly leaderboard, team up on a family
goal, and spend points in a rewards shop. It runs on a Raspberry Pi (or any computer) and shows on
your **Fire TV**, tablets and phones, all synced live.

![Today board](docs/screenshots/today.png)

## Features

| | |
|---|---|
| 📋 **Today board** | One column per kid with big, tappable chores. Confetti, a happy chime and specific praise on every check-off. "ALL CLEAR!" bonus when a kid finishes everything for the day. |
| ⚡ **Bonus Quests** | Extra jobs outside the normal list, worth more points. First kid to finish gets them. |
| 📅 **Calendar** | Week view of every kid's chores and quests: ✅ done, ⏳ waiting for a parent, ✖ missed. Browse past and future weeks. |
| 🏅 **Leaderboard** | Weekly race (resets Sundays) with 4 boards: Most Points, **Most Reliable** (% done, so it's fair across ages), Quest Hunter and Hero Level. Shows last week's champion. |
| 🤝 **Team Goal** | Everyone's weekly points add up toward a shared reward (e.g. Family Pizza Night), so competition stays friendly. |
| 🚀 **Levels, streaks and badges** | XP never goes down, even when you spend points. 🔥 streaks for consecutive "all done" days. Badges like Quest Seeker and Unstoppable. |
| 🎁 **Rewards shop** | Kids spend points on rewards you set. Requests go to a parent for approval. |
| 🔒 **Parent mode (PIN)** | Approve check-offs, add kids/chores/quests/rewards, give surprise bonus points, change settings, back up and restore. |
| 📺 **TV-remote friendly** | Arrow keys and OK move between buttons, Back closes popups, and the board returns to Today after 3 idle minutes. |

<p>
<img src="docs/screenshots/calendar.png" width="49%" alt="Calendar">
<img src="docs/screenshots/leaderboard.png" width="49%" alt="Leaderboard">
<img src="docs/screenshots/rewards.png" width="49%" alt="Rewards shop">
<img src="docs/screenshots/parents.png" width="49%" alt="Parent screen">
</p>

## Quick start

You need **Node.js 18+**. There are no npm packages to install.

```bash
cd chore-quest
node server.js
```

It prints the addresses to open, for example:

```
On this computer:   http://localhost:3000
On TV / tablet:     http://192.168.1.50:3000
```

Open the second one on the Fire TV, a tablet, or a phone on the same Wi-Fi. Go to **Parents**
(default PIN **1234**, change it right away), replace the sample kids Ava and Max with your own,
and edit the chores and rewards.

**No server?** Open `public/index.html` directly in a browser. It runs in "this device only"
mode and saves to the browser.

## Guides

- 📺 **[Hardware + Fire TV setup](docs/HARDWARE-AND-TV.md)**: Raspberry Pi as the server,
  start-on-boot, Silk vs. Fully Kiosk on the Fire TV, and wall-tablet ideas.
- 🧠 **[The research: how to motivate kids to do chores](docs/RESEARCH.md)**: rewards vs.
  intrinsic motivation, healthy competition, age-appropriate chores, how to price rewards, and a
  rollout plan for your family.

## How points work

- **Everyday chores** earn their points (5–10 is a good default).
- **Bonus Quests** earn more (15–50) and are first come, first served.
- **All Clear:** finishing every chore on your list today adds +5 (configurable).
- With "Kids need a parent thumbs-up" on (the default), points count once a parent approves.
- **Coins** (🪙) are spendable. **XP** is lifetime and only goes up, and it drives your level.
- Parents can add or remove points with a note ("Helped Grandma without being asked! +25").

## Project layout

```
chore-quest/
├── server.js              # tiny zero-dependency Node server + JSON API, saves data/db.json
├── public/
│   ├── index.html
│   ├── style.css
│   ├── logic.js           # ALL game rules (shared by browser + server)
│   └── app.js             # UI, TV-remote navigation, celebrations
├── scripts/
│   ├── test-logic.js      # npm test
│   └── chore-quest.service  # systemd unit for Raspberry Pi
└── docs/
```

API (home network only): `GET /api/state`, `POST /api/action` with `{ type, payload }`. Every
change goes through `applyAction()` in `logic.js`.

```bash
npm test
```

## Ideas for v2

- Photo proof: kid snaps a picture of the made bed before approval
- Alexa voice: "Alexa, tell Chore Quest Max fed the dog"
- Streak freezes (one free miss per week)
- Seasonal events: double-point weekends and holiday quests
- Monthly calendar view and recurring "every other week" chores
