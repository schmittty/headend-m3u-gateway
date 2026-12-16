# Headend M3U Gateway — User and TV Setup Guide

This guide explains how to watch live facility TV channels on Apple TV, Roku, Android TV, Fire TV, Smart TVs, and computers using standard M3U/IPTV player apps.

---

## 1. Before You Begin

Obtain the following information from your IT / AV administrator:
- **HLS Playlist URL** (for Apple TV, Roku, Smart TVs, iOS, Wi-Fi devices):
  `http://<SERVER_IP>:8888/playlist.m3u?format=hls`
- **Unicast MPEG-TS Playlist URL** (for Android TV / TiviMate / VLC on wired or fast Wi-Fi):
  `http://<SERVER_IP>:8888/playlist.m3u?format=ts`
- **EPG / Channel Guide URL** (optional):
  `http://<SERVER_IP>:8888/epg.xml`

> **Note:** Your TV or streaming device must be connected to the facility network (wired Ethernet or authorized corporate/AV Wi-Fi).

---

## 2. Device Setup Instructions

### Apple TV, iPhone, and iPad
Recommended apps from the App Store: **UHF**, **IPTVX**, or **VLC**.

**Using UHF or IPTVX:**
1. Open the app and choose **Add Playlist** → **M3U URL**.
2. Enter a name (for example, `Facility TV`).
3. Paste the **HLS Playlist URL**: `http://<SERVER_IP>:8888/playlist.m3u?format=hls`
4. Optionally add the **EPG URL**: `http://<SERVER_IP>:8888/epg.xml`
5. Save and select any channel to begin watching.

**Using VLC:**
1. Open VLC and go to **Network** → **Open Network Stream**.
2. Enter `http://<SERVER_IP>:8888/playlist.m3u?format=hls` and select **Open**.

---

### Roku
Recommended channels from the Roku Channel Store: **IPTV Smarters**, **M3U Playlist Player**, or equivalent M3U player.

1. Install and open the M3U player app on your Roku.
2. Choose **Add Playlist / Load M3U URL**.
3. Enter the **HLS Playlist URL**: `http://<SERVER_IP>:8888/playlist.m3u?format=hls`
4. Save and refresh the channel list.

---

### Android TV, Google TV, and Amazon Fire TV
Recommended apps: **TiviMate**, **Televizo**, **Kodi (PVR IPTV Simple Client)**, or **VLC**.

**Using TiviMate or Televizo:**
1. Open the app and select **Add Playlist** → **M3U Playlist**.
2. Enter the **Unicast MPEG-TS Playlist URL** for fastest channel switching:
   `http://<SERVER_IP>:8888/playlist.m3u?format=ts`
   *(If on a congested Wi-Fi network, use the `?format=hls` URL instead.)*
3. When prompted for an EPG source, enter `http://<SERVER_IP>:8888/epg.xml` (optional).
4. Finish setup and browse channels by number or group.

---

### Smart TVs (LG webOS / Samsung Tizen)
Recommended apps from the TV app store: **IPTV Smarters**, **SS IPTV**, or **Smart IPTV**.

1. Open the IPTV app and select **Add M3U Playlist** (or upload the URL via the app's companion web portal if required by the app).
2. Enter the **HLS Playlist URL**: `http://<SERVER_IP>:8888/playlist.m3u?format=hls`
3. Reload the playlist to display all channels.

---

### Windows, macOS, and Linux (VLC Media Player)
1. Open **VLC Media Player**.
2. Select **Media** → **Open Network Stream** (or **File** → **Open Network** on macOS).
3. Enter `http://<SERVER_IP>:8888/playlist.m3u?format=ts` (or `?format=hls`) and click **Play**.
4. Open the **Playlist** view (`Ctrl+L` on Windows/Linux, `Cmd+Option+P` on macOS) to switch between channels.

---

### Plex, Jellyfin, or Emby (Live TV & DVR)
1. Open your media server's **Live TV & DVR** settings.
2. Add a new **HDHomeRun** tuner manually using: `http://<SERVER_IP>:8888/hdhr`
3. Alternatively, in Jellyfin/Emby, add an **M3U Tuner** pointing to `http://<SERVER_IP>:8888/playlist.m3u?format=ts`.

---

## 3. Common Questions & Quick Troubleshooting

- **First channel load takes 2–4 seconds:** Channels start automatically on demand when the first viewer tunes in. Once active, additional TVs tuning the same channel connect immediately.
- **No audio or video on Apple TV / Roku:** Contact your administrator — the channel may need to be switched from Remux to H.264/AAC Transcode mode.
- **Buffering on Wi-Fi:** Switch your player from `?format=ts` to `?format=hls`, which handles Wi-Fi jitter more smoothly.
- **Channel list changed:** Use the **Refresh / Update Playlist** option inside your TV player app to pull the latest channel lineup from the server.
