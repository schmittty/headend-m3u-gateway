import React, { useCallback, useEffect, useState } from 'react';
import {
  UserPlus,
  Shield,
  Building2,
  CheckCircle2,
  AlertCircle,
  Pencil,
  Trash2,
  FlaskConical,
  X,
} from 'lucide-react';
import { api } from '../api';
import type {
  ActiveDirectoryConfig,
  ActiveDirectoryTestResult,
  PublicUser,
  UserRole,
} from '../types';

interface Props {
  currentUserId: string;
}

const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Admin',
  operator: 'Operator',
  viewer: 'Viewer',
};

function parseLines(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function formatTime(iso: string | null): string {
  if (!iso) return 'Never';
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

export const PeopleView: React.FC<Props> = ({ currentUserId }) => {
  const [subTab, setSubTab] = useState<'users' | 'ad'>('users');
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [adConfig, setAdConfig] = useState<ActiveDirectoryConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  // User modal state
  const [showUserModal, setShowUserModal] = useState(false);
  const [editingUser, setEditingUser] = useState<PublicUser | null>(null);
  const [uUsername, setUUsername] = useState('');
  const [uDisplayName, setUDisplayName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uRole, setURole] = useState<UserRole>('operator');
  const [uPassword, setUPassword] = useState('');
  const [uEnabled, setUEnabled] = useState(true);
  const [uMustChange, setUMustChange] = useState(true);
  const [uSaving, setUSaving] = useState(false);
  const [uError, setUError] = useState<string | null>(null);

  // AD form state
  const [adBindPassword, setAdBindPassword] = useState('');
  const [adAdminGroupsText, setAdAdminGroupsText] = useState('');
  const [adOperatorGroupsText, setAdOperatorGroupsText] = useState('');
  const [adViewerGroupsText, setAdViewerGroupsText] = useState('');
  const [adTestUsername, setAdTestUsername] = useState('');
  const [adSaving, setAdSaving] = useState(false);
  const [adTesting, setAdTesting] = useState(false);
  const [adTestResult, setAdTestResult] = useState<ActiveDirectoryTestResult | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [uRes, adRes] = await Promise.all([api.getUsers(), api.getAdConfig()]);
      setUsers(uRes.users);
      setAdConfig(adRes);
      setAdAdminGroupsText(adRes.adminGroups.join('\n'));
      setAdOperatorGroupsText(adRes.operatorGroups.join('\n'));
      setAdViewerGroupsText(adRes.viewerGroups.join('\n'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load users and Active Directory settings');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openCreateUser = () => {
    setEditingUser(null);
    setUUsername('');
    setUDisplayName('');
    setUEmail('');
    setURole('operator');
    setUPassword('');
    setUEnabled(true);
    setUMustChange(true);
    setUError(null);
    setShowUserModal(true);
  };

  const openEditUser = (u: PublicUser) => {
    setEditingUser(u);
    setUUsername(u.username);
    setUDisplayName(u.displayName);
    setUEmail(u.email);
    setURole(u.role);
    setUPassword('');
    setUEnabled(u.enabled);
    setUMustChange(u.mustChangePassword);
    setUError(null);
    setShowUserModal(true);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setUSaving(true);
    setUError(null);
    try {
      if (editingUser) {
        await api.updateUser(editingUser.id, {
          displayName: uDisplayName,
          email: uEmail,
          role: uRole,
          enabled: uEnabled,
          password: uPassword || undefined,
          mustChangePassword: editingUser.source === 'local' ? uMustChange : undefined,
        });
        setBanner(`Updated user "${editingUser.username}".`);
      } else {
        await api.createUser({
          username: uUsername,
          password: uPassword,
          displayName: uDisplayName,
          email: uEmail,
          role: uRole,
          mustChangePassword: uMustChange,
        });
        setBanner(`Created local user "${uUsername.trim().toLowerCase()}".`);
      }
      setShowUserModal(false);
      await loadData();
    } catch (err) {
      setUError(err instanceof Error ? err.message : 'Unable to save user');
    } finally {
      setUSaving(false);
    }
  };

  const handleDeleteUser = async (u: PublicUser) => {
    if (!window.confirm(`Delete user "${u.username}"? This cannot be undone.`)) return;
    setError(null);
    try {
      await api.deleteUser(u.id);
      setBanner(`Deleted user "${u.username}".`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete user');
    }
  };

  const handleSaveAd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adConfig) return;
    setAdSaving(true);
    setError(null);
    setBanner(null);
    try {
      const updated = await api.updateAdConfig({
        ...adConfig,
        adminGroups: parseLines(adAdminGroupsText),
        operatorGroups: parseLines(adOperatorGroupsText),
        viewerGroups: parseLines(adViewerGroupsText),
        bindPassword: adBindPassword || undefined,
      });
      setAdConfig(updated);
      setAdBindPassword('');
      setBanner('Active Directory settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save Active Directory settings');
    } finally {
      setAdSaving(false);
    }
  };

  const handleTestAd = async () => {
    if (!adConfig) return;
    setAdTesting(true);
    setAdTestResult(null);
    try {
      const res = await api.testAdConnection({
        ...adConfig,
        adminGroups: parseLines(adAdminGroupsText),
        operatorGroups: parseLines(adOperatorGroupsText),
        viewerGroups: parseLines(adViewerGroupsText),
        bindPassword: adBindPassword || undefined,
        testUsername: adTestUsername.trim() || undefined,
      });
      setAdTestResult(res);
    } catch (err) {
      setAdTestResult({
        ok: false,
        latencyMs: 0,
        steps: { connect: false, bind: false, searchBaseDn: false },
        message: 'Test request failed.',
        error: err instanceof Error ? err.message : 'Unknown error',
      });
    } finally {
      setAdTesting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">People</h1>
          <p className="mt-1 text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
            Manage local accounts, role permissions, and Active Directory (LDAP / LDAPS) authentication.
          </p>
        </div>
        {subTab === 'users' && (
          <button
            type="button"
            onClick={openCreateUser}
            className="gw-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
          >
            <UserPlus className="h-3.5 w-3.5" />
            Add local user
          </button>
        )}
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex items-center gap-2 border-b pb-2" style={{ borderColor: 'var(--border)' }}>
        <button
          type="button"
          onClick={() => setSubTab('users')}
          className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition"
          style={{
            backgroundColor: subTab === 'users' ? 'var(--bg-nav-active)' : 'transparent',
            color: subTab === 'users' ? 'var(--text-primary)' : 'var(--text-secondary)',
          }}
        >
          <Shield className="h-3.5 w-3.5" />
          Users &amp; Roles ({users.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('ad')}
          className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition"
          style={{
            backgroundColor: subTab === 'ad' ? 'var(--bg-nav-active)' : 'transparent',
            color: subTab === 'ad' ? 'var(--text-primary)' : 'var(--text-secondary)',
          }}
        >
          <Building2 className="h-3.5 w-3.5" />
          Active Directory (LDAP)
          {adConfig?.enabled && (
            <span
              className="rounded-full px-1.5 py-0.5 text-[10px] font-semibold"
              style={{ backgroundColor: 'var(--ok-bg)', color: 'var(--ok-text)' }}
            >
              Enabled
            </span>
          )}
        </button>
      </div>

      {error && (
        <div
          className="flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs"
          style={{
            backgroundColor: 'var(--danger-bg)',
            borderColor: 'var(--danger-border)',
            color: 'var(--danger-text)',
          }}
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {banner && (
        <div
          className="flex items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-xs"
          style={{
            backgroundColor: 'var(--ok-bg)',
            borderColor: 'var(--ok-border)',
            color: 'var(--ok-text)',
          }}
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {banner}
          </span>
          <button type="button" onClick={() => setBanner(null)} className="opacity-70 hover:opacity-100">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {loading ? (
        <div className="gw-card p-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
          Loading accounts...
        </div>
      ) : subTab === 'users' ? (
        <div className="space-y-5">
          <div className="gw-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead
                  className="border-b text-[11px] uppercase tracking-wider"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <tr>
                    <th className="px-4 py-3 font-medium">User</th>
                    <th className="px-4 py-3 font-medium">Source</th>
                    <th className="px-4 py-3 font-medium">Role</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Last sign-in</th>
                    <th className="px-4 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="px-4 py-3">
                        <div className="font-semibold">
                          {u.displayName || u.username}
                          {u.id === currentUserId && (
                            <span
                              className="ml-2 rounded px-1.5 py-0.5 text-[10px] font-medium"
                              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-text)' }}
                            >
                              You
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {u.username}
                          {u.email ? ` · ${u.email}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className="rounded px-2 py-0.5 text-[11px] font-medium"
                          style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
                        >
                          {u.source === 'ad' ? 'Active Directory' : 'Local'}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-medium">{ROLE_LABELS[u.role]}</td>
                      <td className="px-4 py-3">
                        <span
                          className="rounded-full px-2 py-0.5 text-[11px] font-medium"
                          style={
                            u.enabled
                              ? { backgroundColor: 'var(--ok-bg)', color: 'var(--ok-text)' }
                              : { backgroundColor: 'var(--danger-bg)', color: 'var(--danger-text)' }
                          }
                        >
                          {u.enabled ? 'Active' : 'Disabled'}
                        </span>
                        {u.mustChangePassword && (
                          <span
                            className="ml-1.5 rounded px-1.5 py-0.5 text-[10px]"
                            style={{ backgroundColor: 'var(--warn-bg)', color: 'var(--warn-text)' }}
                          >
                            Password change required
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3" style={{ color: 'var(--text-secondary)' }}>
                        {formatTime(u.lastLoginAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditUser(u)}
                            className="gw-btn-secondary p-1.5"
                            title="Edit user"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteUser(u)}
                            disabled={u.id === currentUserId}
                            className="gw-btn-danger p-1.5"
                            title="Delete user"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Role capabilities summary */}
          <div className="gw-card p-5">
            <h2 className="text-sm font-semibold">Role permissions</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-3 text-xs">
              <div className="rounded-md border p-3" style={{ borderColor: 'var(--border)' }}>
                <div className="font-semibold">Admin</div>
                <p className="mt-1 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  Full access to users, roles, Active Directory settings, system configuration, channels, streams, and logs.
                </p>
              </div>
              <div className="rounded-md border p-3" style={{ borderColor: 'var(--border)' }}>
                <div className="font-semibold">Operator</div>
                <p className="mt-1 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  Add, edit, import, probe, start, stop, and preview channels, plus view telemetry and activity logs.
                </p>
              </div>
              <div className="rounded-md border p-3" style={{ borderColor: 'var(--border)' }}>
                <div className="font-semibold">Viewer</div>
                <p className="mt-1 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  Read-only dashboard access: inspect live status, copy M3U/EPG URLs, and preview streams.
                </p>
              </div>
            </div>
          </div>
        </div>
      ) : (
        adConfig && (
          <form onSubmit={handleSaveAd} className="space-y-5">
            <div className="gw-card space-y-4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold">Active Directory / LDAP Connection</h2>
                  <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Authenticate staff against on-prem Active Directory over LDAPS or LDAP + StartTLS and map AD groups to roles.
                  </p>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={adConfig.enabled}
                    onChange={(e) => setAdConfig({ ...adConfig, enabled: e.target.checked })}
                    className="h-4 w-4 rounded"
                  />
                  Enable Active Directory sign-in
                </label>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium">LDAP / LDAPS Server URL</label>
                  <input
                    type="text"
                    value={adConfig.url}
                    onChange={(e) => setAdConfig({ ...adConfig, url: e.target.value })}
                    placeholder="ldaps://dc01.corp.local:636"
                    className="gw-input w-full px-3 py-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">AD Domain (for UPN sign-in)</label>
                  <input
                    type="text"
                    value={adConfig.domain}
                    onChange={(e) => setAdConfig({ ...adConfig, domain: e.target.value })}
                    placeholder="corp.local"
                    className="gw-input w-full px-3 py-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Base DN</label>
                  <input
                    type="text"
                    value={adConfig.baseDn}
                    onChange={(e) => setAdConfig({ ...adConfig, baseDn: e.target.value })}
                    placeholder="DC=corp,DC=local"
                    className="gw-input w-full px-3 py-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">User Search Filter</label>
                  <input
                    type="text"
                    value={adConfig.userFilter}
                    onChange={(e) => setAdConfig({ ...adConfig, userFilter: e.target.value })}
                    className="gw-input w-full px-3 py-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">
                    Service Bind DN <span style={{ color: 'var(--text-muted)' }}>(optional)</span>
                  </label>
                  <input
                    type="text"
                    value={adConfig.bindDn}
                    onChange={(e) => setAdConfig({ ...adConfig, bindDn: e.target.value })}
                    placeholder="CN=svc-iptv,OU=ServiceAccounts,DC=corp,DC=local"
                    className="gw-input w-full px-3 py-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">
                    Service Bind Password{' '}
                    {adConfig.hasBindPassword && (
                      <span style={{ color: 'var(--accent-text)' }}>(saved encrypted)</span>
                    )}
                  </label>
                  <input
                    type="password"
                    value={adBindPassword}
                    onChange={(e) => setAdBindPassword(e.target.value)}
                    placeholder={
                      adConfig.hasBindPassword
                        ? 'Leave blank to keep stored password'
                        : 'Optional service account password'
                    }
                    className="gw-input w-full px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-5 pt-1 text-xs">
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={adConfig.startTls}
                    onChange={(e) => setAdConfig({ ...adConfig, startTls: e.target.checked })}
                  />
                  Use StartTLS (for ldap:// port 389)
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={adConfig.tlsRejectUnauthorized}
                    onChange={(e) =>
                      setAdConfig({ ...adConfig, tlsRejectUnauthorized: e.target.checked })
                    }
                  />
                  Verify TLS certificate
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={adConfig.allowLocalFallback}
                    onChange={(e) =>
                      setAdConfig({ ...adConfig, allowLocalFallback: e.target.checked })
                    }
                  />
                  Allow local break-glass accounts (recommended)
                </label>
              </div>
            </div>

            <div className="gw-card space-y-4 p-5">
              <div>
                <h2 className="text-sm font-semibold">Group-to-Role Mapping</h2>
                <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Enter one Active Directory group CN or full DN per line. Highest matching role wins (Admin &gt; Operator &gt; Viewer).
                </p>
              </div>

              <div className="grid gap-4 md:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium">Admin Groups</label>
                  <textarea
                    rows={3}
                    value={adAdminGroupsText}
                    onChange={(e) => setAdAdminGroupsText(e.target.value)}
                    placeholder={'IPTV-Admins\nCN=Network Admins,OU=Groups,DC=corp,DC=local'}
                    className="gw-input w-full p-2.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Operator Groups</label>
                  <textarea
                    rows={3}
                    value={adOperatorGroupsText}
                    onChange={(e) => setAdOperatorGroupsText(e.target.value)}
                    placeholder={'IPTV-Operators\nBroadcast-Techs'}
                    className="gw-input w-full p-2.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Viewer Groups</label>
                  <textarea
                    rows={3}
                    value={adViewerGroupsText}
                    onChange={(e) => setAdViewerGroupsText(e.target.value)}
                    placeholder={'IPTV-Viewers'}
                    className="gw-input w-full p-2.5 font-mono text-xs"
                  />
                </div>
              </div>

              <div className="max-w-xs">
                <label className="mb-1 block text-xs font-medium">
                  Default role if AD user matches no group
                </label>
                <select
                  value={adConfig.defaultRole}
                  onChange={(e) =>
                    setAdConfig({
                      ...adConfig,
                      defaultRole: e.target.value as ActiveDirectoryConfig['defaultRole'],
                    })
                  }
                  className="gw-input w-full px-3 py-2 text-xs"
                >
                  <option value="none">Deny sign-in (recommended)</option>
                  <option value="viewer">Viewer (read-only)</option>
                  <option value="operator">Operator</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
            </div>

            {/* Test Connection & Save */}
            <div className="gw-card space-y-4 p-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="w-full sm:w-72">
                  <label className="mb-1 block text-xs font-medium">
                    Optional test username (checks group mapping)
                  </label>
                  <input
                    type="text"
                    value={adTestUsername}
                    onChange={(e) => setAdTestUsername(e.target.value)}
                    placeholder="e.g. jsmith"
                    className="gw-input w-full px-3 py-2 text-xs"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleTestAd}
                    disabled={adTesting}
                    className="gw-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
                  >
                    <FlaskConical className="h-3.5 w-3.5" />
                    {adTesting ? 'Testing...' : 'Test connection'}
                  </button>
                  <button type="submit" disabled={adSaving} className="gw-btn-primary px-4 py-2 text-xs">
                    {adSaving ? 'Saving...' : 'Save AD settings'}
                  </button>
                </div>
              </div>

              {adTestResult && (
                <div
                  className="rounded-md border p-3.5 text-xs"
                  style={{
                    backgroundColor: adTestResult.ok ? 'var(--ok-bg)' : 'var(--danger-bg)',
                    borderColor: adTestResult.ok ? 'var(--ok-border)' : 'var(--danger-border)',
                    color: adTestResult.ok ? 'var(--ok-text)' : 'var(--danger-text)',
                  }}
                >
                  <div className="font-semibold">
                    {adTestResult.message} ({adTestResult.latencyMs} ms)
                  </div>
                  {adTestResult.error && <div className="mt-1 font-mono text-[11px]">{adTestResult.error}</div>}
                  {adTestResult.sampleUser && (
                    <div className="mt-2 space-y-0.5 text-[11px]">
                      <div>
                        Matched DN: <code className="font-mono">{adTestResult.sampleUser.dn}</code>
                      </div>
                      <div>
                        Mapped Role:{' '}
                        <strong>{adTestResult.sampleUser.mappedRole || 'Denied (no group match)'}</strong>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </form>
        )
      )}

      {/* Create / Edit Local User Modal */}
      {showUserModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="gw-card w-full max-w-md shadow-2xl">
            <div
              className="flex items-center justify-between border-b px-5 py-4"
              style={{ borderColor: 'var(--border)' }}
            >
              <h3 className="text-sm font-semibold">
                {editingUser ? `Edit user: ${editingUser.username}` : 'Add local user'}
              </h3>
              <button
                type="button"
                onClick={() => setShowUserModal(false)}
                className="rounded p-1"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveUser} className="space-y-4 p-5">
              {uError && (
                <div
                  className="rounded-md border px-3 py-2 text-xs"
                  style={{
                    backgroundColor: 'var(--danger-bg)',
                    borderColor: 'var(--danger-border)',
                    color: 'var(--danger-text)',
                  }}
                >
                  {uError}
                </div>
              )}

              {!editingUser && (
                <div>
                  <label className="mb-1 block text-xs font-medium">Username</label>
                  <input
                    type="text"
                    value={uUsername}
                    onChange={(e) => setUUsername(e.target.value)}
                    placeholder="e.g. jsmith"
                    className="gw-input w-full px-3 py-2 text-sm"
                    required
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium">Display name</label>
                <input
                  type="text"
                  value={uDisplayName}
                  onChange={(e) => setUDisplayName(e.target.value)}
                  placeholder="Jane Smith"
                  className="gw-input w-full px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium">Email (optional)</label>
                <input
                  type="email"
                  value={uEmail}
                  onChange={(e) => setUEmail(e.target.value)}
                  placeholder="jane@example.com"
                  className="gw-input w-full px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium">Role</label>
                <select
                  value={uRole}
                  onChange={(e) => setURole(e.target.value as UserRole)}
                  className="gw-input w-full px-3 py-2 text-sm"
                >
                  <option value="admin">Admin — full access</option>
                  <option value="operator">Operator — manage channels &amp; streams</option>
                  <option value="viewer">Viewer — read-only &amp; preview</option>
                </select>
              </div>

              {(!editingUser || editingUser.source === 'local') && (
                <div>
                  <label className="mb-1 block text-xs font-medium">
                    {editingUser ? 'Reset password (leave blank to keep current)' : 'Initial password'}
                  </label>
                  <input
                    type="password"
                    value={uPassword}
                    onChange={(e) => setUPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="gw-input w-full px-3 py-2 text-sm"
                    required={!editingUser}
                  />
                </div>
              )}

              <div className="space-y-2 text-xs">
                {editingUser && (
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={uEnabled}
                      onChange={(e) => setUEnabled(e.target.checked)}
                    />
                    Account enabled
                  </label>
                )}
                {(!editingUser || editingUser.source === 'local') && (
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={uMustChange}
                      onChange={(e) => setUMustChange(e.target.checked)}
                    />
                    Require password change at next sign-in
                  </label>
                )}
              </div>

              <div
                className="flex justify-end gap-2 border-t pt-4"
                style={{ borderColor: 'var(--border)' }}
              >
                <button
                  type="button"
                  onClick={() => setShowUserModal(false)}
                  className="gw-btn-secondary px-3.5 py-2 text-xs"
                >
                  Cancel
                </button>
                <button type="submit" disabled={uSaving} className="gw-btn-primary px-4 py-2 text-xs">
                  {uSaving ? 'Saving...' : editingUser ? 'Save changes' : 'Create user'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
