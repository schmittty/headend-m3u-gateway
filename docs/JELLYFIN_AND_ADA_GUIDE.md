# Enterprise Streaming Stack: Comcast Q2IP + HDHomeRun OTA + Jellyfin + ADA Compliance

This guide covers deploying the full **Tier 2** architecture:
- **`headend-m3u-gateway`** as the broadcast ingest, codec normalization, ADA compliance, fan-out, and Zabbix 8.0 monitoring layer.
- **Stock Jellyfin Server** (zero fork, full security updates) for Live TV Guide + VOD libraries (Meetings, Trainings, Media Group content) across **LG webOS, Samsung Tizen, Fire TV, Android TV, Roku, and Apple TV**.
- **Branded WCAG 2.1 AA `/watch` Web Portal** hosted directly on `headend-m3u-gateway` for employee desktops, conference rooms, kiosks, and TV browsers.

---

## 1. Deploy Gateway + Stock Jellyfin Stack

To run **both** `headend-m3u-gateway` (port `8888`) and stock **Jellyfin** (port `8096`) on the same Linux Docker host:

```bash
cd ~/headend-m3u-gateway
mkdir -p vod-media/Meetings vod-media/Trainings vod-media/MediaGroup
docker compose -f ~/headend-m3u-gateway/docker-compose.yml --profile jellyfin up -d --build
```

- Gateway Admin Console: `http://<server-ip>:8888`
- Branded WCAG 2.1 AA Viewer Portal: `http://<server-ip>:8888/watch` (or `http://m3u.pbcgov.org/watch`)
- Jellyfin Server: `http://<server-ip>:8096`

---

## 2. Ingest Comcast Q2IP + HDHomeRun OTA into `headend-m3u-gateway`

1. **Comcast Q2IP Multicast Streams:** Add via **Channels → Add channel** or **Import M3U / CSV**. Use **Transcode H.264 + AAC** for MPEG-2/AC-3 channels so Jellyfin can Direct Play without re-transcoding.
2. **HDHomeRun OTA Tuners:** Click **Channels → Import HDHomeRun OTA**, enter your HDHomeRun IP (e.g. `192.168.x.x`), click **Scan Tuner**, and import your OTA channels.
   - The gateway automatically selects **H.264 + AAC + Deinterlace (`yadif`)** and enables **Closed Captions (`-a53cc 1`) + Live WebVTT extraction + Audio Description (AD/SAP)**.
   - Because `headend-m3u-gateway` performs 1-to-many fan-out, 50 TVs watching an OTA channel only consume **1 HDHomeRun tuner**.

---

## 3. Connect Stock Jellyfin to `headend-m3u-gateway` (ADA-Safe Live TV)

1. Open Jellyfin (`http://<server-ip>:8096`) → **Dashboard → Live TV → Tuner Devices → + Add**:
   - **Recommended:** Choose **M3U Tuner** and enter:
     - `http://127.0.0.1:8888/playlist.m3u?format=hls` (carries RFC 8216 **WebVTT + CEA-608/708** captions AND selectable **Audio Description** tracks), **OR**
     - Choose **HDHomeRun** and enter `http://127.0.0.1:8888/hdhr` (low-latency MPEG-TS with all audio/subtitle PIDs).
2. Add **TV Guide Data Providers → XMLTV**:
   - Point to `http://127.0.0.1:8888/epg.xml` (or your Schedules Direct / Gracenote XMLTV provider).
3. **Important ADA Setting in Jellyfin:**
   - Under **Dashboard → Playback → Transcoding**, avoid forcing VAAPI hardware transcoding on Live TV streams — because `headend-m3u-gateway` already normalizes Q2IP and HDHomeRun OTA into H.264 + AAC, Jellyfin **Direct Streams** the video untouched so CEA-608/708 captions are never stripped.

---

## 4. Connect Jellyfin Back to `headend-m3u-gateway` (Unified `/watch` VOD)

1. In Jellyfin: **Dashboard → API Keys → +** → Create key named `Headend Gateway Portal`.
2. In `headend-m3u-gateway`: **System → Jellyfin & Branded Portal (`/watch`)**:
   - Enter **Jellyfin Server URL**: `http://127.0.0.1:8096`
   - Paste the **Jellyfin API Key** (stored encrypted with AES-256-GCM)
   - Click **Test Connection** to verify and auto-detect your Jellyfin User ID & VOD libraries (`Meetings`, `Trainings`, `MediaGroup`).
   - Save settings — your VOD libraries immediately appear inside `/watch` alongside Live TV!

---

## 5. Brand Jellyfin Across Smart TVs & Streaming Devices

- **Web, LG webOS, Samsung Tizen 6+, Desktop:**
  1. In `headend-m3u-gateway` → **System → Jellyfin & Branded Portal**, copy the generated **Custom Branding CSS** (or fetch `http://m3u.pbcgov.org/branding/jellyfin-custom.css`).
  2. Paste into **Jellyfin Dashboard → General → Custom CSS** and click **Save**.
  3. This automatically applies your uploaded organization logo, accent color, dark background, WCAG 2.1 AA TV-remote focus rings, and high-contrast caption styling.
- **Fire TV, Android TV, Roku, Apple TV (Native Clients):**
  - Native clients do not load server CSS, so configure **Jellyfin Dashboard → General → Server Name**, **Login Disclaimer**, and custom library cover art + channel logos so every TV screen clearly reflects your organization's identity.

---

## 6. Zero-Login Access for 6,000+ Internal Employees (No Per-User Passwords)

On an internal corporate or county network, requiring 6,000+ employees to sign in on TVs and browsers creates unnecessary friction. This stack keeps **viewing completely password-free** while keeping **administration locked down**:

### A. Branded `/watch` Web Portal (Zero Login Out of the Box)
- Point employees, conference-room PCs, and digital signage straight to **`http://m3u.pbcgov.org/watch`**.
- **No sign-in prompt** — Live TV and On-Demand libraries (Meetings, Trainings, Media Group) load immediately with full WCAG 2.1 AA captions & Audio Description controls.
- The gateway proxies Jellyfin VOD streams and captions server-side using an encrypted API key, so no credentials or API keys are ever exposed to employee browsers.

### B. Stock Jellyfin on Smart TVs, Fire TV, Roku & Apple TV (One-Click Shared Viewer)
1. In Jellyfin: **Dashboard → Users → + Add User**:
   - Name: `Employee TV` (or `PBC Viewer`)
   - Password: **leave blank** (empty password)
   - Permissions: **Uncheck** *Allow this user to manage the server*, *Allow media deletion*, and *Allow password/profile changes*. Enable only **Live TV** and your VOD libraries (`Meetings`, `Trainings`, `MediaGroup`).
2. Under the user's **Profile** settings, ensure **"Hide this user from login screens"** is **unchecked**.
3. On any Smart TV, Fire TV, Roku, or Apple TV, open the free Jellyfin app, enter the server URL once, and tap **Employee TV** — zero password entry, zero per-employee onboarding, and the TV stays signed in automatically across reboots.

### C. Optional: Active Directory (LDAP) for IT & Media Administrators Only
- Keep admin management tied to AD by installing **Dashboard → Plugins → Catalog → Authentication → LDAP-Auth** in Jellyfin and restricting the LDAP filter to your IT/Media Admins group (e.g. `(memberOf=CN=Media-Admins,OU=Groups,DC=pbcgov,DC=org)`), matching `headend-m3u-gateway` (**People → Active Directory**).

---

## 7. VOD ADA Compliance Intake Pipeline (Meetings, Trainings, Media Group)

Every recorded video published to Jellyfin and `/watch` should have a standard WebVTT sidecar (`<filename>.en.sdh.vtt`) and preserve any Audio Description track (`visual_impaired`).

### Option A — Automated CLI / Cron Intake Script
```bash
./scripts/vod-ada-intake.sh /mnt/incoming/Meetings ./vod-media/Meetings --strict
```
- Remuxes or normalizes video/audio to Direct-Play H.264/AAC MP4 (`+faststart`, `-a53cc 1`, all audio/AD tracks kept).
- Extracts embedded subtitles or CEA-608/708 broadcast closed captions to `<name>.en.sdh.vtt` (or converts an existing `.srt`).
- With `--strict`, exits non-zero if any video is missing captions so non-compliant files are caught before publishing.

### Option B — Built-in Gateway Admin Console (**VOD & ADA**)
- Open **VOD & ADA** in `headend-m3u-gateway` to audit all videos in `./vod-media`, see live ADA compliance coverage %, **Extract WebVTT** in 1 click from broadcast recordings, or **Upload `.vtt`/`.srt`** caption files directly from your browser.
