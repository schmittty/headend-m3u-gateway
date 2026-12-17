# PBC TV & Media — Employee & Smart TV User Guide

Watch **Live Broadcast TV** (cable & local over-the-air channels) and **On-Demand Videos** (recorded Board Meetings, Employee Trainings, and PBC Media Productions) anywhere on the internal network — **no personal login or password required**.

---

## 1. Fastest Way to Watch: Your Web Browser (Zero Login)

Works on Windows, macOS, Chromebooks, conference-room PCs, tablets, and Smart TV browsers.

1. Open Chrome, Edge, Safari, or Firefox while connected to the internal network.
2. Go to:
   ```text
   http://m3u.pbcgov.org/watch
   ```
3. **No sign-in required.** Live TV begins immediately:
   - Click **Live TV** in the top bar to switch between local, news, weather, and PBC channels (filter by channel name, number, or group).
   - Click **On-Demand Library** to browse and search recorded **Public Meetings**, **Employee Trainings**, and **PBC Media Productions**.

### Accessibility & ADA Controls in the `/watch` Portal
This portal conforms to **WCAG 2.1 Level AA** and supports full broadcast & on-demand accessibility:

- **Closed Captions (`CC`):** Click **Captions: ON / OFF** (or press **`C`**) to toggle closed captions, or pick a specific track from the dropdown.
- **Customize Caption Appearance:** Click **Caption Style** to adjust:
  - **Text Size:** `100%`, `125%`, `150%`, or `200%`
  - **Text Color:** `White` or `High-Visibility Yellow`
  - **Background Opacity:** `85% Black`, `100% Solid Black (Max Contrast)`, or `40% Semi-Transparent`
- **Audio Description (`AD`):** When an Audio Description track is available on a channel or video, click **Audio Description ON / OFF** (or press **`A`**), or choose the `[AD]` track from the audio menu.
- **Display Contrast Mode:** Use the top-right theme buttons to switch between **Light**, **Dark**, and **WCAG AAA High-Contrast** mode.
- **Download Transcript / Captions:** On recorded On-Demand videos, click **Download Captions (`.vtt`)** to save the caption file.

### Keyboard Shortcuts (`/watch`)
| Key | Action |
| :---: | :--- |
| **`C`** | Toggle Closed Captions On / Off |
| **`A`** | Toggle Audio Description (when available) |
| **`M`** | Mute / Unmute audio |
| **`F`** | Toggle Fullscreen video |
| **`?`** | Show / hide Keyboard Shortcuts guide |
| **`Esc`** | Close any open dialog |

---

## 2. Watching on Smart TVs & Streaming Devices (Free Jellyfin App)

Use the free official **Jellyfin** app on any supported Smart TV or streaming box to watch **Live TV (with Program Guide)** and **On-Demand Libraries** from your TV remote.

> **Before You Start:** Confirm the TV or streaming device is connected to the internal network, and have your TV Server URL ready from IT: **`http://tv.pbcgov.org`** *(or `http://151.132.110.113:8096`)*.

### One-Time 3-Step TV Setup (No Password Required)
1. Install the free **Jellyfin** app from your device's official app store (see platform table below).
2. Open the app and enter the Server Address: **`http://tv.pbcgov.org`** *(or `http://151.132.110.113:8096`)* → select **Connect**.
3. On the user selection screen, select **`Employee TV`** (no password required). The TV stays signed in automatically across reboots!

### Platform-Specific Guide
| Device | Official Free App | Store / Notes |
| :--- | :--- | :--- |
| **LG Smart TV (webOS)** | **Jellyfin** | Install from **LG Content Store**. Displays the full PBC branded theme & logo automatically. |
| **Samsung Smart TV (Tizen 6+)** | **Jellyfin** | Install from **Samsung Apps Store** (2021+ models). Displays the full PBC branded theme & logo automatically. |
| **Amazon Fire TV / Fire Stick** | **Jellyfin for Fire TV** | Install from **Amazon Appstore**. Use the remote D-pad to browse **Live TV**, **Public Meetings**, **Employee Trainings**, and **PBC Media**. |
| **Android TV / Google TV** | **Jellyfin for Android TV** | Install from **Google Play Store**. |
| **Roku** | **Jellyfin** | Install from **Roku Channel Store**. |
| **Apple TV** | **Swiftfin** *(official Jellyfin tvOS app)* | Install from **Apple App Store**. Enter the server URL and tap **`Employee TV`**. |
| **iPhone / iPad / Android Phone** | **Jellyfin** or **Swiftfin** | Install from App Store / Google Play, or simply open `http://m3u.pbcgov.org/watch` in Safari/Chrome. |

### Turning On Closed Captions (CC) & Audio Description (AD) on Your TV
- **While watching Live TV or On-Demand in Jellyfin:**
  1. Press **OK / Select** or **Down** on your TV remote to bring up the on-screen player controls.
  2. Select the **CC / Subtitles** icon to enable **English Closed Captions (WebVTT / SDH / CC1)**.
  3. Select the **Audio / Speaker** icon to switch between **Main Audio** and **Audio Description (AD)** when available.
- **Tip for Roku & Apple TV:** You can also customize system-wide Closed Caption font size, color, and background box in your **Roku Settings → Accessibility → Captions** or **Apple TV Settings → Accessibility → Subtitles and Captioning**.

---

## 3. Optional: Direct Live TV Players (VLC / TiviMate / UHF)

For AV technicians, control rooms, or dedicated Live TV signage players that use standard M3U playlists directly:

- **HLS Playlist (Recommended — Apple TV, Roku, Smart TVs, Web, Wi-Fi):**
  ```text
  http://m3u.pbcgov.org/playlist.m3u?format=hls
  ```
- **HTTP Unicast MPEG-TS Playlist (Lowest latency — TiviMate, Android TV, VLC):**
  ```text
  http://m3u.pbcgov.org/playlist.m3u?format=ts
  ```
- **EPG Channel Guide (XMLTV):**
  ```text
  http://m3u.pbcgov.org/epg.xml
  ```

**Quick VLC Tips (Windows / macOS):**
- Open **VLC** → **Media → Open Network Stream** (macOS: **File → Open Network**) → paste the playlist URL → click **Play**.
- **Switch channels on Windows/Linux:** Press **`Ctrl + L`** to toggle the channel list, or **`N`** / **`P`** for Next / Previous channel.
- **Switch channels on macOS:** Use **`Cmd + Right Arrow`** / **`Cmd + Left Arrow`** for Next / Previous channel, or uncheck **Window → Video** overlay (*Settings → Interface → Show video within the main window*) to view the full channel list.

---

## 4. Frequently Asked Questions & Support

- **Why does a live channel take 2–3 seconds the first time I click it?**
  Lower-traffic channels start automatically on demand when the first viewer tunes in. Once active, anyone else watching that channel connects immediately.
- **I clicked On-Demand Library on `/watch` or Jellyfin and don't see a recent meeting yet.**
  New recordings are checked through the ADA caption verification workflow before publishing so captions are ready for all viewers. Contact Media Operations if a meeting is overdue.
- **Need Accessibility Assistance or Missing Captions?**
  Click the **ADA** button in the top bar of `http://m3u.pbcgov.org/watch` for the Broadcast & Media Operations accessibility contact details.
