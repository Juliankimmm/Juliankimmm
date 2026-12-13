# Hosting Chore Quest at home + getting it on the Fire TV

## The big picture

```
                ┌──────────────────────────┐
                │  Raspberry Pi (server)   │  ← always on, ~3–5 W, sits by the router
                │  node server.js :3000    │     stores the family's data in data/db.json
                └────────────┬─────────────┘
                     home Wi-Fi / LAN
      ┌──────────────────┬───┴──────────────┬───────────────────┐
 Fire TV (Silk or     Wall tablet        Parents' phones    Laptop
 Fully Kiosk)         (kids tap here)    (approve chores)
 "the scoreboard"     "the check-off"    "the boss screen"
```

Every screen opens the same address (for example `http://192.168.1.50:3000`) and sees the same live
board. A check-off on the tablet shows on the TV within about 3 seconds.

**Why not just the TV?** The Fire TV is a great *scoreboard*: big, social, and on in the morning.
But checking things off with a TV remote is slow, and the TV is usually off. The best setup is
**TV for showing off + a cheap tablet or phones for tapping.** The app works with the remote too
(arrow keys + OK), so the TV alone is fine to start with.

---

## Step 1: pick a server

| Option | Cost | Good | Not so good |
|---|---|---|---|
| **Raspberry Pi 4 (2 GB) / Pi 5** ⭐ recommended | ~$45–80 + SD card + power | Silent, tiny, always on, low power | Small setup project (about 30 min) |
| **Raspberry Pi Zero 2 W** | ~$15–20 | Cheapest, plenty for this app | Slower to set up, needs a micro-USB adapter |
| Old laptop / desktop that stays on | $0 | Already have it | Uses more power, may sleep |
| NAS (Synology etc.) with Node/Docker | $0 if owned | Always on already | Depends on the model |
| **No server**: open the app on one device | $0 | Zero setup | Data lives only on that one device |

Chore Quest has **no dependencies**. It only needs Node.js 18 or newer.

### Raspberry Pi setup (about 30 minutes)

1. Flash **Raspberry Pi OS Lite (64-bit)** with *Raspberry Pi Imager*. In the imager's settings,
   set hostname `chores`, turn on SSH, and enter your Wi-Fi details.
2. Boot it, then from your computer run:
   ```bash
   ssh pi@chores.local
   ```
3. Install Node and get the app:
   ```bash
   sudo apt update && sudo apt install -y nodejs git
   node --version        # needs 18+. Bookworm ships 18; that's fine.
   git clone https://github.com/juliankimmm/juliankimmm.git
   cd juliankimmm/chore-quest
   node server.js        # try it, then Ctrl+C
   ```
4. Make it start on boot:
   ```bash
   sudo cp scripts/chore-quest.service /etc/systemd/system/
   sudo nano /etc/systemd/system/chore-quest.service   # fix User= and the paths if yours differ
   sudo systemctl enable --now chore-quest
   systemctl status chore-quest
   ```
5. **Give the Pi a fixed address.** In your router's app, look for *DHCP reservation* or *static
   lease*, and reserve an IP (e.g. `192.168.1.50`) for the Pi. Fire TVs often **can't** resolve
   `chores.local`, so use the IP on the TV.

Backups: the server writes a daily copy to `data/backups/` (keeps 14 days). Parents can also use
**Parents → Backup → Export** any time.

> 🔐 **Security note:** Chore Quest is meant for your **home network only**. The parent PIN keeps
> kids out of the parent screen. It is *not* real security, so don't port-forward this to the
> internet. If you want it reachable away from home, use a VPN like Tailscale (free for personal
> use) instead of opening ports.

---

## Step 2: put it on the Fire TV

### Option A: Silk Browser (5 minutes, no installs)
1. On the Fire TV: **Find → Search → "Silk"**, then install *Amazon Silk – Web Browser* if it isn't
   already there.
2. Open Silk, type `http://192.168.1.50:3000/?tv=1` (use your Pi's IP). The `?tv=1` turns on
   remote-friendly focus styles.
3. Bookmark it. Use the remote's arrows to move and **OK** to select. Back closes popups.
4. If Silk shows a mouse-style pointer instead of jumping between buttons, look in Silk's menu for
   the option to switch the remote from pointer to D-pad/arrow mode (the wording varies by version).
   The pointer also works; it's just slower.

### Option B: Fully Kiosk Browser (best "always-on dashboard" experience)
[Fully Kiosk Browser](https://www.fully-kiosk.com/docs/en/faq/fire) is a kiosk browser that
officially supports Fire OS 5–8. It can open your board full-screen with no browser bar, keep
the screen awake, and reload automatically.
1. On the Fire TV, open **Settings → My Fire TV → Developer Options** and allow installs from the
   *Downloader* app. (On newer models Developer Options is hidden: go to **My Fire TV → About**, then
   click the device name 7 times.)
2. Install the free **Downloader** app from the Amazon Appstore, and use it to download the Fully
   Kiosk Fire OS APK from fully-kiosk.com.
3. In Fully Kiosk, set **Start URL** to `http://192.168.1.50:3000/?tv=1`. Turn on *Keep screen on*
   and, if needed, *Ignore SSL errors* (not needed for plain `http`).
4. Some features (like launching on boot) need a paid PLUS license, which is a small one-time fee
   per device. Check their site for the current price.

Fire TV tip: **Settings → Display & Sounds → Screensaver → Start Time → Never** keeps the board up
during the morning rush (Fully Kiosk's *Keep screen on* does this too).

---

## Step 3: a "tap here" screen for the kids (highly recommended)

| Device | Approx. cost | Notes |
|---|---|---|
| **Amazon Fire HD 8 / HD 10 tablet** + wall mount or stand | $60–140 | Open the URL in Silk → *Add to Home Screen*, or use Fully Kiosk for full-screen |
| Any old phone or tablet | $0 | Works great on a kitchen stand |
| Pi + 10–15" USB touchscreen monitor | $100–200 | A DIY "family wall calendar". Run Chromium in kiosk mode: `chromium-browser --kiosk http://localhost:3000` |

Parents can add the same URL to their phone's home screen to approve chores from anywhere in the house.

---

## Option: no server at all

Open `public/index.html` directly on one device, or host the `public/` folder on GitHub Pages. The
app notices there's no server and saves to that browser's storage instead. The parent screen will
say "Running on this device only." That's handy for a demo, but the TV and tablet won't share data.
