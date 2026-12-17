# PBC IP Headend & Media Streaming Platform — Administrator Guide

This guide covers day-to-day administration of **`headend-m3u-gateway`**, **Comcast Q2IP & HDHomeRun OTA** channel management, **complete Stock Jellyfin configuration for client presentation**, **end-to-end ADA compliance (Live TV + VOD)**, **Active Directory RBAC**, and **Zabbix 8.0 / Executive Dashboard monitoring**.

---

## 1. Architecture & Why Both Components Work Together

This platform uses a **2-tier layered architecture** (zero Jellyfin server forks):

1. **`headend-m3u-gateway` (Broadcast Edge, ADA & Ops Layer — Port `8888`)**
   - Ingests **Comcast Q2IP** multicast streams (`udp://@239.x.x.x`) and **HDHomeRun OTA** tuners into one unified lineup.
   - Performs **1-to-many fan-out** (100 TVs watching one channel consume only **1** FFmpeg worker / **1** HDHomeRun tuner / **1** Q2IP pull).
   - Normalizes MPEG-2 / AC-3 broadcast feeds into **H.264 + AAC** while preserving **ATSC A/53 CEA-608/708 Closed Captions (`-a53cc 1`)**, generating **Live HLS WebVTT captions (`subs.m3u8`)**, and preserving **Audio Description (`AD / SAP`)** tracks.
   - Hosts the **zero-login WCAG 2.1 AA `/watch` web portal** for employee browsers, kiosks, and conference rooms.
   - Provides **VOD ADA Compliance auditing**, **Active Directory RBAC**, **Executive Metrics API**, and **Zabbix 8.0 monitoring**.

2. **Stock Jellyfin Server (Smart TV Experience & VOD Layer — Port `8096`)**
   - Provides free, official apps across **LG webOS, Samsung Tizen 6+, Fire TV, Android TV/Google TV, Roku, Apple TV (Swiftfin), and Desktop**.
   - Delivers Live TV program guides, DVR, and organized VOD libraries (**Meetings**, **Trainings**, **Media Group**).
   - Because `headend-m3u-gateway` delivers pre-normalized H.264/AAC streams, Jellyfin **Direct Streams** Live TV without hardware-transcoding (preventing Jellyfin's known VAAPI/QSV bug that strips US broadcast CEA-608/708 captions).

---

## 2. Gateway Console Administration (`http://m3u.pbcgov.org`)

### 2.1 Authentication, Roles & Active Directory (Admin Only)
Client viewing on `/watch` and Jellyfin is **zero-login** for 6,000+ employees, while the Gateway Admin Console (`/`) is strictly protected by RBAC:

| Role | Permissions |
| :--- | :--- |
| **Admin** | Full access: System settings, Branding/Logo, Active Directory, Users/Roles, Jellyfin integration, Metrics API keys, CORS, Channels, VOD ADA |
| **Operator** | Channel CRUD, HDHomeRun OTA import, Start/Stop/Probe streams, VOD ADA caption extraction & uploads |
| **Viewer** | Read-only access to Home dashboard, Channels, VOD ADA audit status, Playlists, Activity log, and System diagnostics |

**First-Run Security:**
1. Sign in at `http://m3u.pbcgov.org` with default credentials `admin` / `admin`.
2. Complete the forced password change immediately.
3. Under **People → Local Users**, add backup local accounts as needed.
4. Under **People → Active Directory (LDAP / LDAPS)**:
   - Enable Active Directory and enter your domain controller (`ldaps://dc01.pbcgov.org:636` or `ldap://...` with StartTLS).
   - Configure **Base DN** (e.g. `DC=pbcgov,DC=org`), read-only **Bind DN & Password** (stored encrypted with AES-256-GCM), and map AD Security Groups to `Admin`, `Operator`, and `Viewer` roles.
   - Leave **Allow local admin fallback** enabled so local emergency sign-in always works if AD is unreachable.
   - Click **Test Connection** (optionally enter a test username to verify group-to-role resolution) and **Save**.

### 2.2 Organization Branding, Logo & `/watch` Portal Settings
Under **System → Branding & Sign-in Screen** and **Branded Viewer Portal (`/watch`)**:
1. **Application Logo:** Click **Upload logo** (square transparent PNG or SVG recommended, up to 2 MB). This logo automatically updates:
   - Gateway sign-in page and sidebar
   - Zero-login `/watch` portal header
   - Generated Jellyfin Custom Branding CSS (`/branding/jellyfin-custom.css`)
2. **Application Title & Portal Display Title:** Set to your organization brand (e.g., `PBC TV & Media` or `PBC IP Headend`).
3. **Brand Accent Color:** Pick your official county/corporate hex color (e.g., `#0f7f72` or `#00529b`). This drives buttons/highlights in **both** `/watch` and the generated Jellyfin Custom CSS.
4. **Shared VOD Media Directory:** Set to `/app/vod-media` (mounted to `./vod-media` on the host and shared read-only with Jellyfin at `/media/vod`).
5. **ADA Accessibility Statement:** Customize with your organization's ADA coordinator email/phone — displayed in the `/watch` portal's **ADA** dialog.
6. Click **Save system settings**.

---

## 3. Managing Live TV Channels (Comcast Q2IP + HDHomeRun OTA)

### 3.1 Ingesting Comcast Q2IP Streams
1. Go to **Channels → Add channel** (single) or **Import M3U / CSV** (bulk).
2. Enter the Q2IP multicast or unicast source URL (e.g., `udp://@239.10.1.20:5000` or `rtp://@239.10.1.20:5004`).
3. Click the **Probe** icon on any channel row to run FFprobe:
   - Inspects video codec, audio codec, interlacing (`1080i`/`480i`), **CEA-608/708 Closed Captions**, and **all Audio / Audio Description tracks**.
   - Click **Apply Recommended Profile** if the source is MPEG-2 or AC-3 (switches to **Transcode H.264 + AAC** + **Deinterlace (`yadif`)** so Apple TV, Roku, Web, and Jellyfin Direct Play cleanly).

### 3.2 Discovering & Importing HDHomeRun OTA Tuners
1. Go to **Channels → Import HDHomeRun OTA**.
2. Enter the LAN IP address or hostname of your SiliconDust HDHomeRun tuner (e.g., `192.168.10.50`) and set the group name (default: `OTA (HDHomeRun)`).
3. Click **Scan Tuner**. The gateway queries `/discover.json` and `/lineup.json` and displays:
   - Device model, firmware, and physical tuner count
   - All discovered channels with video/audio codec badges (`MPEG2/AC3`), HD badges, DRM lock warnings, and duplicate detection
4. Keep **Hide DRM channels** and **Hide already imported** checked, and leave **Profile** on **Auto (H.264/AAC for MPEG-2 OTA)**.
5. Select your desired local OTA channels and click **Import OTA Channels**.
   - All imported OTA channels automatically enable **Closed Captions (`-a53cc 1`)**, **Live HLS WebVTT extraction**, and **Audio Description (AD/SAP)**.

### 3.3 Per-Channel ADA Compliance Controls
When adding or editing any channel (**Channels → Edit**):
- **Pass through Closed Captions (CEA-608/708 A/53 & Subtitle PIDs):** Keep **ON** (enforces `-a53cc 1` during H.264 transcoding and `-c:s copy` on MPEG-TS).
- **Extract Live HLS WebVTT Captions:** Keep **ON** (extracts rolling `subs.m3u8` + `sub_*.vtt` synced via `X-TIMESTAMP-MAP` from RAM `.ts` segments with zero extra tuners/bandwidth — guarantees a CC toggle on Jellyfin Web, Apple TV, Roku, and `/watch`).
- **Pass through Audio Description & Secondary Audio (AD / SAP):** Keep **ON** (splits multi-audio HLS with `CHARACTERISTICS="public.accessibility.describes-video"` and preserves all audio PIDs in MPEG-TS).
- **Audio Description Track Mapping:** Leave on **Auto-detect from MPEG-TS descriptor**, or force a specific track index (e.g., Track #2) if an encoder omits the `visual_impaired` metadata flag.

### 3.4 Codec Profiles & Always-On Strategy
| Profile | Best Used For |
| :--- | :--- |
| **Remux (Copy)** | Sources already encoded as H.264 + AAC (minimal CPU) |
| **Transcode H.264 + AAC** | Comcast Q2IP MPEG-2/AC-3 and HDHomeRun OTA feeds; ensures Jellyfin Direct Play & universal TV compatibility |
| **Transcode 720p @ 3.5 Mbps** | High-viewer-count channels (e.g. Channel 20 PBC TV, Emergency Operations) to conserve corporate Wi-Fi/LAN bandwidth |

- Enable **Always-On** on your top 3–5 high-visibility channels (such as PBC Channel 20, local news, weather) for instant channel switching during presentations and daily viewing; leave lower-traffic channels on-demand (auto-stops after 60s idle).

---

## 4. Complete Stock Jellyfin Setup for Client Presentation

Follow this section step-by-step to configure stock Jellyfin (`http://<SERVER_IP>:8096` or `http://tv.pbcgov.org`) so it delivers a polished, branded, ADA-compliant, zero-password experience across **LG webOS, Samsung Tizen, Fire TV, Android TV, Roku, and Apple TV**.

### 4.1 Initial Setup Wizard (First Boot)
1. Open **`http://151.132.110.113:8096`** in a browser.
2. **Display Language:** `English (United States)` → **Next**.
3. **Create Administrator Account:** Enter an IT admin username (e.g. `jfadmin`) and a strong password → **Next**. *(Do NOT use this account on TVs — you will create a passwordless `Employee TV` account in Section 4.4.)*
4. **Media Libraries:** Click **Next** to skip for now (we will configure internal VOD libraries cleanly with internet scrapers disabled in Section 4.2).
5. **Preferred Metadata Language:** `English` / `United States` → **Next**.
6. **Remote Access:** Check **Allow remote connections to this server** (required for LAN/VLAN access across corporate subnets), **uncheck** *Enable automatic port mapping (UPnP)* → **Next** → **Finish**.
7. Sign in with your `jfadmin` admin account and click the **top-left menu (☰) → Administration → Dashboard**.

---

### 4.2 Configuring VOD Libraries (Meetings, Trainings & Media Group)

> **Critical Enterprise Tip:** Disable public internet metadata downloaders (TMDB, OMDB) on internal corporate libraries! Otherwise Jellyfin will mistakenly match `Board_Meeting_2026_12_17.mp4` to a random Hollywood movie poster and synopsis.

Repeat these steps for each folder mounted inside the Jellyfin container (`/media/vod/Meetings`, `/media/vod/Trainings`, `/media/vod/MediaGroup`):

1. Go to **Dashboard → Libraries → + Add Media Library**.
2. Configure:
   - **Content type:** Choose **`Movies`** (best card layout on TVs) or **`Home videos and photos`** (cleanest for raw recordings without movie metadata).
   - **Display name:** e.g. `Public Meetings`, `Employee Trainings`, or `PBC Media Productions`.
   - **Folders → +:** Select `/media/vod/Meetings` (or `/media/vod/Trainings`, `/media/vod/MediaGroup`).
3. Scroll down and **UNCHECK** all internet metadata scrapers:
   - Uncheck **TheMovieDb**, **The Open Movie Database**, **Screen Grabber** *(optional — KEEP **Screen Grabber** checked so Jellyfin auto-generates real video thumbnails from each recording!)*.
   - Check **Save artwork into media folders** if you want custom posters stored alongside files.
4. Click **OK**.
5. **Upload Branded Library Cover Art (Important for Fire TV, Roku & Apple TV!):**
   - Click the **`⋮` (three dots)** on each library card → **Edit Images** → **`+`** → Upload a crisp **16:9 PNG banner** (`1280×720`) with your organization colors, logo, and clear large title text (e.g., *Public Meetings*, *Employee Trainings*, *PBC Media*).
   - Native TV apps (Fire TV, Roku, Apple TV) display these library banners front-and-center on the home screen!

---

### 4.3 Connecting Live TV from `headend-m3u-gateway` (ADA-Safe Setup)

1. Go to **Dashboard → Live TV → Tuner Devices → + Add**.
2. Configure the Tuner:
   - **Tuner Type:** Select **`M3U Tuner`** *(Recommended — preserves RFC 8216 Live WebVTT + CEA-608/708 captions AND selectable Audio Description tracks)*.
   - **File or URL:**
     ```text
     http://127.0.0.1:8888/playlist.m3u?format=hls
     ```
     *(Alternative: To use HDHomeRun MPEG-TS emulation instead, pick Tuner Type **`HDHomeRun`** and enter `http://127.0.0.1:8888/hdhr`.)*
   - **Simultaneous stream limit:** Set to **`0`** (unlimited — `headend-m3u-gateway` handles fan-out safely so 100 TVs only pull 1 source stream).
   - **Auto-loop live streams:** Leave unchecked.
   - Click **Save**.
3. Configure the **TV Guide Data Provider (EPG)**:
   - Under **Dashboard → Live TV → TV Guide Data Providers → + Add**, choose **`XMLTV`**.
   - **File or URL:**
     ```text
     http://127.0.0.1:8888/epg.xml
     ```
     *(Or enter your Schedules Direct / Gracenote XMLTV feed URL if you want full 14-day program descriptions and titles on cable/OTA channels.)*
   - Click **Save**, then click **Refresh Guide Data** and wait for it to reach 100%.
4. **Verify Channel Numbers & Logos:**
   - Go to **Dashboard → Live TV → Channels** to confirm all Comcast Q2IP and HDHomeRun OTA channels appear with correct channel numbers and logos.
   - *(Tip: Add square PNG `Logo URL`s on each channel inside `headend-m3u-gateway` → **Channels → Edit**, then refresh Guide Data in Jellyfin so every TV guide row shows crisp network logos!)*

#### CRITICAL: ADA-Safe Transcoding Settings in Jellyfin
To prevent Jellyfin from stripping US broadcast CEA-608/708 Closed Captions during Live TV playback:
1. Go to **Dashboard → Playback → Transcoding**.
2. Set **Hardware acceleration** to **`None`** *(or if GPU acceleration is enabled for VOD, ensure all Live TV channels in `headend-m3u-gateway` use **H.264 + AAC** so Jellyfin Direct Streams Live TV untouched without invoking VAAPI/QSV)*.
3. Under **Dashboard → Playback → Streaming**, leave **Internet streaming bitrate limit** blank (unlimited on internal LAN) so TVs never force unnecessary downscale transcodes.
4. Ensure **Allow subtitle extraction on the fly** is **checked** (for embedded VOD subtitles), while continuing to provide `.en.sdh.vtt` sidecar files via the VOD ADA pipeline for instant zero-CPU loading.

---

### 4.4 Zero-Login Client Access for 6,000+ Employees (`Employee TV` Profile)

To eliminate login passwords and per-employee account management across 6,000+ staff and hundreds of lobby/conference room TVs:

1. Go to **Dashboard → Users → + Add User**.
2. Configure the shared viewer profile:
   - **Name:** `Employee TV` *(or `PBC Viewer`)*
   - **Password:** **Leave completely blank**
   - **Library Access:** Check **Live TV** and your VOD libraries (`Public Meetings`, `Employee Trainings`, `PBC Media Productions`).
   - Click **Save**.
3. Open the newly created **`Employee TV`** user → **Profile** tab:
   - **UNCHECK** *Hide this user from login screens* (so every TV app shows a single `Employee TV` icon to tap — zero typing!).
   - Click **Save** and optionally upload your organization's square logo as the `Employee TV` avatar image!
4. Switch to the **Access** / **Permissions** tabs for `Employee TV` and tighten restrictions so no employee can modify the server:
   - **UNCHECK** *Allow this user to manage the server*
   - **UNCHECK** *Allow media deletion from all libraries*
   - **UNCHECK** *Allow remote control of other users*
   - **UNCHECK** *Allow remote control of shared devices*
   - **UNCHECK** *Allow this user to edit their profile / change password* (under **Profile** → **Enable user preference access** — uncheck after configuring defaults below if you want a locked kiosk layout!)
   - **CHECK** *Allow Live TV access*
   - **UNCHECK** *Allow Live TV recording management* (so viewers cannot fill disk space with ad-hoc DVR recordings)
   - Click **Save**.
5. **Clean Up the TV Home Screen Layout (Crucial for Client Presentations!):**
   - Temporarily sign in as `Employee TV` in a Private/Incognito browser window (`http://151.132.110.113:8096`).
   - Click the top-right user icon → **Home**:
     - **Home Section 1:** `Live TV` (or `My Media`)
     - **Home Section 2:** `My Media` (displays your branded `Public Meetings`, `Employee Trainings`, `PBC Media Productions`, and `Live TV` tiles)
     - **Home Section 3:** `Latest Media`
     - **Home Sections 4–7:** Set to **`None`** (removes *Continue Watching* and *Next Up*, which look messy on shared lobby/employee TVs!)
     - Click **Save**.
   - Click the top-right user icon → **Subtitles**:
     - Set **Preferred subtitle language:** `English`
     - Set **Subtitle mode:** `Smart` or `Always play subtitles` *(choose `Always play subtitles` if policy requires captions ON by default for ADA presentations!)*
     - Set **Subtitle styling:** Large white text on dark drop-shadow/box for high contrast.
     - Click **Save**.

> **Optional AD/LDAP for IT & Media Admins Only:** Install **Dashboard → Plugins → Catalog → Authentication → LDAP-Auth** and scope the LDAP user filter exclusively to your IT/Media Admins AD group (e.g. `(memberOf=CN=Media-Admins,OU=Groups,DC=pbcgov,DC=org)`). Employees continue using the passwordless `Employee TV` profile and `/watch` portal.

---

### 4.5 Client Presentation & Rebranding Across Every Smart TV Platform

Understand exactly what each TV platform inherits so there are zero surprises during executive demos:

| Platform / Client App | Inherits Jellyfin Custom CSS? | What Appears on Screen |
| :--- | :---: | :--- |
| **Web Browsers (Chrome, Edge, Safari)** | **Yes (Full)** | Custom PBC logo, accent color, dark theme, WCAG focus rings, caption styling |
| **LG Smart TVs (Official webOS App)** | **Yes (Full)** | Identical to branded WebUI + Custom CSS |
| **Samsung Smart TVs (Official Tizen 6+ App)** | **Yes (Full)** | Identical to branded WebUI + Custom CSS |
| **Desktop (Jellyfin Media Player)** | **Yes (Full)** | Identical to branded WebUI + Custom CSS |
| **Fire TV / Android TV / Google TV** | **No** *(Native Android UI)* | Custom **Server Name**, **Login Disclaimer**, **Employee TV avatar (PBC logo)**, **branded Library Cover Art**, **Channel Logos** |
| **Roku** | **No** *(Native BrightScript UI)* | Custom **Server Name**, **Login Disclaimer**, **Employee TV avatar**, **branded Library Cover Art**, **Channel Logos** |
| **Apple TV (Swiftfin)** | **No** *(Native SwiftUI)* | Custom **Server Name**, **Employee TV avatar**, **branded Library Cover Art**, **Channel Logos** |

#### Step-by-Step Jellyfin Branding Configuration (`Dashboard → General`)
1. Go to **Jellyfin Dashboard → General**:
   - **Server Name:** `PBC TV & Media` *(appears on every TV client, including Fire TV, Roku, and Apple TV)*.
   - **Quick Connect:** Optional (not needed when `Employee TV` has no password).
2. Go to **Jellyfin Dashboard → General → Branding**:
   - **Login disclaimer:**
     ```text
     Palm Beach County Internal Live TV & On-Demand Media.
     Select "Employee TV" to watch (no password required).
     Closed Captions (CC) and Audio Description (AD) supported per ADA / WCAG 2.1 AA.
     ```
   - **Custom CSS code:**
     1. Open **`headend-m3u-gateway` (`http://m3u.pbcgov.org`) → System → Stock Jellyfin Integration & Smart TV Branding CSS**.
     2. Click **Copy Custom CSS** (automatically includes your uploaded PBC logo URL, brand accent color, dark surface palette, yellow WCAG 2.1 AA TV-remote focus rings, and high-contrast `video::cue` caption styling).
     3. Paste directly into Jellyfin's **Custom CSS code** box.
     *(Alternatively, you can paste a single live line: `@import url("http://m3u.pbcgov.org/branding/jellyfin-custom.css");` so future logo/accent updates in the gateway automatically update Jellyfin!)*
   - **Enable Splashscreen:** Check **ON** and upload a 1920×1080 branded splash graphic under **Dashboard → General → Branding** (or Custom CSS).
   - Click **Save** and hard-refresh (`Ctrl+Shift+R`) to verify your logo and theme immediately.

---

### 4.6 Linking Stock Jellyfin Back to `headend-m3u-gateway` (Unified `/watch` Portal)

This surfaces all your Jellyfin VOD libraries (`Public Meetings`, `Employee Trainings`, `PBC Media Productions`) inside the zero-login `/watch` portal alongside Live TV:

1. In **Jellyfin**: Go to **Dashboard → API Keys → `+`** → Name: `Headend Gateway Portal` → Copy the generated API Key.
2. In **`headend-m3u-gateway` (`http://m3u.pbcgov.org`)**: Go to **System → Stock Jellyfin Integration & Smart TV Branding CSS**:
   - Check **Enable Jellyfin VOD integration in `/watch` portal**.
   - **Jellyfin Server URL (internal):** `http://127.0.0.1:8096`
   - **Jellyfin Public / TV URL:** `http://tv.pbcgov.org` *(or `http://151.132.110.113:8096` — shown to employees in the `/watch` Smart TV setup dialog)*.
   - **Jellyfin API Key:** Paste the key from Step 1 (stored AES-256-GCM encrypted).
   - Click **Test Connection** — confirm it reports **Connected**, auto-fills **Jellyfin Viewer User ID**, and lists your discovered VOD libraries.
   - Click **Save Jellyfin settings**.
3. Open **`http://m3u.pbcgov.org/watch`** → click **On-Demand Library** → verify your Jellyfin meetings, trainings, and videos load with thumbnails, **CC** / **AD** badges, and playable WebVTT captions!

---

### 4.7 Client Presentation / Executive Demo Checklist

Run through this 5-minute checklist before presenting to leadership or stakeholders:
- [ ] **Logo & Brand Accent:** Uploaded in Gateway **System → Branding** and visible in `/watch`, Gateway console, and Jellyfin Web/LG/Samsung.
- [ ] **Library Cover Art & Channel Logos:** Branded 16:9 banners uploaded to Jellyfin libraries (`Public Meetings`, `Employee Trainings`, `PBC Media Productions`) and network logos added to live channels.
- [ ] **Zero-Login Flow Verified:**
  - Browser opens `http://m3u.pbcgov.org/watch` straight into Live TV + On-Demand with **zero login**.
  - TV app (LG / Samsung / Fire TV / Roku / Apple TV) opens Jellyfin → taps **`Employee TV`** → **no password** → clean home screen (`Live TV` + 3 VOD libraries, no *Continue Watching* clutter).
- [ ] **ADA Demo Ready:**
  - Live channel playing with **Closed Captions (CC)** toggled ON (plus customizable caption size/color & WCAG High-Contrast mode in `/watch`).
  - **Audio Description (AD)** track switch demonstrated (either on an AD-enabled broadcast channel or the built-in SMPTE ADA test pattern).
  - Sample recorded **Board Meeting** or **Training** video in VOD with verified `.en.sdh.vtt` captions and downloadable `.vtt` transcript.
- [ ] **Operations & Executive Metrics Ready:** Open Gateway **Home** (live CPU/RAM/viewer/bandwidth charts), **VOD & ADA** (100% coverage badge), and **System → Executive Metrics API / Zabbix 8.0**.

---

## 5. End-to-End VOD ADA Compliance Pipeline

### 5.1 Admin Console Auditor (`VOD & ADA` Tab)
1. Drop recorded videos into `./vod-media/Meetings`, `./vod-media/Trainings`, or `./vod-media/MediaGroup`.
2. Open **VOD & ADA** in the Gateway Admin Console and click **Rescan VOD Library**.
3. Every video is classified into one of three ADA states:
   - **ADA Ready (Green):** Sidecar `.vtt` or `.srt` captions verified next to the file (works on every Jellyfin client & `/watch`).
   - **Extractable CC (Amber):** Embedded subtitle track or broadcast CEA-608/708 captions detected — click **Extract WebVTT** to generate `<filename>.en.sdh.vtt` in 1 click.
   - **Missing CC (Red):** No captions detected — click **Upload `.vtt` / `.srt`** to attach captions (SRT files are automatically converted to RFC-compliant `.en.sdh.vtt`).
4. Trigger **Jellyfin Dashboard → Libraries → Scan All Libraries** (or wait for Jellyfin's automatic library monitor) so newly captioned videos appear immediately across TVs.

### 5.2 Automated Batch / Cron Intake Script (`scripts/vod-ada-intake.sh`)
For automated processing of council chamber recordings, trainings, or media-group exports:

```bash
cd ~/headend-m3u-gateway
./scripts/vod-ada-intake.sh /mnt/incoming/Meetings ./vod-media/Meetings --strict
```

What it does automatically:
- Remuxes H.264/AAC or transcodes MPEG-2/MOV recordings to Direct-Play **H.264 + AAC MP4 (`+faststart`)** with **`-a53cc 1`** and **all audio tracks (including Audio Description / `visual_impaired`)** preserved.
- Extracts embedded subtitles or broadcast CEA-608/708 captions (via `ccextractor` if installed, or FFmpeg `subcc` fallback) into `<name>.en.sdh.vtt`, or converts any paired `.srt` file.
- With `--strict`, exits with code `2` and lists any asset missing captions so non-compliant videos are caught before publication.

---

## 6. Monitoring, Executive Metrics API, Zabbix 8.0 & IPTV CORS

### 6.1 Executive Dashboard & Prometheus API
Configure under **System → Executive Metrics API & Zabbix 8.0 Monitoring**:
- **Executive JSON Endpoint:** `GET /api/metrics/executive` — returns service health, live viewers, bandwidth Mbps, 24h/30d viewer-hours & data sent, host CPU/RAM/GPU load, AD security summary, **Live & VOD ADA compliance coverage %**, and per-channel telemetry.
- **Prometheus Endpoint:** `GET /api/metrics/prometheus`
- **Authentication:** Click **Generate API key** and pass via `X-API-Key: <key>` or `Authorization: Bearer <key>`.

### 6.2 Zabbix 8.0 LTS Monitoring
1. Click **Download Zabbix 8.0 template** in **System** (or import `monitoring/zabbix/template_headend_m3u_gateway_zbx8.yaml` directly into Zabbix 8.0 **Data collection → Templates → Import**).
2. Attach the template to your host (`naseocdocker02`) and set host macros:
   - `{$HEADEND.URL}` = `http://151.132.110.113:8888`
   - `{$HEADEND.API_KEY}` = your generated read-only Metrics API key
3. Includes 28 host metrics, automatic per-channel Low-Level Discovery (LLD), stream/FFmpeg/CPU/RAM triggers, graphs, and an Executive Overview dashboard.

### 6.3 IPTV & API CORS
Configured under **System → IPTV & API CORS**:
- Playback endpoints (`/playlist.m3u`, `/epg.xml`, `/streams/*`, `/hdhr/*`, `/branding/*`, `/api/portal/*`) emit full IPTV CORS headers (`Access-Control-Allow-Origin: *` or allowlist, `Range` / `Content-Range` / `Accept-Ranges` exposed headers, and Chrome/Edge `Access-Control-Allow-Private-Network: true`) so LG webOS, Samsung Tizen, BrightSign signage, and web players work seamlessly.

---

## 7. REST API Quick Reference & Troubleshooting

### Key Endpoints
| Endpoint | Auth | Purpose |
| :--- | :--- | :--- |
| `/watch` | Public (Zero Login) | Branded WCAG 2.1 AA Live TV & On-Demand Employee Portal |
| `/api/portal/config`, `/api/portal/live`, `/api/portal/vod/*` | Public (Zero Login) | Sanitized Live TV + Jellyfin/Local VOD proxy API |
| `/playlist.m3u?format=hls` / `?format=ts` | Public (LAN) | Dynamic M3U playlists (supports `&group=<name>`) |
| `/epg.xml`, `/hdhr/*` | Public (LAN) | XMLTV guide stub & HDHomeRun tuner emulation |
| `/streams/:id/index.m3u8`, `/streams/:id/subs.m3u8`, `/streams/:id/live.ts` | Public (LAN) | Dual-caption HLS master, live WebVTT playlist, and MPEG-TS fan-out |
| `/branding/logo`, `/branding/jellyfin-custom.css` | Public (LAN) | Uploaded organization logo & generated Jellyfin Branding CSS |
| `/api/metrics/executive`, `/api/metrics/prometheus` | API Key / Session | Executive Dashboard JSON & Zabbix 8.0 / Prometheus metrics |
| `/api/channels/*`, `/api/channels/hdhr/{scan,import}` | Admin / Operator | Channel management & HDHomeRun OTA discovery/import |
| `/api/vod/{audit,extract-captions,upload-captions}` | Viewer / Operator | VOD ADA compliance audit & WebVTT caption remediation |
| `/api/integrations/jellyfin{,/test}` | Admin | Stock Jellyfin API connection & Branding CSS management |

### Troubleshooting Matrix
| Symptom | Likely Cause | Resolution |
| :--- | :--- | :--- |
| Live TV captions missing in Jellyfin | Jellyfin is hardware-transcoding (VAAPI/QSV) Live TV | Set channel in `headend-m3u-gateway` to **Transcode H.264 + AAC**, enable **Extract Live HLS WebVTT**, use the `?format=hls` M3U tuner URL in Jellyfin, and disable forced Live TV hardware transcoding. |
| Internal meeting video shows Hollywood movie poster in Jellyfin | Internet metadata scrapers enabled on library | Edit the Jellyfin library (**Dashboard → Libraries**), uncheck TMDB/OMDB scrapers, and run **Refresh Metadata → Replace all metadata**. |
| LG / Samsung TV shows default Jellyfin look instead of PBC branding | Custom CSS not saved or browser cache stale | Verify `http://m3u.pbcgov.org/branding/jellyfin-custom.css` returns `200 OK`, paste CSS in **Jellyfin → Dashboard → General → Branding**, and restart the TV app. |
| Fire TV / Roku / Apple TV doesn't show Custom CSS colors | Native TV clients do not load server CSS | Expected behavior. Customize **Server Name**, **Employee TV avatar**, **Library Cover Art**, and **Channel Logos** in Jellyfin for cohesive native branding. |
| Multicast channel stays `STARTING` then `ERROR` | IGMP packets not reaching container | Verify `network_mode: host`, switch IGMP querier/snooping, and set **Multicast NIC IP (`localaddr`)** in Gateway **System** settings. |
| `docker compose` starts the wrong container (`netdata`) | Another `docker-compose.yml` exists in `~` | Always pass `-f ~/headend-m3u-gateway/docker-compose.yml` explicitly. |
