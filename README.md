# Headend M3U Gateway

An on-premise IPTV gateway that ingests commercial IP headend streams (coaxial/QAM or HDMI converted via **Blonder Tongue**, **Contemporary Research**, **Exterity**, or equivalent IP encoders) and serves standard **M3U playlists** backed by **HLS (`.m3u8`)** and **HTTP Unicast MPEG-TS** streams.

This solves the two biggest headaches with commercial headends on office/facility networks:
1. **Multicast over Wi-Fi & Smart TVs:** Raw UDP/RTP multicast (`239.x.x.x`) floods Wi-Fi networks and is unsupported on Roku, Apple TV, and most Smart TVs. This gateway converts each channel once and fans it out over standard HTTP unicast / HLS.
2. **Codec Compatibility (MPEG-2 / AC-3):** Many QAM-to-IP headends pass through broadcast MPEG-2 video and AC-3 audio, which Apple TV, Roku, and browsers reject. Each channel can run in ultra-low-CPU **Remux (copy)** mode or one-click **H.264 + AAC Transcode** (with optional `yadif` deinterlacing).

---

## Quick Start (Docker — Recommended)

```bash
docker compose up -d --build
```

Open the admin dashboard at `http://<server-ip>:8888`.

> **Multicast Note:** `docker-compose.yml` uses `network_mode: host` on Linux so FFmpeg can join LAN IGMP multicast groups directly. If your server has two NICs (one on the headend VLAN and one on the corporate LAN), open **Settings** in the web UI and set **Multicast NIC IP (`localaddr`)** to the headend NIC's IP address.

### Local Development (without Docker)

Requires **Node.js 20+** and **FFmpeg / FFprobe** on your `PATH`.

```bash
npm install
npm run dev
```

- Web UI (Vite dev server): `http://localhost:5173`
- Backend API & Streams: `http://localhost:8888`

---

## Connecting TVs & Media Players

Copy the playlist URL from the top of the dashboard into your player app:

| Device | Recommended App(s) | Playlist URL |
|---|---|---|
| **Apple TV / iPad / iPhone** | UHF, IPTVX, VLC, Channels | `http://<server-ip>:8888/playlist.m3u?format=hls` |
| **Roku** | IPTV Smarters, M3U Playlist Player | `http://<server-ip>:8888/playlist.m3u?format=hls` |
| **Android TV / Google TV / Fire TV** | TiviMate, Televizo, Kodi, VLC | `http://<server-ip>:8888/playlist.m3u?format=ts` (or `hls`) |
| **Smart TVs (LG / Samsung)** | Smart IPTV, SS IPTV, IPTV Smarters | `http://<server-ip>:8888/playlist.m3u?format=hls` |
| **Plex / Jellyfin / Emby** | Built-in Live TV Tuner (HDHomeRun) | `http://<server-ip>:8888/hdhr` |

### Group-Filtered Playlists
Want lobby TVs to only see News & Corporate channels? Append `&group=Lobby`:
```
http://<server-ip>:8888/playlist.m3u?format=hls&group=Lobby
```

---

## Testing Before Headend Hardware Arrives

Click **Add Test Pattern** in the dashboard to add a built-in 720p SMPTE Color Bars + 440Hz tone channel (`testsrc://smptebars`). You can immediately preview it in the browser and verify your Apple TV, Roku, and Android TV players end-to-end.

---

## Key Features

- **Universal Input Support:** Multicast/Unicast UDP (`udp://@239.x.x.x:5000`), RTP (`rtp://`), RTSP (`rtsp://` over TCP), HTTP MPEG-TS, and HLS.
- **Dual Output Engine:** Both HLS (`.m3u8` + rolling RAM segments) and shared HTTP Unicast MPEG-TS fan-out (multiple TVs watching the same channel share a single FFmpeg worker).
- **On-Demand & 24/7 Modes:** Channels spin up automatically when a TV tunes in and spin down after idle timeout, or can be pinned **Always-On** for instant channel zapping.
- **Built-in FFprobe Analyzer:** Click the pulse icon on any channel to inspect its video/audio codec and get a one-click recommendation for Remux vs. H.264/AAC Transcode.
- **Bulk M3U / CSV Importer:** Paste an M3U playlist exported directly from a Blonder Tongue, Exterity, or Contemporary Research headend.
- **XMLTV EPG & HDHomeRun Emulation:** Serves `/epg.xml` and `/hdhr/discover.json` + `/hdhr/lineup.json`.
