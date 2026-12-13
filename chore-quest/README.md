# Chore Quest

A family chore board with a game layer: points, levels, streaks, bonus quests, a weekly
leaderboard, goals and a rewards shop. It runs on your NAS (or any computer) and shows on the
**Fire TV**, tablets and phones, all synced live. Parents run it from their phones: check off,
approve, and edit chores, points, rewards and goals without touching the TV remote.

![Today](docs/screenshots/today.png)

## Features

| | |
|---|---|
| **Today** | One card per kid with an activity ring and Reminders-style check circles. Checking something off shows a short confirmation with specific praise and a soft chime. Finishing everything earns an all-done bonus. |
| **Bonus Quests** | Extra jobs outside the normal list, worth more points. The first kid to finish earns them. |
| **Calendar** | Week view of everyone's chores and quests, showing what's done, awaiting approval, or missed. Browse past and future weeks. |
| **Standings** | A weekly race that resets on Sundays, with four boards: Points, **Reliability** (percentage of your own chores done, so it's fair across ages), Quests and Level. Last week's winner gets a mention. |
| **Goals** | As many as you like. A team goal adds up everyone's points (for example Family Pizza Night each week), so competition stays friendly. A personal goal tracks one kid (for example New bike, 400 points). Goals can reset every week or count once. |
| **Levels, streaks, achievements** | XP never goes down, even when points are spent. Streaks count consecutive all-done days. |
| **Rewards** | Kids spend points on rewards you define. Requests go to a parent for approval. |
| **Parents** (passcode) | Approve check-offs, manage family members, chores, quests, rewards and goals, give bonus points, change settings, and back up or restore data. |
| **Parents' phones** | Sign in once with "Keep me signed in", add it to your home screen, and your phone is the controller: check off and approve from anywhere in the house. The passcode is checked by the server, so the TV and kids' screens can't approve anything. |
| **Live** | Every change shows on every screen in under a second. The TV shows the pop-up and chime when a chore is checked off from a phone. |
| **Light and dark** | Follows the device, or set it in Settings. TV mode defaults to dark. |
| **TV remote** | Arrow keys and OK move between controls, Back closes sheets, and the board returns to Today after 3 idle minutes. Add `&rotate=1` to cycle Today, Calendar and Standings hands-free. |

<p>
<img src="docs/screenshots/calendar.png" width="49%" alt="Calendar">
<img src="docs/screenshots/standings.png" width="49%" alt="Standings">
<img src="docs/screenshots/rewards.png" width="49%" alt="Rewards">
<img src="docs/screenshots/parents.png" width="49%" alt="Parents">
</p>
<p><img src="docs/screenshots/tv-dark.png" width="98%" alt="TV mode, dark"></p>
<p>
<img src="docs/screenshots/phone-parents.png" width="32%" alt="Parents on a phone">
<img src="docs/screenshots/phone-approve.png" width="32%" alt="Approving from a phone">
<img src="docs/screenshots/phone-signin.png" width="32%" alt="Signing in on a phone">
</p>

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
1. On the Fire TV, open `http://<server-IP>:3000/?tv=1` in Silk or Fully Kiosk (add `&rotate=1`
   for a hands-free display).
2. On your phone, open `http://<server-IP>:3000`, tap **Parents**, enter **1234** with *Keep me
   signed in* on, and add it to your home screen. Change the passcode right away and share it with
   the other parent.
3. Replace the sample kids (Ava and Max) with your own, and edit the chores, rewards and goals.

**No server?** Open `public/index.html` directly in a browser. It runs in "this device only" mode and
saves to that browser.

## Guides

- **[Hardware and Fire TV setup](docs/HARDWARE-AND-TV.md)**: NAS/Docker, Raspberry Pi, Silk vs.
  Fully Kiosk on the Fire TV, checking your Fire TV's software version, setting up parents' phones,
  and **moving the NAS** to another place while the TV at home still reaches it.
- **[The research: motivating kids to do chores](docs/RESEARCH.md)**: rewards vs. intrinsic
  motivation, healthy competition, age-appropriate chores, reward pricing, and a rollout plan.

## How points work

- **Everyday chores** earn their points (5–10 is a good default).
- **Bonus Quests** earn more (15–50) and are first come, first served.
- **All done:** finishing every chore on your list today adds +5 (configurable).
- With **Require Approval** on (the default), points count once a parent approves.
- **Points** are spendable. **XP** is lifetime, only goes up, and drives your level.
- Parents can add or remove points with a note, such as "Helped a neighbor without being asked, +25".
- A **parent's** check-off (from a signed-in phone) counts right away.
- **Goals** count points earned, not points spent, so working toward a goal never stops a kid from
  buying rewards.

## Changing things yourself

**Day to day, everything is in the app.** Open **Parents** on your phone to add or edit chores
(every day, certain days, or once), change points, add bonus quests, rewards and goals, add family
members, give bonus points, and change the passcode. Nothing needs code or a restart.

**Changing the app itself** is plain HTML, CSS and JavaScript with no build step. Edit a file,
then restart the server (`docker compose up -d --build` on the NAS) and reload the page. Run
`npm test` afterwards to check the rules still hold. Where things live:

| To change… | Edit |
|---|---|
| Level names, achievements, what counts toward streaks | `public/logic.js` (`TITLES`, `kidStats`) |
| The sample family, chores and rewards for a fresh install | `public/logic.js` (`defaultState`) |
| Praise messages, the icons you can pick, kid colors | `public/app.js` (`PRAISE`, `ICON_SETS`, `COLORS`) |
| Colors, fonts, spacing, dark mode | `public/style.css` (the variables at the top) |
| Sign-in timeouts, which actions need a parent | `server.js` (`SHORT_SESSION_MS`, `PARENT_ACTIONS`) |
| The port and time zone | `docker-compose.yml` |

## Project layout

```
chore-quest/
├── server.js               # zero-dependency Node server: JSON API, parent sign-in, live updates
├── Dockerfile              # for NAS / Docker hosts
├── docker-compose.yml
├── public/
│   ├── index.html
│   ├── style.css           # design system (light + dark)
│   ├── icons.js            # line icons (Lucide, ISC license)
│   ├── logic.js            # all game rules, shared by browser and server
│   └── app.js              # UI, TV-remote navigation, feedback
├── data/                   # created on first run: db.json, auth.json (hashed passcode), backups/
├── scripts/
│   ├── test-logic.js       # npm test: game rules
│   ├── test-server.js      # npm test: sign-in, permissions, live updates
│   ├── chore-quest.service # systemd unit for a Raspberry Pi
│   └── chore-quest-relay.service # home relay when the NAS lives elsewhere
└── docs/
```

API (home network only): `GET /api/state`, `POST /api/action` with `{ type, payload }`,
`POST /api/login` for a parent token, and `GET /api/events` for live updates. Every change goes
through `applyAction()` in `logic.js`; parent-only actions need the token.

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
