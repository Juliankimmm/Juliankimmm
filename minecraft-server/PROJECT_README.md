# Family Minecraft Server: Project Overview

This is a summary of a Minecraft server I set up on my NAS, so I can share it with Claude (or anyone) and pick up where I left off.

## Goal
A private **survival** world for me, two little cousins (at my house) and my girlfriend (in another state). I'm the admin and can use commands.

## Players
| Who | Where | Device | Edition |
|---|---|---|---|
| Me (admin/op) | Home | Desktop PC | Java |
| Cousin 1 | Home | Computer | Java |
| Cousin 2 | Home | Nintendo Switch | Bedrock (see "Switch" below) |
| Girlfriend | Another state | Computer | Java |

We decided to go **Java-only** for now, since everyone who's actively playing is on a computer.

## Hardware
- **NAS:** UGREEN NASync running UGOS Pro, using its **Docker** app (Project → Create with a compose file)
- **My PC:** Intel Core Ultra 7 265, 32 GB RAM, **NVIDIA RTX 5060 Ti (8 GB)**, 165 Hz monitor at 1920×1080

## Server setup (on the NAS)
- **Config file in use:** [`docker-compose.java-only.yml`](docker-compose.java-only.yml)
- **Docker project folder:** `docker/minecraft` on the NAS (world in `data/`, backups in `backups/`)
- **Image:** `itzg/minecraft-server`, with `TYPE=PAPER` and `VERSION=LATEST`. It was **Minecraft 26.3** when this was set up.
- **Settings:** survival, normal difficulty, 4 GB RAM, view distance 8, spawn protection off
- **Whitelist on:** only listed players can join (`ENFORCE_WHITELIST`). Names added in-game persist (`EXISTING_*_FILE: MERGE`).
- **Ops:** my Java username is in `OPS`
- **Backups:** an `itzg/mc-backup` container saves every 6 hours while someone is online and keeps 7 days of backups
- **RCON password:** defined once at the top (`x-rcon-password` YAML anchor) so the server and backup containers always match. This fixed an earlier "authentication failed" error in the backup log.
- **Ports:** only TCP **25565** is published

### Problems hit and fixes
| Problem | Fix |
|---|---|
| `container name "/tailscale" is already in use` | The NAS already runs its own Tailscale container, so I removed the one from the compose file |
| `mc-backups`: `rcon: authentication failed` | The two RCON passwords didn't match. Now there's one shared password through a YAML anchor (letters and numbers only, no `$`). |

## How people connect
- **At home:** Java → Multiplayer → the NAS's local IP (`192.168.x.x`)
- **Girlfriend (remote):** through my **existing Tailscale** on the NAS. I share the NAS machine with her from the Tailscale admin console, and she connects to the NAS's `100.x.x.x` address. No router port forwarding needed.
  - Optional: a Tailscale ACL `grants` rule that limits shared users (`autogroup:shared`) to `tcp:25565` on the NAS only
  - Alternative: router port forward TCP 25565 → NAS IP (not done; Tailscale is safer)

## Switch cousin (not set up yet)
The Switch only runs Bedrock. To let her join:
1. Switch to [`docker-compose.yml`](docker-compose.yml), which adds Geyser + Floodgate and UDP 19132.
2. Add the **MCXboxBroadcast** Geyser extension so the server shows up in her Friends tab.
3. She needs Nintendo Switch Online.

Steps are in [`README.md`](README.md).

## My client setup (my PC, not the server)
- **Launcher:** Modrinth App → instance "Beautiful" → **Fabric**, **26.3**, 4 GB RAM
- **Graphics:** Minecraft already uses the NVIDIA GPU (confirmed with F3)
- **Video:** max framerate 165, VSync off, render distance 16, simulation distance 8

**Mods:** Sodium, Iris Shaders, Fabric API, LambDynamicLights (torch in offhand lights up the area), Continuity, Entity Model Features, Entity Texture Features, Zoomify (hold **C**), Xaero's Minimap + World Map (waypoints: **B** add, **U** list, **M** map)

**Shader:** Complementary Unbound (High). Considering Bliss for nicer night skies.

**Resource packs (top → bottom):**
1. LowOnFire v26.2 (smaller fire overlay)
2. Better Leaves (force-installed 1.21 version; works fine)
3. Fresh Animations
4. Faithful 32x

**Notes**
- Fullbright packs **don't work with shaders on**. I use `/effect give @s night_vision infinite 0 true` instead.
- Sky packs like Dramatic Skys are mostly hidden by shaders. Better stars, sun and moon come from the shader's settings (stars, nebula, aurora).
- I should remove from Selected: the duplicate "Low Fire 1.3.0", Fullbright and Dramatic Skys Demo.

## Server add-ons
- **Vein Miner:** crouch and mine an ore to break the whole vein
  - Data pack: goes in `docker/minecraft/data/world/datapacks`; check with `/datapack list`
  - Plugin: goes in `data/plugins`; check with `/plugins`
  - Back up the `world` folder first, and only use versions made for the server's Minecraft version

## Handy admin commands
- **Console on the NAS:** `docker exec -i mc rcon-cli`
- **Players:** `/whitelist add Name`, `/op Name`
- **Gameplay:** `/gamemode creative|survival`, `/gamerule keepInventory true`

## Possible next steps
- Get the Switch cousin playing (Geyser + MCXboxBroadcast)
- Tune shader sky settings, or try Bliss
- Install the same client mods for my cousins (share the Modrinth instance)
- Add the Tailscale ACL so my girlfriend can only reach the Minecraft port
