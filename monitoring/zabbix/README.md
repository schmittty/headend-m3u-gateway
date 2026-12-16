# Zabbix 8.0 Monitoring & Executive Metrics API

This directory contains the official Zabbix 8.0 LTS monitoring template for **Headend M3U Gateway**:

- [`template_headend_m3u_gateway_zbx8.yaml`](./template_headend_m3u_gateway_zbx8.yaml) — Zabbix `8.0` YAML export (`wizard_ready: 'YES'`), using a single HTTP Agent poll against `/api/metrics/executive` plus dependent items, Low-Level Discovery (LLD) for all channels, triggers, graphs, value maps, and a template dashboard.

## 1. Enable and Generate a Read-Only API Key

1. Sign in to Headend M3U Gateway as an **Admin**.
2. Open **System → Monitoring & Executive API**.
3. Click **Generate API key** and copy the `hmg_...` key (or set `METRICS_API_KEY` in `.env`).
   - Optionally, if your gateway sits on an isolated management VLAN and you prefer unauthenticated polling, toggle **Allow unauthenticated LAN access** instead.

## 2. Import the Template in Zabbix 8.0

1. In Zabbix 8.0, go to **Data collection → Templates** and click **Import**.
2. Select `template_headend_m3u_gateway_zbx8.yaml` (or download it directly from the gateway's **System** page).
3. Review the preview and click **Import**.
4. Link **Headend M3U Gateway by HTTP** to your gateway host (or use the Zabbix 8.0 Host Wizard) and set macros:

| Macro | Default | Description |
|---|---|---|
| `{$HEADEND.SCHEME}` | `http` | `http` or `https` |
| `{$HEADEND.HOST}` | `{HOST.CONN}` | Gateway IP or hostname |
| `{$HEADEND.PORT}` | `8888` | Gateway HTTP port |
| `{$HEADEND.API_KEY}` | *(secret)* | Read-only API key (`X-API-Key` header) |
| `{$HEADEND.POLL_INTERVAL}` | `1m` | Poll interval for `/api/metrics/executive` |
| `{$HEADEND.CPU.MAX.WARN}` | `85` | Host CPU alert threshold (%) |
| `{$HEADEND.MEM.MAX.WARN}` | `85` | Host memory alert threshold (%) |
| `{$HEADEND.BW.MAX.WARN}` | `500` | Outbound bandwidth alert threshold (Mbps) |
| `{$HEADEND.FAILED_LOGINS.WARN}` | `10` | Failed sign-in alert threshold (24h) |

## 3. Executive Dashboard API Reference

### JSON Roll-up (`GET /api/metrics/executive`)
```bash
curl -s -H "X-API-Key: hmg_..." http://<server-ip>:8888/api/metrics/executive | jq
```
Also accepts `Authorization: Bearer hmg_...`. Returns:
- `service`: overall status (`healthy` / `degraded` / `critical`, numeric `statusCode`), `uptimeSeconds`, `ffmpegReady`, `ffprobeReady`, `warningsCount`, `errorsCount`, `alerts[]`
- `executive`: `watchingNow`, `bandwidthNowMbps`, `activeChannels`, `enabledChannels`, `totalChannels`, `erroredChannels`, `channelAvailabilityPercent`, `activeWorkers`, `viewerHoursToday`, `peakViewersToday`, `dataSentTodayGb`, `peakViewers24h`, `peakBandwidth24hMbps`, `viewerHours30d`, `dataSent30dGb`, `peakViewers30d`
- `host`: `cpuCores`, `cpuPercent`, `memoryUsedGb`, `memoryTotalGb`, `memoryPercent`, optional GPU metrics
- `security`: `totalUsers`, `localUsers`, `adUsers`, `adEnabled`, `defaultAdminPasswordWarning`, `failedLogins24h`, `signIns24h`
- `channels[]`: per-channel state (`stateCode`), viewers, bitrate (kbps), bandwidth (Mbps), FPS, and last error
- `series`: `hourly24h[]` and `daily30d[]` time-series arrays

### Prometheus Exposition (`GET /api/metrics/prometheus`)
```bash
curl -s -H "Authorization: Bearer hmg_..." http://<server-ip>:8888/api/metrics/prometheus
```
