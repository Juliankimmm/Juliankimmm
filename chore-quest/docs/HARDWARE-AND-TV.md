# Hosting Chore Quest at home + getting it on the Fire TV

## The big picture

```
                ┌──────────────────────────┐
                │  NAS (Docker container)  │  ← already always on
                │  chore-quest :3000       │     stores the family's data in ./data/db.json
                └────────────┬─────────────┘
                     home Wi-Fi / LAN
      ┌──────────────────┬───┴──────────────┬───────────────────┐
 Fire TV (Silk or     Wall tablet        Parents' phones    Laptop
 Fully Kiosk)         (kids tap here)    (approve chores)
 "the scoreboard"     "the check-off"    "the boss screen"
```

Every screen opens the same address (for example `http://192.168.1.20:3000`, your NAS's IP) and sees the same live
board. A check-off on the tablet shows on the TV within about 3 seconds.

**Why not just the TV?** The Fire TV is a great *scoreboard*: big, social, and on in the morning.
But checking things off with a TV remote is slow, and the TV is usually off. The best setup is
**TV for showing off + a cheap tablet or phones for tapping.** The app works with the remote too
(arrow keys + OK), so the TV alone is fine to start with.

---

## Step 1: run the server

| Option | Cost | Good | Not so good |
|---|---|---|---|
| **Your NAS** (Synology, QNAP, TrueNAS, Unraid…) ⭐ recommended | $0 | Already always on and backed up | Needs Docker / Container Manager support (most models from the last ~6 years have it) |
| Raspberry Pi 4 / 5 / Zero 2 W | ~$15–80 | Silent, tiny, low power | Small setup project (about 30 min) |
| Old laptop / desktop that stays on | $0 | Already have it | Uses more power, may sleep |
| **No server**: open the app on one device | $0 | Zero setup | Data lives only on that one device |

Chore Quest has **no dependencies**. It only needs Node.js 18 or newer, or Docker.

### NAS setup with Docker (about 15 minutes)

The repo includes a `Dockerfile` and `docker-compose.yml`. The container stores everything in a
`data/` folder next to the compose file, so your NAS's normal backups cover it.

**1. Put the code on the NAS.** Copy the `chore-quest` folder to a share, for example
`/volume1/docker/chore-quest` on Synology. Either clone the repo over SSH, or download it as a ZIP
from GitHub and copy the folder over with your file manager.

**2. Start it.** Pick your NAS's way of running containers:

- **Synology (DSM 7.2+): Container Manager → Project → Create**
  - Name it `chore-quest` and set the path to the `chore-quest` folder.
  - Choose *Use existing docker-compose.yml* and click Next, then Done. It builds and starts the container.
- **QNAP: Container Station → Applications → Create**, then paste the contents of `docker-compose.yml`.
  If Container Station can't build from a local folder, use the SSH route below.
- **TrueNAS SCALE / Unraid / anything with SSH + Docker:**
  ```bash
  cd /path/to/chore-quest
  docker compose up -d
  ```

**3. Set your time zone.** Edit `TZ=` in `docker-compose.yml` (for example `America/Chicago`), and
change the left side of `3000:3000` if port 3000 is already in use on the NAS.

**4. Open it.** Go to `http://<NAS-IP>:3000` from any device on your Wi-Fi. Use your NAS's fixed IP
on the Fire TV. Most NAS boxes already have one; if not, set a DHCP reservation in your router.

**Updating later:** replace the code files (leave `data/` alone), then in Container Manager choose
the project → **Build**, or run:
```bash
docker compose up -d --build
```

> Tested: the image builds, serves the app, keeps data in `data/` across container restarts, and
> honors the `TZ` setting.

### Alternative: Raspberry Pi setup (about 30 minutes)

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

### First: check which Fire TV software you have (30 seconds)
TVs with Fire TV **built in** (Insignia, Toshiba, Hisense, Amazon Omni and so on) work the same as a
Fire TV Stick, but Amazon is moving newer devices from **Fire OS** (Android-based) to **Vega OS**
(Linux-based). That decides which options below you can use:

On the TV, go to **Settings → My Fire TV → About** and look at the software version.
- Something like **Fire OS 7.x / 8.x**: everything below works, including Fully Kiosk (Option B).
  Smart TVs with Fire TV built in are reported to still ship with Fire OS.
  ([AFTVnews](https://www.aftvnews.com/these-are-the-fire-tvs-that-dont-support-sideloading-or-downloader-due-to-vega-os-replacing-fire-os/))
- **Version starts with "1."** (Vega OS): you **can't** sideload apps like Fully Kiosk. Use Silk
  (Option A) if it's in the Appstore, or Option C.

A 1080p Fire TV browser usually lays pages out at 960×540, and the app is tested at that size.

### Option A: Silk Browser (5 minutes, no installs)
1. On the Fire TV: **Find → Search → "Silk"**, then install *Amazon Silk – Web Browser* if it isn't
   already there.
2. Open Silk, type `http://192.168.1.20:3000/?tv=1` (use your Pi's IP). The `?tv=1` turns on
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
3. In Fully Kiosk, set **Start URL** to `http://192.168.1.20:3000/?tv=1`. Turn on *Keep screen on*
   and, if needed, *Ignore SSL errors* (not needed for plain `http`).
4. Some features (like launching on boot) need a paid PLUS license, which is a small one-time fee
   per device. Check their site for the current price.

Fire TV tip: **Settings → Display & Sounds → Screensaver → Start Time → Never** keeps the board up
during the morning rush (Fully Kiosk's *Keep screen on* does this too).

### Option D: a Fire TV Stick plugged into a monitor (a dedicated chore screen)
If the TV is already busy (for example as a family calendar), a spare Fire TV Stick and any
monitor with an **HDMI input** make a separate chore display. Set it up exactly like a TV, using
Option A or B above, with these monitor-specific notes:

- **Check the stick's software first** (Settings → My Fire TV → About), as described at the top of
  this step. The 2025 Fire TV Stick 4K Select and the 2026 Fire TV Stick HD run **Vega OS**, so
  Fully Kiosk won't install on them; use Silk. Older sticks (3rd gen, Lite, 4K, 4K Max) run Fire OS,
  so Fully Kiosk works and is the better choice.
- **Power it from the wall adapter that came with it,** not the monitor's USB port. Monitor USB ports
  usually can't supply enough power, and the stick will show an "insufficient power" warning or reboot.
- **Sound:** many monitors have no speakers. The app works fine silently, or pair a Bluetooth speaker
  for the chime (Settings → Controllers & Bluetooth Devices → Other Bluetooth Devices).
- **Remote:** the stick's remote works normally. Monitors usually don't support HDMI-CEC, though,
  so the remote won't turn the monitor on and off or change its volume. Use the monitor's own power
  schedule or button.
- **Keep it awake:** set the screensaver to **Never** (Settings → Display & Sounds → Screensaver), and
  in Fully Kiosk turn on *Keep Screen On*.
- **Touch won't work:** even with a touchscreen monitor, the stick doesn't accept touch input. Kids
  check off chores with the remote, or on a phone or tablet (both update the screen within seconds).
- **Odd monitor shapes:** the stick sends a standard TV signal (1080p or 4K). Ultrawide and
  1440p monitors will scale it or show black bars. A plain 1080p monitor looks best.
- **HDCP:** if the monitor shows an HDCP warning, its HDMI port is too old for the stick. Most
  monitors from the last ~10 years are fine.
- **Older sticks:** `?tv=1` switches off blur effects, which keeps scrolling smooth on slower sticks.

### Option C: the Raspberry Pi drives the TV directly (works on any TV)
Plug the Pi's HDMI into a spare HDMI port on the TV. The Pi then runs both the server *and* the
display: install the desktop version of Raspberry Pi OS and auto-start
`chromium-browser --kiosk "http://localhost:3000/?tv=1"`. Switch the TV's input to that HDMI port
to show the board. Many TVs pass remote button presses to the Pi over HDMI-CEC (Insignia calls it
*INlink*), but that varies by TV, so plan on using a tablet or phones for check-offs.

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
