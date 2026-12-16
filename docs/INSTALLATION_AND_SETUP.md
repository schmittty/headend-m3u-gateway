# Headend M3U Gateway — Installation and Setup Guide

## 1. Overview

Headend M3U Gateway is an on-premise IP video distribution service that receives local IP streams from commercial headend encoders or gateways (such as Blonder Tongue, Contemporary Research, Exterity, or equivalent coaxial/QAM/HDMI-to-IP hardware) and republishes them as standard M3U playlists backed by HTTP Live Streaming (HLS `.m3u8`) and HTTP Unicast MPEG-TS streams.

This enables standard M3U/IPTV players on Smart TVs, Apple TV, Roku, Android TV, Fire TV, and desktop players to watch local facility channels reliably over wired LAN or Wi-Fi without exposing raw multicast traffic to client devices.

---

## 2. System Requirements

### Hardware Sizing (Guidelines)
- **Remux / Stream Copy Only (H.264/AAC inputs):**
  - CPU: 2+ vCPUs (minimal CPU load; up to 30+ simultaneous channels on modest hardware)
  - RAM: 2 GB minimum (4 GB recommended, including 512 MB RAM disk for HLS segments)
  - Network: 1 Gbps Ethernet NIC (or dual NICs if the headend operates on an isolated VLAN)
- **Software Transcoding (MPEG-2 / AC-3 to H.264 / AAC):**
  - CPU: Plan ~1–2 modern CPU cores per simultaneous active 1080p software-transcoded channel (channels run on-demand by default and only consume CPU while actively watched).
  - RAM: 4–8 GB recommended.

### Software Prerequisites
- Linux server (Ubuntu 22.04/24.04 LTS, Debian 12, Rocky/RHEL 9, or equivalent)
- Docker Engine 24+ and Docker Compose v2 (`docker compose`)
- Network connectivity to the IP headend encoder/gateway (multicast UDP/RTP, RTSP, or HTTP)

---

## 3. Deployment Options

Two Docker Compose configurations are included:

1. **`docker-compose.yml` (Host Networking — Recommended for Linux):**
   Uses `network_mode: host` so the container can directly join LAN IGMP multicast groups (`239.x.x.x`) from headend encoders without NAT or Docker bridge multicast limitations.
2. **`docker-compose.bridge.yml` (Bridge Networking):**
   Uses standard port publishing (`8888:8888`). Suitable for unicast HTTP/RTSP/HLS sources, macOS/Windows Docker Desktop testing, or environments where host networking is restricted.

---

## 4. Installation Steps

### Step 1: Extract the Release Package
Copy the package archive to the target Linux server and extract it:

```bash
tar -xzf headend-m3u-gateway-v1.0.0.tar.gz
cd headend-m3u-gateway
```

### Step 2: Configure Environment Variables
Create a local `.env` file from the provided template:

```bash
cp .env.example .env
```

Edit `.env` as needed:

```ini
# HTTP port for the web dashboard, M3U playlists, and streams
PORT=8888

# Persistent directory for channel configuration (host path)
DATA_DIR=./data
```

### Step 3: Build and Start the Service

**Option A — Host Network Mode (Recommended for Multicast UDP/RTP):**
```bash
docker compose up -d --build
```

**Option B — Bridge Network Mode (Unicast / Non-Linux Hosts):**
```bash
docker compose -f docker-compose.bridge.yml up -d --build
```

### Step 4: Verify Startup
Check container status and logs:

```bash
docker compose ps
docker compose logs -f
```

Expected log output:
```text
[headend-m3u-gateway] listening on http://0.0.0.0:8888
[headend-m3u-gateway] M3U (HLS):  http://localhost:8888/playlist.m3u?format=hls
[headend-m3u-gateway] M3U (TS):   http://localhost:8888/playlist.m3u?format=ts
[headend-m3u-gateway] XMLTV EPG:  http://localhost:8888/epg.xml
```

---

## 5. Firewall and Network Configuration

### Host Firewall
Allow inbound TCP traffic on your configured port (default `8888`) from client VLANs/subnets:

- **UFW (Ubuntu/Debian):**
  ```bash
  sudo ufw allow 8888/tcp
  ```
- **firewalld (RHEL/Rocky):**
  ```bash
  sudo firewall-cmd --permanent --add-port=8888/tcp
  sudo firewall-cmd --reload
  ```

### Multicast Reception (UDP/RTP Headends)
- Ensure the switch port connected to the server is in the headend VLAN (or has multicast routing/IGMP querier enabled).
- If the server has **two network interfaces** (one on the headend VLAN and one on the corporate/TV LAN):
  1. Open the web dashboard at `http://<SERVER_IP>:8888`.
  2. Click **Settings**.
  3. Set **Multicast NIC IP Address (`localaddr`)** to the IP address of the NIC connected to the headend VLAN.
  4. Set **Public Base URL** to `http://<CORPORATE_LAN_IP>:8888` so generated M3U playlists point TVs to the corporate-facing interface.
  5. Click **Save Settings**.

---

## 6. Post-Install Verification

You can verify end-to-end streaming before connecting physical headend hardware:

1. Open `http://<SERVER_IP>:8888` in a web browser.
2. Confirm the header shows **FFmpeg Ready** (green indicator).
3. Click **Add Test Pattern** to create a built-in 720p SMPTE color bars + 440 Hz tone channel.
4. Click the green **Play** button on that channel row to verify live HLS playback in the browser.
5. Copy the **HLS M3U Playlist** URL (`http://<SERVER_IP>:8888/playlist.m3u?format=hls`) into a test TV or VLC Media Player to confirm client playback across the LAN.
6. Delete or disable the test pattern channel once live headend channels are configured.

---

## 7. Upgrading and Uninstalling

### Upgrading
Your channel lineup and settings are persisted in `./data/channels.json`. To upgrade:

```bash
docker compose down
# Replace application files with the new release (keep ./data and .env)
docker compose up -d --build
```

### Stopping / Uninstalling
```bash
docker compose down
```
To remove persisted configuration as well, delete the `./data` directory.
