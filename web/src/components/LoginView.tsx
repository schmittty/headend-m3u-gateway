import React, { useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { api } from '../api';
import type { BrandingInfo, PublicUser } from '../types';
import type { ThemePreference } from '../theme';
import { BrandMark } from './BrandMark';

interface Props {
  branding: BrandingInfo;
  adEnabled: boolean;
  adDomain: string;
  themePreference: ThemePreference;
  onChangeTheme: (pref: ThemePreference) => void;
  onSuccess: (user: PublicUser, branding: BrandingInfo) => void;
}

export const LoginView: React.FC<Props> = ({
  branding,
  adEnabled,
  adDomain,
  themePreference,
  onChangeTheme,
  onSuccess,
}) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError('Enter your username and password.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.login(username.trim(), password);
      onSuccess(res.user, res.branding);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="flex min-h-screen flex-col lg:flex-row"
      style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)' }}
    >
      {/* Left branding hero canvas */}
      <div className="relative flex flex-1 flex-col justify-between p-8 sm:p-12 lg:p-14">
        <div className="max-w-xl">
          <BrandMark size="lg" logoUrl={branding.logoUrl} />
          <h1 className="mt-6 text-3xl font-bold tracking-tight sm:text-4xl">
            {branding.serverName}
          </h1>
          {branding.serverSubtitle && (
            <p className="mt-2.5 text-sm leading-relaxed sm:text-base" style={{ color: 'var(--text-secondary)' }}>
              {branding.serverSubtitle}
            </p>
          )}
        </div>

        <div className="mt-12 flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
          <span>{branding.footerText || branding.serverName}</span>
        </div>

        {/* Subtle two-tone bottom edge accent matching reference */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex h-[3px]">
          <div className="w-[22%]" style={{ backgroundColor: 'var(--focus-ring)' }} />
          <div className="flex-1" style={{ backgroundColor: 'var(--accent)' }} />
        </div>
      </div>

      {/* Right sign-in panel */}
      <div
        className="relative flex w-full flex-col justify-center border-t px-7 py-12 sm:px-10 lg:w-[340px] lg:shrink-0 lg:border-l lg:border-t-0 xl:w-[380px]"
        style={{
          backgroundColor: 'var(--bg-login-panel)',
          borderColor: 'var(--border)',
        }}
      >
        <div className="absolute right-5 top-5 flex items-center gap-2">
          <label htmlFor="login-theme" className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            Appearance
          </label>
          <select
            id="login-theme"
            value={themePreference}
            onChange={(e) => onChangeTheme(e.target.value as ThemePreference)}
            className="gw-input px-2 py-1 text-xs"
          >
            <option value="system">Match system</option>
            <option value="dark">Dark</option>
            <option value="light">Light</option>
          </select>
        </div>

        <div className="mx-auto w-full max-w-xs">
          <h2 className="text-lg font-semibold tracking-tight">Sign in</h2>

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            {error && (
              <div
                className="flex items-start gap-2 rounded-md border px-3 py-2 text-xs"
                style={{
                  backgroundColor: 'var(--danger-bg)',
                  borderColor: 'var(--danger-border)',
                  color: 'var(--danger-text)',
                }}
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div>
              <label htmlFor="login-username" className="mb-1.5 block text-xs font-medium">
                Username
              </label>
              <input
                id="login-username"
                type="text"
                autoComplete="username"
                autoFocus
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={adEnabled && adDomain ? `username or user@${adDomain}` : ''}
                className="gw-input w-full px-3 py-2 text-sm"
                required
              />
            </div>

            <div>
              <label htmlFor="login-password" className="mb-1.5 block text-xs font-medium">
                Password
              </label>
              <input
                id="login-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="gw-input w-full px-3 py-2 text-sm"
                required
              />
            </div>

            <div className="pt-1">
              <button
                type="submit"
                disabled={submitting}
                className="gw-btn-primary px-4 py-2 text-xs"
              >
                {submitting ? 'Signing in...' : 'Sign in'}
              </button>
            </div>
          </form>

          {branding.loginNotice && (
            <p className="mt-4 text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              {branding.loginNotice}
            </p>
          )}
          {adEnabled && (
            <p className="mt-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Active Directory sign-in enabled{adDomain ? ` (${adDomain})` : ''}.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
