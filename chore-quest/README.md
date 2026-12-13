# Chore Quest

A family chore board with a game layer: points, levels, streaks, bonus quests, a weekly
leaderboard, a shared team goal and a rewards shop. It runs on your NAS (or any computer) and shows
on the **Fire TV**, tablets and phones, all synced live.

![Today](docs/screenshots/today.png)

## Features

| | |
|---|---|
| **Today** | One card per kid with an activity ring and Reminders-style check circles. Checking something off shows a short confirmation with specific praise and a soft chime. Finishing everything earns an all-done bonus. |
| **Bonus Quests** | Extra jobs outside the normal list, worth more points. The first kid to finish earns them. |
| **Calendar** | Week view of everyone's chores and quests, showing what's done, awaiting approval, or missed. Browse past and future weeks. |
| **Standings** | A weekly race that resets on Sundays, with four boards: Points, **Reliability** (percentage of your own chores done, so it's fair across ages), Quests and Level. Last week's winner gets a mention. |
| **Team Goal** | Everyone's weekly points add up toward a shared reward (for example Family Pizza Night), so competition stays friendly. |
| **Levels, streaks, achievements** | XP never goes down, even when points are spent. Streaks count consecutive all-done days. |
| **Rewards** | Kids spend points on rewards you define. Requests go to a parent for approval. |
| **Parents** (passcode) | Approve check-offs, manage family members, chores, quests and rewards, give bonus points, change settings, and back up or restore data. |
| **Light and dark** | Follows the device, or set it in Settings. TV mode defaults to dark. |
| **TV remote** | Arrow keys and OK move between controls, Back closes sheets, and the board returns to Today after 3 idle minutes. |

<p>
<img src="docs/screenshots/calendar.png" width="49%" alt="Calendar">
<img src="docs/screenshots/standings.png" width="49%" alt="Standings">
<img src="docs/screenshots/rewards.png" width="49%" alt="Rewards">
<img src="docs/screenshots/parents.png" width="49%" alt="Parents">
</p>
<p><img src="docs/screenshots/tv-dark.png" width="98%" alt="TV mode, dark"></p>

## Quick start

### On a NAS (recommended)
Copy this folder to your NAS and start it with Docker. Synology users can use
**Container Manager → Project → Create** and pick the included `docker-compose.yml`. Anywhere with SSH:

```bash
cd chore-quest
docker compose up -d
```

Then open `http://<NAS-IP>:3000`. Step-by-step instructions for Synology, QNAP, TrueNAS and Unraid
are in **[docs/HARDWARE-AND-TV.md](docs/HARDWARE-AND-TV.md)**.

### On any computer with Node.js 18+
No npm packages are needed.

```bash
cd chore-quest
node server.js
```

### Next steps
1. On the Fire TV, open `http://<server-IP>:3000/?tv=1` in Silk or Fully Kiosk.
2. Open **Parents**. The default passcode is **1234**; change it right away.
3. Replace the sample kids (Ava and Max) with your own, and edit the chores and rewards.

**No server?** Open `public/index.html` directly in a browser. It runs in "this device only" mode and
saves to that browser.

## Guides

- **[Hardware and Fire TV setup](docs/HARDWARE-AND-TV.md)**: NAS/Docker, Raspberry Pi, Silk vs.
  Fully Kiosk on the Fire TV, and checking your Fire TV's software version.
- **[The research: motivating kids to do chores](docs/RESEARCH.md)**: rewards vs. intrinsic
  motivation, healthy competition, age-appropriate chores, reward pricing, and a rollout plan.

## How points work

- **Everyday chores** earn their points (5–10 is a good default).
- **Bonus Quests** earn more (15–50) and are first come, first served.
- **All done:** finishing every chore on your list today adds +5 (configurable).
- With **Require Approval** on (the default), points count once a parent approves.
- **Points** are spendable. **XP** is lifetime, only goes up, and drives your level.
- Parents can add or remove points with a note, such as "Helped a neighbor without being asked, +25".

## Project layout

```
chore-quest/
├── server.js               # zero-dependency Node server + JSON API, saves data/db.json
├── Dockerfile              # for NAS / Docker hosts
├── docker-compose.yml
├── public/
│   ├── index.html
│   ├── style.css           # design system (light + dark)
│   ├── icons.js            # line icons (Lucide, ISC license)
│   ├── logic.js            # all game rules, shared by browser and server
│   └── app.js              # UI, TV-remote navigation, feedback
├── scripts/
│   ├── test-logic.js       # npm test
│   └── chore-quest.service # systemd unit for a Raspberry Pi
└── docs/
```

API (home network only): `GET /api/state` and `POST /api/action` with `{ type, payload }`. Every
change goes through `applyAction()` in `logic.js`.

```bash
npm test
```

## Ideas for v2

- Photo proof: a kid takes a picture of the made bed before approval
- Alexa voice: "Alexa, tell Chore Quest Max fed the dog"
- Streak freezes (one free miss per week)
- Seasonal events: double-point weekends and holiday quests
- Monthly calendar view and "every other week" chores

Icons by [Lucide](https://lucide.dev) (ISC License).
