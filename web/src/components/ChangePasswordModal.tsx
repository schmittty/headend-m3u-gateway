import React, { useState } from 'react';
import { X, KeyRound, AlertCircle } from 'lucide-react';
import { api } from '../api';
import type { PublicUser } from '../types';

interface Props {
  forced?: boolean;
  onUpdated: (user: PublicUser) => void;
  onClose?: () => void;
}

export const ChangePasswordModal: React.FC<Props> = ({ forced = false, onUpdated, onClose }) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New passwords do not match.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await api.changePassword(currentPassword, newPassword);
      onUpdated(res.user);
      onClose?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update password');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="password-modal-title"
    >
      <div className="gw-card w-full max-w-md shadow-2xl">
        <div
          className="flex items-center justify-between border-b px-5 py-4"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4" style={{ color: 'var(--accent-text)' }} aria-hidden="true" />
            <h3 id="password-modal-title" className="text-sm font-semibold">
              {forced ? 'Set a new password' : 'Change password'}
            </h3>
          </div>
          {!forced && onClose && (
            <button
              onClick={onClose}
              className="rounded p-1 transition hover:opacity-80"
              style={{ color: 'var(--text-muted)' }}
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {forced && (
            <div
              className="rounded-md border px-3 py-2 text-xs"
              style={{
                backgroundColor: 'var(--warn-bg)',
                borderColor: 'var(--warn-border)',
                color: 'var(--warn-text)',
              }}
            >
              You must choose a new password before continuing.
            </div>
          )}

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
            <label className="mb-1.5 block text-xs font-medium">Current password</label>
            <input
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="gw-input w-full px-3 py-2 text-sm"
              required
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium">New password</label>
            <input
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Minimum 6 characters"
              className="gw-input w-full px-3 py-2 text-sm"
              required
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium">Confirm new password</label>
            <input
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="gw-input w-full px-3 py-2 text-sm"
              required
            />
          </div>

          <div
            className="flex justify-end gap-2 border-t pt-4"
            style={{ borderColor: 'var(--border)' }}
          >
            {!forced && onClose && (
              <button
                type="button"
                onClick={onClose}
                className="gw-btn-secondary px-3.5 py-2 text-xs"
              >
                Cancel
              </button>
            )}
            <button type="submit" disabled={saving} className="gw-btn-primary px-4 py-2 text-xs">
              {saving ? 'Updating...' : 'Update password'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
