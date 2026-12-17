import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Menu, X, ExternalLink } from 'lucide-react';
import { api, setUnauthorizedHandler } from './api';
import { useTheme, type ThemePreference } from './theme';
import type {
  ActivityEntry,
  BrandingInfo,
  Channel,
  ChannelRuntimeStatus,
  GatewaySettings,
  HealthInfo,
  ProbeResult,
  PublicUser,
  TelemetrySnapshot,
} from './types';
import { BrandMark } from './components/BrandMark';
import { LoginView } from './components/LoginView';
import { HomeView } from './components/HomeView';
import { ChannelsView } from './components/ChannelsView';
import { VodAdaView } from './components/VodAdaView';
import { PlaylistsView } from './components/PlaylistsView';
import { PeopleView } from './components/PeopleView';
import { ActivityLogView } from './components/ActivityLogView';
import { SystemView } from './components/SystemView';
import { ChannelModal } from './components/ChannelModal';
import { ImportModal } from './components/ImportModal';
import { HdhrImportModal } from './components/HdhrImportModal';
import { PlayerModal } from './components/PlayerModal';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import { WatchPortal } from './components/WatchPortal';

type NavTab = 'home' | 'channels' | 'vod' | 'playlists' | 'people' | 'activity' | 'system';

const DEFAULT_BRANDING: BrandingInfo = {
  serverName: 'Headend M3U Gateway',
  serverSubtitle: 'On-premise IP headend to HLS & HTTP-TS distribution.',
  loginNotice: 'Authorized staff only. Sign-ins are recorded.',
  footerText: 'Headend M3U Gateway',
  logoUrl: '',
};

export default function App() {
  // Zero-login branded WCAG 2.1 AA viewer portal for internal employees & TVs
  if (typeof window !== 'undefined' && window.location.pathname.startsWith('/watch')) {
    return <WatchPortal />;
  }

  return <AdminConsoleApp />;
}

function AdminConsoleApp() {
  const { preference: themePreference, setPreference: setThemePreference } = useTheme();

  // Auth & branding state
  const [authChecked, setAuthChecked] = useState(false);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [branding, setBranding] = useState<BrandingInfo>(DEFAULT_BRANDING);
  const [adEnabled, setAdEnabled] = useState(false);
  const [adDomain, setAdDomain] = useState('');

  // Navigation & shell state
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [livePaused, setLivePaused] = useState(false);
  const [showChangePassword, setShowChangePassword] = useState(false);

  // Gateway data state
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot | null>(null);
  const [settings, setSettings] = useState<GatewaySettings | null>(null);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [statuses, setStatuses] = useState<Record<string, ChannelRuntimeStatus>>({});
  const [activities, setActivities] = useState<ActivityEntry[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Modals & probe state
  const [previewChannel, setPreviewChannel] = useState<Channel | null>(null);
  const [editingChannel, setEditingChannel] = useState<Channel | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showHdhrModal, setShowHdhrModal] = useState(false);
  const [probingId, setProbingId] = useState<string | null>(null);
  const [probeBanner, setProbeBanner] = useState<{ channel: Channel; result: ProbeResult } | null>(null);

  useEffect(() => {
    document.title = branding.serverName || 'Headend M3U Gateway';
  }, [branding.serverName]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  const checkAuth = useCallback(async () => {
    try {
      const me = await api.getMe();
      setBranding(me.branding);
      setAdEnabled(me.adEnabled);
      setAdDomain(me.adDomain);
      setUser(me.authenticated ? me.user : null);
    } catch {
      setUser(null);
    } finally {
      setAuthChecked(true);
    }
  }, []);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  const loadAll = useCallback(async () => {
    if (!user) return;
    try {
      const [h, t, chData, s, act] = await Promise.all([
        api.getHealth(),
        api.getTelemetry(),
        api.getChannels(),
        api.getSettings(),
        api.getActivity({ limit: 30 }),
      ]);
      setHealth(h);
      setTelemetry(t);
      setChannels(chData.channels);
      setStatuses(chData.statuses);
      setSettings(s);
      setBranding((prev) => ({
        ...prev,
        serverName: s.serverName,
        serverSubtitle: s.serverSubtitle,
        loginNotice: s.loginNotice,
        footerText: s.footerText,
      }));
      setActivities(act.entries);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach gateway backend');
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      loadAll();
    }
  }, [user, loadAll]);

  // Live polling every 4 seconds unless paused
  useEffect(() => {
    if (!user || livePaused) return;
    const timer = setInterval(async () => {
      try {
        const [h, t, st, act] = await Promise.all([
          api.getHealth(),
          api.getTelemetry(),
          api.getStatuses(),
          api.getActivity({ limit: 20 }),
        ]);
        setHealth(h);
        setTelemetry(t);
        setStatuses(st);
        setActivities(act.entries);
      } catch {
        // ignore transient poll failures
      }
    }, 4000);
    return () => clearInterval(timer);
  }, [user, livePaused]);

  const baseUrl = settings?.publicBaseUrl || health?.baseUrl || window.location.origin;

  const suggestedNumber = useMemo(() => {
    if (channels.length === 0) return 1;
    return Math.max(...channels.map((c) => c.number)) + 1;
  }, [channels]);

  const handleSignOut = async () => {
    await api.logout().catch(() => {});
    setUser(null);
    setActiveTab('home');
  };

  const handleSaveChannel = async (data: Partial<Channel>) => {
    if (editingChannel) {
      await api.updateChannel(editingChannel.id, data);
    } else {
      await api.createChannel(data);
    }
    await loadAll();
  };

  const handleDeleteChannel = async (ch: Channel) => {
    if (!window.confirm(`Delete channel ${ch.number} (${ch.name})?`)) return;
    await api.deleteChannel(ch.id);
    await loadAll();
  };

  const handleProbe = async (ch: Channel) => {
    setProbingId(ch.id);
    setProbeBanner(null);
    try {
      const result = await api.probeChannel(ch.id);
      setProbeBanner({ channel: ch, result });
    } finally {
      setProbingId(null);
    }
  };

  const handleApplyRecommendedProfile = async () => {
    if (!probeBanner) return;
    await api.updateChannel(probeBanner.channel.id, {
      profile: probeBanner.result.recommendedProfile,
      deinterlace: probeBanner.result.isInterlaced && probeBanner.result.recommendedProfile !== 'remux',
    });
    setProbeBanner(null);
    await loadAll();
  };

  const handleSaveSettings = async (patch: Partial<GatewaySettings>) => {
    const updated = await api.updateSettings(patch);
    setSettings(updated);
    setBranding((prev) => ({
      ...prev,
      serverName: updated.serverName,
      serverSubtitle: updated.serverSubtitle,
      loginNotice: updated.loginNotice,
      footerText: updated.footerText,
    }));
  };

  if (!authChecked) {
    return (
      <div
        className="flex min-h-screen items-center justify-center text-xs"
        style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-muted)' }}
      >
        Loading...
      </div>
    );
  }

  if (!user) {
    return (
      <LoginView
        branding={branding}
        adEnabled={adEnabled}
        adDomain={adDomain}
        themePreference={themePreference}
        onChangeTheme={setThemePreference}
        onSuccess={(loggedInUser, newBranding) => {
          setUser(loggedInUser);
          setBranding(newBranding);
        }}
      />
    );
  }

  const allNavItems: Array<{ id: NavTab; label: string; adminOnly?: boolean }> = [
    { id: 'home', label: 'Home' },
    { id: 'channels', label: 'Channels' },
    { id: 'vod', label: 'VOD & ADA' },
    { id: 'playlists', label: 'Playlists & EPG' },
    { id: 'people', label: 'People', adminOnly: true },
    { id: 'activity', label: 'Activity log' },
    { id: 'system', label: 'System' },
  ];
  const navItems = allNavItems.filter((item) => !item.adminOnly || user.role === 'admin');

  const host = telemetry?.host;

  const sidebarContent = (
    <div className="flex h-full flex-col">
      {/* Sidebar brand header */}
      <div className="flex items-center justify-between gap-2 px-4 py-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <BrandMark size="sm" logoUrl={branding.logoUrl} />
          <div className="min-w-0">
            <div className="truncate text-sm font-bold leading-tight">{branding.serverName}</div>
            <div className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {branding.footerText || 'IPTV Gateway'}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="rounded p-1 lg:hidden"
          style={{ color: 'var(--text-muted)' }}
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Primary navigation */}
      <nav className="mt-1 space-y-0.5 px-2.5" aria-label="Main navigation">
        {navItems.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => {
                setActiveTab(item.id);
                setMobileMenuOpen(false);
              }}
              className="flex w-full items-center rounded-md px-3 py-2 text-left text-xs font-medium transition"
              style={{
                backgroundColor: active ? 'var(--bg-nav-active)' : 'transparent',
                color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              {item.label}
            </button>
          );
        })}

        <a
          href="/watch"
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 flex w-full items-center justify-between rounded-md border px-3 py-2 text-xs font-medium transition"
          style={{
            borderColor: 'var(--accent-border)',
            backgroundColor: 'var(--accent-soft)',
            color: 'var(--accent-text)',
          }}
        >
          <span>Open /watch Portal</span>
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      </nav>

      {/* Server load live telemetry */}
      <div
        className="mt-6 border-t px-4 pt-4 text-[11px]"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="font-medium" style={{ color: 'var(--text-muted)' }}>
          Server load
        </div>

        <div className="mt-3 space-y-3">
          <div>
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--text-secondary)' }}>
                CPU · {host ? `${host.cpuCores} cores` : '—'}
              </span>
              <span className="font-semibold tabular-nums">{host ? `${host.cpuPercent}%` : '—'}</span>
            </div>
            <div className="mt-1 h-[3px] w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bar-track)' }}>
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${Math.min(100, host?.cpuPercent ?? 0)}%`,
                  backgroundColor: 'var(--accent)',
                }}
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--text-secondary)' }}>
                Memory · {host ? `${host.memoryUsedGb}/${host.memoryTotalGb} GB` : '—'}
              </span>
              <span className="font-semibold tabular-nums">{host ? `${host.memoryPercent}%` : '—'}</span>
            </div>
            <div className="mt-1 h-[3px] w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bar-track)' }}>
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${Math.min(100, host?.memoryPercent ?? 0)}%`,
                  backgroundColor: 'var(--accent)',
                }}
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--text-secondary)' }}>FFmpeg workers</span>
              <span className="font-semibold tabular-nums">{host?.activeWorkers ?? 0}</span>
            </div>
            <div className="mt-1 h-[3px] w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bar-track)' }}>
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${Math.min(100, (host?.activeWorkers ?? 0) * 12)}%`,
                  backgroundColor: 'var(--accent)',
                }}
              />
            </div>
          </div>

          {host?.gpu && (
            <div className="space-y-2.5 pt-1">
              <div className="truncate font-semibold" title={host.gpu.name}>
                {host.gpu.name}
              </div>
              <div>
                <div className="flex items-center justify-between">
                  <span style={{ color: 'var(--text-secondary)' }}>
                    GPU{host.gpu.tempC !== null ? ` · ${host.gpu.tempC} °C` : ''}
                  </span>
                  <span className="font-semibold tabular-nums">{host.gpu.utilizationPercent}%</span>
                </div>
                <div className="mt-1 h-[3px] w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bar-track)' }}>
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(100, host.gpu.utilizationPercent)}%`,
                      backgroundColor: 'var(--accent)',
                    }}
                  />
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between">
                  <span style={{ color: 'var(--text-secondary)' }}>
                    GPU memory · {host.gpu.memoryUsedGb}/{host.gpu.memoryTotalGb} GB
                  </span>
                  <span className="font-semibold tabular-nums">{host.gpu.memoryPercent}%</span>
                </div>
                <div className="mt-1 h-[3px] w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bar-track)' }}>
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(100, host.gpu.memoryPercent)}%`,
                      backgroundColor: 'var(--accent)',
                    }}
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Footer: Appearance, User Info, Actions */}
      <div
        className="mt-auto space-y-2.5 border-t px-4 py-4 text-[11px]"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="sidebar-theme" style={{ color: 'var(--text-secondary)' }}>
            Appearance
          </label>
          <select
            id="sidebar-theme"
            value={themePreference}
            onChange={(e) => setThemePreference(e.target.value as ThemePreference)}
            className="gw-input px-2 py-1 text-[11px]"
          >
            <option value="system">Match system</option>
            <option value="dark">Dark</option>
            <option value="light">Light</option>
          </select>
        </div>

        <div className="truncate" style={{ color: 'var(--text-secondary)' }}>
          Signed in as <strong style={{ color: 'var(--text-primary)' }}>{user.username}</strong> ({user.role})
        </div>

        <div className="flex flex-col items-start gap-1.5 pt-0.5">
          {user.source === 'local' && (
            <button
              type="button"
              onClick={() => setShowChangePassword(true)}
              className="gw-btn-secondary px-2.5 py-1 text-[11px]"
            >
              Change password
            </button>
          )}
          <button
            type="button"
            onClick={handleSignOut}
            className="gw-btn-secondary px-2.5 py-1 text-[11px]"
          >
            Sign out
          </button>
          <button
            type="button"
            onClick={() => setLivePaused((p) => !p)}
            className="gw-btn-secondary px-2.5 py-1 text-[11px]"
          >
            {livePaused ? 'Resume live updates' : 'Pause live updates'}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div
      className="flex min-h-screen"
      style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)' }}
    >
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      {/* Desktop persistent sidebar */}
      <aside
        aria-label="Primary navigation and server load"
        className="hidden w-[224px] shrink-0 border-r lg:block"
        style={{ backgroundColor: 'var(--bg-sidebar)', borderColor: 'var(--border)' }}
      >
        <div className="sticky top-0 h-screen overflow-y-auto">{sidebarContent}</div>
      </aside>

      {/* Mobile slide-over sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside
            className="relative z-10 h-full w-64 border-r shadow-2xl"
            style={{ backgroundColor: 'var(--bg-sidebar)', borderColor: 'var(--border)' }}
          >
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile top header */}
        <header
          className="flex items-center justify-between border-b px-4 py-3 lg:hidden"
          style={{ backgroundColor: 'var(--bg-sidebar)', borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="gw-btn-secondary p-1.5"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <BrandMark size="sm" logoUrl={branding.logoUrl} />
            <span className="text-sm font-bold">{branding.serverName}</span>
          </div>
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {user.username} ({user.role})
          </span>
        </header>

        <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-5 py-6 outline-none sm:px-8 sm:py-7">
          {error && (
            <div
              role="alert"
              className="mb-5 rounded-lg border px-4 py-2.5 text-xs"
              style={{
                backgroundColor: 'var(--danger-bg)',
                borderColor: 'var(--danger-border)',
                color: 'var(--danger-text)',
              }}
            >
              {error}
            </div>
          )}

          {activeTab === 'home' && (
            <HomeView
              health={health}
              telemetry={telemetry}
              channels={channels}
              statuses={statuses}
              activities={activities}
              onNavigate={(tab) => setActiveTab(tab)}
              onPreviewChannel={(ch) => setPreviewChannel(ch)}
            />
          )}

          {activeTab === 'channels' && (
            <ChannelsView
              role={user.role}
              baseUrl={baseUrl}
              channels={channels}
              statuses={statuses}
              probingId={probingId}
              probeBanner={probeBanner}
              onDismissProbe={() => setProbeBanner(null)}
              onApplyRecommendedProfile={handleApplyRecommendedProfile}
              onAddChannel={() => {
                setEditingChannel(null);
                setShowAddModal(true);
              }}
              onImportChannels={() => setShowImportModal(true)}
              onImportHdhr={() => setShowHdhrModal(true)}
              onAddTestPattern={async () => {
                await api.addTestPattern();
                await loadAll();
              }}
              onPreviewChannel={(ch) => setPreviewChannel(ch)}
              onEditChannel={(ch) => {
                setEditingChannel(ch);
                setShowAddModal(true);
              }}
              onDeleteChannel={handleDeleteChannel}
              onStartChannel={async (ch) => {
                await api.startChannel(ch.id);
                await loadAll();
              }}
              onStopChannel={async (ch) => {
                await api.stopChannel(ch.id);
                await loadAll();
              }}
              onProbeChannel={handleProbe}
            />
          )}

          {activeTab === 'vod' && (
            <VodAdaView role={user.role} onNavigateSystem={() => setActiveTab('system')} />
          )}

          {activeTab === 'playlists' && <PlaylistsView baseUrl={baseUrl} channels={channels} />}

          {activeTab === 'people' && user.role === 'admin' && (
            <PeopleView currentUserId={user.id} />
          )}

          {activeTab === 'activity' && <ActivityLogView />}

          {activeTab === 'system' && settings && (
            <SystemView
              role={user.role}
              baseUrl={baseUrl}
              branding={branding}
              settings={settings}
              health={health}
              onSave={handleSaveSettings}
              onBrandingChange={setBranding}
            />
          )}
        </main>
      </div>

      {/* Modals */}
      {previewChannel && (
        <PlayerModal
          channel={previewChannel}
          baseUrl={baseUrl}
          onClose={() => setPreviewChannel(null)}
        />
      )}

      {showAddModal && (
        <ChannelModal
          initial={editingChannel}
          suggestedNumber={suggestedNumber}
          onSave={handleSaveChannel}
          onClose={() => {
            setShowAddModal(false);
            setEditingChannel(null);
          }}
        />
      )}

      {showImportModal && (
        <ImportModal onImported={loadAll} onClose={() => setShowImportModal(false)} />
      )}

      {showHdhrModal && (
        <HdhrImportModal onImported={loadAll} onClose={() => setShowHdhrModal(false)} />
      )}

      {(showChangePassword || (user.source === 'local' && user.mustChangePassword)) && (
        <ChangePasswordModal
          forced={user.source === 'local' && user.mustChangePassword}
          onUpdated={(updatedUser) => {
            setUser(updatedUser);
            setShowChangePassword(false);
            loadAll();
          }}
          onClose={
            user.source === 'local' && user.mustChangePassword
              ? undefined
              : () => setShowChangePassword(false)
          }
        />
      )}
    </div>
  );
}
