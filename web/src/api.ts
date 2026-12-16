import type { Channel, ChannelRuntimeStatus, GatewaySettings, HealthInfo, ProbeResult } from './types';

async function jsonFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.error || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getHealth: () => jsonFetch<HealthInfo>('/api/health'),
  getChannels: () => jsonFetch<{ channels: Channel[]; statuses: Record<string, ChannelRuntimeStatus> }>('/api/channels'),
  getStatuses: () => jsonFetch<Record<string, ChannelRuntimeStatus>>('/api/status'),
  createChannel: (data: Partial<Channel>) =>
    jsonFetch<Channel>('/api/channels', { method: 'POST', body: JSON.stringify(data) }),
  updateChannel: (id: string, data: Partial<Channel>) =>
    jsonFetch<Channel>(`/api/channels/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteChannel: (id: string) =>
    jsonFetch<{ deleted: boolean }>(`/api/channels/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  startChannel: (id: string) =>
    jsonFetch<ChannelRuntimeStatus>(`/api/channels/${encodeURIComponent(id)}/start`, { method: 'POST' }),
  stopChannel: (id: string) =>
    jsonFetch<ChannelRuntimeStatus>(`/api/channels/${encodeURIComponent(id)}/stop`, { method: 'POST' }),
  probeChannel: (id: string) =>
    jsonFetch<ProbeResult>(`/api/channels/${encodeURIComponent(id)}/probe`, { method: 'POST' }),
  previewImport: (text: string) =>
    jsonFetch<{ count: number; channels: Partial<Channel>[] }>('/api/channels/import/preview', {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),
  commitImport: (text: string) =>
    jsonFetch<{ imported: number; channels: Channel[] }>('/api/channels/import', {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),
  addTestPattern: () =>
    jsonFetch<Channel>('/api/channels/add-test-pattern', { method: 'POST' }),
  getSettings: () => jsonFetch<GatewaySettings>('/api/settings'),
  updateSettings: (patch: Partial<GatewaySettings>) =>
    jsonFetch<GatewaySettings>('/api/settings', { method: 'PUT', body: JSON.stringify(patch) }),
};
