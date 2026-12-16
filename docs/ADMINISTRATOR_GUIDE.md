# Headend M3U Gateway — Administrator Guide

## 1. Architecture Summary

Headend M3U Gateway acts as a local HTTP streaming proxy and remux/transcode gateway between commercial IP headend encoders and facility TVs/streaming devices:

```text
[Headend Encoder / Gateway]
   UDP/RTP Multicast (239.x.x.x) / RTSP / HTTP
                      |
                      v
          [Headend M3U Gateway]
     (Single FFmpeg worker per channel)
         /                        \
        v                          v
  HLS (.m3u8 + .ts)       HTTP Unicast MPEG-TS
  (RAM tmpfs buffer)      (Shared fan-out stream)
        |                          |
        v                          v
 Apple TV / Roku /         Android TV / TiviMate /
 Smart TVs / Wi-Fi         VLC / Kodi / Plex
```

Key operational behaviors:
- **Single-Pull Fan-Out:** Multiple viewers watching the same channel share one FFmpeg process pulling from the headend, preventing duplicate network or encoder load.
- **On-Demand Lifecycle:** By default, a channel starts when the first viewer tunes in and automatically stops after the configured **Idle Timeout** (default `60` seconds).
- **24/7 Always-On Mode:** Channels marked **Always-On** remain running continuously for instant channel zapping.
- **RAM-Backed HLS Segments:** Rolling `.ts` segments are stored in `/tmp/headend-hls` (mounted as `tmpfs` in Docker) to avoid SSD wear.

---

## 2. Managing Channels

### Adding a Single Channel
1. Open the dashboard at `http://<SERVER_IP>:8888`.
2. Click **Add Channel**.
3. Complete the channel fields:
   - **Channel #:** Logical channel number (`tvg-chno`) displayed in M3U players.
   - **Channel Name:** Display name (e.g., `ESPN HD`, `Local CBS`).
   - **Group:** Category used by TV players and for group-filtered playlists (e.g., `News`, `Sports`, `Lobby`).
   - **Headend Input Stream URL:** Examples:
     - Multicast UDP: `udp://@239.10.1.1:5000`
     - Multicast RTP: `rtp://@239.10.1.2:5004`
     - RTSP: `rtsp://10.10.20.10/stream1`
     - HTTP MPEG-TS / HLS: `http://10.10.20.10/live/ch1.ts`
   - **Source Protocol:** Leave on **Auto-detect** unless overriding protocol behavior.
   - **Codec / Transcode Profile:** See Section 3.
   - **Enabled in M3U:** Uncheck to hide a channel from playlists without deleting it.
   - **Always-On:** Enable for high-traffic or lobby channels requiring instant tuning.
   - **Deinterlace (`yadif`):** Enable for interlaced `1080i` or `480i` broadcast sources when transcoding.

### Bulk Importing Channels (M3U or CSV)
If your Blonder Tongue, Exterity, or Contemporary Research headend exports an M3U lineup or spreadsheet:
1. Click **Bulk Import M3U/CSV**.
2. Paste either an M3U playlist (`#EXTM3U` / `#EXTINF`) or CSV text:
   ```csv
   number,name,group,sourceUrl,profile
   2,CBS 2 HD,Local,udp://@239.10.1.2:5000,remux
   101,CNN HD,News,udp://@239.10.1.101:5000,transcode-h264
   102,ESPN HD,Sports,udp://@239.10.1.102:5000,remux
   ```
3. Click **Parse & Preview** to verify the detected channels, then click **Import Channels**.

---

## 3. Codec Profiles and FFprobe Analysis

Different commercial headends output different codecs. Many QAM-to-IP gateways pass through native cable **MPEG-2** video and **AC-3 (Dolby Digital)** audio, which Apple TV, Roku, and web browsers cannot decode natively in HLS.

### Using the Built-In FFprobe Analyzer
1. Click the **Probe** (pulse) icon on any channel row.
2. The server runs `ffprobe` against the source stream and displays:
   - Detected video codec, audio codec, resolution, interlacing, and bitrate.
   - An automatic recommendation (**Remux** vs. **H.264/AAC Transcode** + **Deinterlace**).
3. If a change is recommended, click **Apply** to update the channel immediately.

### Profile Reference
| Profile | Behavior | Best Used For |
|---|---|---|
| **Remux (Copy)** | Copies video/audio bitstreams directly (`-c copy`). Lowest CPU usage. | Headends already encoding H.264 video + AAC audio. |
| **Transcode H.264 + AAC** | Encodes to H.264 (`libx264`, Main 4.1, `yuv420p`) + stereo AAC 128k. | MPEG-2 or AC-3 broadcast feeds; guarantees Apple TV, Roku, Smart TV, and browser compatibility. |
| **Transcode 720p @ 3.5 Mbps** | Scales to 720p H.264 capped at 3.5–4.0 Mbps + stereo AAC 128k. | Bandwidth-constrained Wi-Fi networks or lobby signage displays. |

---

## 4. Playlist Distribution and Group Filtering

The gateway dynamically generates playlists from all enabled channels:

- **HLS M3U (Recommended for Apple TV, Roku, Smart TVs, Wi-Fi):**
  `http://<SERVER_IP>:8888/playlist.m3u?format=hls`
- **HTTP Unicast MPEG-TS M3U (Lowest latency for Android TV / TiviMate / VLC):**
  `http://<SERVER_IP>:8888/playlist.m3u?format=ts`
- **Group-Filtered Playlist (e.g., Lobby TVs only):**
  `http://<SERVER_IP>:8888/playlist.m3u?format=hls&group=Lobby`
- **XMLTV Guide Stub:**
  `http://<SERVER_IP>:8888/epg.xml`
- **HDHomeRun Tuner Emulation (Plex / Jellyfin / Emby / Channels DVR):**
  `http://<SERVER_IP>:8888/hdhr`

---

## 5. Gateway Settings Reference

Click **Settings** in the top bar to configure global parameters:

- **Server / Headend Name:** Shown in the dashboard header, XMLTV metadata, and HDHomeRun discovery.
- **Public Base URL:** Optional override (e.g., `http://10.0.1.50:8888` or `https://tv.internal.local`). Leave blank to auto-detect from incoming HTTP requests.
- **Multicast NIC IP Address (`localaddr`):** Required on dual-NIC servers so FFmpeg joins IGMP multicast groups on the headend VLAN interface rather than the default route interface.
- **Idle Timeout (sec):** Seconds after the last viewer disconnects before an on-demand FFmpeg worker is terminated (minimum `10`, default `60`).
- **HLS Segment Duration (sec):** Length of each `.ts` segment (default `2` seconds). Lower values reduce latency; `2–4` seconds is recommended for stability.
- **HLS Window (# segments):** Number of rolling segments kept in the live playlist (default `6`).

---

## 6. Backup and Restore

All gateway settings and channel definitions are stored in a single human-readable JSON file:

```text
./data/channels.json
```

- **Backup:** Copy `./data/channels.json` to your backup storage.
- **Restore:** Stop the container (`docker compose down`), replace `./data/channels.json`, and restart (`docker compose up -d`).

---

## 7. REST API Summary

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/health` | Server uptime, FFmpeg/FFprobe availability, active streams, viewer count |
| `GET` | `/api/channels` | List all channels and live runtime statuses |
| `POST` | `/api/channels` | Create a new channel |
| `PUT` | `/api/channels/:id` | Update a channel (restarts worker if stream config changed) |
| `DELETE` | `/api/channels/:id` | Stop worker and delete channel |
| `POST` | `/api/channels/:id/probe` | Run FFprobe on a channel's source URL |
| `POST` | `/api/channels/:id/start` | Manually start HLS worker |
| `POST` | `/api/channels/:id/stop` | Manually stop active workers |
| `POST` | `/api/channels/import` | Bulk import channels from M3U or CSV text |
| `GET` / `PUT` | `/api/settings` | Read or update global gateway settings |

---

## 8. Troubleshooting

| Symptom | Likely Cause | Resolution |
|---|---|---|
| Channel stays in `STARTING` then `ERROR` (timeout) | Multicast packets not reaching server | Verify `network_mode: host`, check switch IGMP snooping/querier, and set **Multicast NIC IP** in Settings if dual-homed. |
| Browser or Apple TV shows black screen or no audio | Source uses MPEG-2 video or AC-3 audio in Remux mode | Run **Probe** on the channel and switch profile to **Transcode H.264 + AAC**. |
| Interlacing comb lines on fast motion | 1080i/480i broadcast feed | Enable **Deinterlace (`yadif`)** on the channel (requires a Transcode profile). |
| High CPU usage | Too many simultaneous software-transcoded channels | Switch H.264/AAC sources back to **Remux (Copy)**, disable **Always-On** for low-traffic channels, or use **720p** profile. |
| M3U links show wrong IP/hostname | Reverse proxy or multi-NIC server | Set **Public Base URL** explicitly in **Settings**. |
