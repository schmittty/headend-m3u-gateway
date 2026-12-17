# PBC IP Headend & Media Streaming Platform — Installation and Setup Guide

## 1. Platform Overview

The **Headend M3U Gateway + Stock Jellyfin** platform replaces individual cable boxes with a centralized, on-premise, ADA-compliant Live TV and On-Demand streaming architecture designed for **6,000+ internal employees** across desktop browsers, conference rooms, signage displays, Smart TVs, and streaming devices.

```text
┌───────────────────────────┐   ┌───────────────────────────┐
│   Comcast Q2IP Headend    │   │   HDHomeRun OTA Tuners    │
│ (UDP/RTP Multicast / QAM) │   │ (ATSC 1.0 / 3.0 Over-Air) │
└─────────────┬─────────────┘   └─────────────┬─────────────┘
              │                               │
              ▼                               ▼
┌───────────────────────────────────────────────────────────┐
│         headend-m3u-gateway (Port 8888 — Broadcast Edge)  │
│ • Dual-NIC IGMP multicast ingest + HDHomeRun OTA scanner  │
│ • Single-FFmpeg 1-to-many fan-out (protects tuners/Q2IP)  │
│ • H.264/AAC normalization so Jellyfin Direct Plays        │
│ • ADA Dual-Caption Engine (CEA-608/708 + Live HLS WebVTT) │
│ • Audio Description (AD/SAP) passthrough + VOD ADA audit  │
│ • Zero-login WCAG 2.1 AA /watch Portal                    │
│ • Active Directory / Local RBAC + Zabbix 8.0 Metrics API  │
└─────────────┬───────────────────────────────┬─────────────┘
              │ M3U/HLS + XMLTV + HDHR        │ Zero-Login /watch
              ▼                               ▼
┌──────────────────────────────────┐  ┌─────────────────────┐
│ Stock Jellyfin Server (Port 8096)│  │ Employee Browsers,  │
│ • Live TV Guide + DVR            │  │ Kiosks & Signage    │
│ • VOD: Meetings, Trainings, Media│  │ (m3u.pbcgov.org/    │
│ • Branded CSS (LG/Samsung/Web)   │  │  watch — No Login)  │
│ • One-tap Passwordless TV Viewer │  └─────────────────────┘
└─────────────────┬────────────────┘
                  ▼
  LG webOS · Samsung Tizen · Fire TV · Android TV · Roku · Apple TV
```

### Key Architectural Benefits
- **Zero Forking:** Stock `jellyfin/jellyfin:latest` receives official upstream security updates while `headend-m3u-gateway` handles broadcast ingest, codec normalization, ADA compliance, fan-out, and enterprise monitoring.
- **Zero-Login Employee Viewing:** Employees open `/watch` in any browser with no sign-in, and Smart TVs/streaming boxes use a single passwordless read-only `Employee TV` profile in Jellyfin — eliminating per-user account overhead across 6,000+ staff.
- **End-to-End ADA Compliance:** Protects US broadcast Closed Captions (`CEA-608/708` + live `WebVTT`) and `Audio Description (AD/SAP)` on Live TV, and enforces `.en.sdh.vtt` captions on recorded VOD meetings, trainings, and media-group videos.

---

## 2. System Requirements & Sizing

### Hardware Sizing Guidelines
| Deployment Scale | CPU | RAM | Storage | Network |
| :--- | :--- | :--- | :--- | :--- |
| **Pilot / Small (up to 10 channels, <100 viewers)** | 4 vCPUs | 8 GB | 100 GB SSD + VOD storage | 1 Gbps Ethernet |
| **Departmental (10–25 channels, 100–500 viewers)** | 8–12 vCPUs | 16 GB | 250 GB SSD + NAS/SAN for VOD | 1 Gbps or Dual 1 Gbps NIC |
| **Enterprise / Countywide (25+ channels, 500–6,000+ staff)** | 16+ vCPUs (or Intel QSV / NVIDIA GPU host) | 32 GB | 500 GB SSD + redundant NAS/SAN for VOD | **10 Gbps corporate NIC** + dedicated 1 Gbps headend/multicast NIC |

> **Bandwidth Planning:** Thanks to 1-to-many fan-out, **input** CPU/tuner usage depends only on the number of *active unique channels* (not viewers). **Egress bandwidth** scales linearly with concurrent viewers: e.g., 200 concurrent viewers watching a 4 Mbps 720p stream ≈ **800 Mbps** (plan a 10 GbE corporate uplink or local caching reverse proxy for countywide town-hall peaks).

### Software Prerequisites
- **OS:** Linux server (Ubuntu 22.04/24.04 LTS, Debian 12, or RHEL/Rocky 9)
- **Container Runtime:** Docker Engine 24+ and Docker Compose v2 (`docker compose`)
- **Reverse Proxy (Optional, Recommended):** Nginx Proxy Manager / OpenResty / Nginx for clean hostnames (`m3u.pbcgov.org`, `tv.pbcgov.org`)
- **Network Access:**
  - Reachability to Comcast Q2IP headend multicast VLAN (`239.x.x.x`) and/or HTTP/RTSP encoders
  - Reachability to LAN HDHomeRun OTA tuners (TCP port `80` for discovery/lineup and TCP port `5004` for MPEG-TS streaming)

---

## 3. Port Map & Firewall Rules

| Port | Protocol | Service | Exposure |
| :---: | :---: | :--- | :--- |
| **`8888`** | TCP | `headend-m3u-gateway` (Admin Console, `/watch`, `/playlist.m3u`, `/streams/*`, `/branding/*`, `/api/metrics/*`) | Internal LAN / Reverse Proxy |
| **`8096`** | TCP | Stock Jellyfin Server (Smart TV / Fire TV / Roku / Apple TV / Web HTTP) | Internal LAN / Reverse Proxy |
| **`8920`** | TCP | Jellyfin HTTPS *(optional if terminating TLS directly on Jellyfin)* | Optional |
| **`80` / `443`** | TCP | Reverse Proxy (Nginx Proxy Manager / OpenResty) | Internal LAN |
| **`5000–5999`** *(varies)* | UDP | Inbound Comcast Q2IP IGMP Multicast (`239.x.x.x`) | Headend VLAN only |

### Check Available Ports Before Deploying
Run on the Linux host to verify `8888` and `8096` are available:

```bash
sudo ss -tulpn | grep -E ':(80|443|8096|8920|8888)\b'
```

### Host Firewall (UFW Example)
```bash
sudo ufw allow 8888/tcp
sudo ufw allow 8096/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw status
```

---

## 4. Directory Layout & Fresh Installation

### Step 1: Clone the Repository and Create Persistent Directories
```bash
git clone https://github.com/schmittty/headend-m3u-gateway.git ~/headend-m3u-gateway
cd ~/headend-m3u-gateway

# Create persistent directories for gateway data, shared VOD libraries, and Jellyfin config/cache
mkdir -p ~/headend-m3u-gateway/data \
         ~/headend-m3u-gateway/vod-media/{Meetings,Trainings,MediaGroup} \
         ~/headend-m3u-gateway/jellyfin/{config,cache}
```

### Step 2: Configure Environment Variables (`.env`)
```bash
cp .env.example .env
```

Recommended `.env` values:
```ini
# Gateway listening port (default 8888)
PORT=8888

# Persistent host directories
DATA_DIR=./data
VOD_MEDIA_DIR=./vod-media
JELLYFIN_CONFIG_DIR=./jellyfin/config
JELLYFIN_CACHE_DIR=./jellyfin/cache

# Optional: Public hostname for Jellyfin clients (e.g. http://tv.pbcgov.org)
JELLYFIN_PUBLIC_URL=http://tv.pbcgov.org

# Optional: Override initial local admin password on first boot (default: admin)
# INITIAL_ADMIN_PASSWORD=ChangeMeNow!
```

### Step 3: Build and Start the Full Stack (Gateway + Stock Jellyfin)

> **Important:** Always pass `-f ~/headend-m3u-gateway/docker-compose.yml` explicitly if other `docker-compose.yml` files exist on the host (for example, in `$HOME`).

**Full Tier 2 Stack (Gateway + Stock Jellyfin):**
```bash
cd ~/headend-m3u-gateway
docker compose -f ~/headend-m3u-gateway/docker-compose.yml --profile jellyfin build --no-cache headend-m3u-gateway
docker compose -f ~/headend-m3u-gateway/docker-compose.yml --profile jellyfin up -d --force-recreate
```

**Gateway-Only Deployment (without Jellyfin):**
```bash
cd ~/headend-m3u-gateway
docker compose -f ~/headend-m3u-gateway/docker-compose.yml build --no-cache
docker compose -f ~/headend-m3u-gateway/docker-compose.yml up -d --force-recreate
```

**Bridge-Network Mode (Unicast-Only / macOS / Windows Docker Desktop):**
```bash
docker compose -f ~/headend-m3u-gateway/docker-compose.bridge.yml up -d --build
```

---

## 5. Reverse Proxy Setup (Nginx Proxy Manager / OpenResty)

Using clean internal hostnames makes TV and browser rollout effortless for 6,000+ employees.

### Proxy Host 1: Gateway & Zero-Login `/watch` Portal (`m3u.pbcgov.org`)
- **Domain Names:** `m3u.pbcgov.org`
- **Scheme / Forward Host / Port:** `http` → `<SERVER_IP>` → `8888`
- **WebSockets Support:** Enabled
- **Custom Nginx Configuration (Advanced tab):**
  ```nginx
  proxy_buffering off;
  proxy_request_buffering off;
  client_max_body_size 10m;
  ```
  - Gives employees `http://m3u.pbcgov.org/watch` (zero-login viewer portal)
  - Gives administrators `http://m3u.pbcgov.org` (login-protected admin console)

### Proxy Host 2: Stock Jellyfin Server (`tv.pbcgov.org`)
- **Domain Names:** `tv.pbcgov.org`
- **Scheme / Forward Host / Port:** `http` → `<SERVER_IP>` → `8096`
- **WebSockets Support:** **REQUIRED (Enabled)**
- **Custom Nginx Configuration (Advanced tab):**
  ```nginx
  proxy_buffering off;
  client_max_body_size 20m;
  ```

---

## 6. Dual-NIC Multicast Setup (Comcast Q2IP Isolated VLAN)

If your server has two network interfaces (for example, `eth0` on the corporate/employee LAN and `eth1` on the Comcast Q2IP multicast VLAN):

1. Ensure `docker-compose.yml` uses `network_mode: host` (default).
2. Sign in to the Gateway Admin Console (`http://m3u.pbcgov.org`).
3. Go to **System → Network & Streaming Engine**:
   - **Public Base URL:** `http://m3u.pbcgov.org` (so M3U playlists and Branding CSS point to the corporate hostname).
   - **Multicast NIC IP (`localaddr`):** Enter the IP address of the headend VLAN NIC (e.g. `10.10.20.5`).
4. Click **Save system settings**.

---

## 7. Post-Install Verification Checklist

Run these quick checks from the Docker host:

```bash
# 1. Verify zero-login /watch portal API
curl -s http://localhost:8888/api/portal/config | jq .

# 2. Verify Jellyfin Custom Branding CSS endpoint & IPTV CORS
curl -sI http://localhost:8888/branding/jellyfin-custom.css

# 3. Verify Stock Jellyfin web server
curl -sI http://localhost:8096/web/index.html
```

Then verify in your browser:
1. Open **`http://m3u.pbcgov.org`** and sign in with `admin` / `admin` (you will be prompted to set a strong password immediately).
2. Confirm **System → Runtime & Toolchain** shows **FFmpeg: Ready** and **FFprobe: Ready**.
3. Go to **Channels → Add test pattern** and click **Preview** to verify live video, dual-track audio (`Main Audio` + `Audio Description`), and live **WebVTT + CEA-608** Closed Captions.
4. Open **`http://m3u.pbcgov.org/watch`** in a Private/Incognito window to confirm zero-login employee playback works cleanly.
5. Open **`http://151.132.110.113:8096`** (or `http://tv.pbcgov.org`) and proceed to **Section 4 of the Administrator Guide** to configure Jellyfin for client presentation.

---

## 8. Upgrading, Backup & Recovery

### Standard Upgrade Command (Preserves All Data & Jellyfin Config)
```bash
cd ~/headend-m3u-gateway && \
git fetch origin && git reset --hard origin/main && \
docker compose -f ~/headend-m3u-gateway/docker-compose.yml --profile jellyfin build --no-cache headend-m3u-gateway && \
docker compose -f ~/headend-m3u-gateway/docker-compose.yml --profile jellyfin up -d --force-recreate
```

### What to Back Up
| Path | Contents |
| :--- | :--- |
| `./data/channels.json` | Channel lineup, ADA settings, branding, CORS, portal & VOD settings |
| `./data/auth.json` & `./data/.secret.key` | Local users, AD/LDAP settings, Metrics API key hash, encrypted Jellyfin API key |
| `./data/custom-logo.*` | Uploaded organization logo |
| `./jellyfin/config/` | Jellyfin libraries, Live TV tuners, `Employee TV` viewer profile, Custom CSS, artwork |
| `./vod-media/` | Recorded meetings, trainings, media productions, and `.en.sdh.vtt` caption sidecars |

> **Note on Permissions:** Container files inside `./data` and `./jellyfin/config` are written by the container user (`root`). Use `sudo cp -a` when creating host backups.
