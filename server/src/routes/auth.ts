import { Router } from 'express';
import type { AuthStore } from '../authStore.js';
import type { ConfigStore } from '../store.js';
import type { ActivityLog } from '../activityLog.js';
import { authenticateActiveDirectory, testActiveDirectoryConnection } from '../ldapAuth.js';
import {
  clearSessionCookie,
  getClientIp,
  requireAuth,
  requireRole,
  setSessionCookie,
  type AuthenticatedRequest,
} from '../authMiddleware.js';
import type { PublicUser, UserRole } from '../types.js';

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const VALID_ROLES: UserRole[] = ['admin', 'operator', 'viewer'];

export function createAuthRouter(
  authStore: AuthStore,
  configStore: ConfigStore,
  activity: ActivityLog
): Router {
  const router = Router();
  const failedAttempts = new Map<string, RateLimitBucket>();

  function checkRateLimit(key: string): boolean {
    const now = Date.now();
    const cur = failedAttempts.get(key);
    if (!cur || cur.resetAt <= now) return true;
    return cur.count < 15;
  }

  function recordFailure(key: string): void {
    const now = Date.now();
    const cur = failedAttempts.get(key);
    if (!cur || cur.resetAt <= now) {
      failedAttempts.set(key, { count: 1, resetAt: now + 5 * 60 * 1000 });
    } else {
      cur.count += 1;
    }
  }

  function clearFailures(key: string): void {
    failedAttempts.delete(key);
  }

  // Public: returns current auth state + UI branding so the login page renders immediately
  router.get('/auth/me', (req: AuthenticatedRequest, res) => {
    const ad = authStore.getActiveDirectoryConfigPublic();
    res.json({
      authenticated: Boolean(req.user),
      user: req.user ?? null,
      branding: configStore.getBranding(),
      adEnabled: ad.enabled,
      adDomain: ad.enabled ? ad.domain : '',
    });
  });

  // Public: local + Active Directory sign-in
  router.post('/auth/login', async (req: AuthenticatedRequest, res) => {
    const ip = getClientIp(req);
    const rawUsername = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!rawUsername || !password) {
      res.status(400).json({ error: 'Username and password are required' });
      return;
    }

    const rateKey = `${ip}|${rawUsername.toLowerCase()}`;
    if (!checkRateLimit(rateKey)) {
      res.status(429).json({ error: 'Too many failed sign-in attempts. Try again in a few minutes.' });
      return;
    }

    const adConfig = authStore.getActiveDirectoryConfigRaw();
    let authenticatedUser: PublicUser | null = null;
    let authMethod: 'local' | 'ad' = 'local';
    let explicitAdError: string | null = null;

    // 1. Try local user first if it exists locally and local fallback (or AD disabled) allows it
    const existingLocal = authStore.findStoredByUsername(rawUsername);
    const shouldTryLocalFirst =
      !adConfig.enabled || (existingLocal?.source === 'local' && adConfig.allowLocalFallback);

    if (shouldTryLocalFirst) {
      authenticatedUser = authStore.authenticateLocal(rawUsername, password);
      if (authenticatedUser) {
        authMethod = 'local';
      }
    }

    // 2. If not authenticated locally and Active Directory is enabled, try LDAP/LDAPS
    if (!authenticatedUser && adConfig.enabled) {
      const bindPassword = authStore.getActiveDirectoryBindPassword();
      const adResult = await authenticateActiveDirectory(adConfig, bindPassword, rawUsername, password);
      if (adResult.ok) {
        try {
          authenticatedUser = authStore.upsertAdUser({
            username: adResult.username,
            displayName: adResult.displayName,
            email: adResult.email,
            role: adResult.role,
          });
          authMethod = 'ad';
        } catch (err) {
          explicitAdError = err instanceof Error ? err.message : 'Account is disabled';
        }
      } else if (adResult.reason === 'no_role') {
        explicitAdError = adResult.message;
      } else if (adResult.reason === 'unreachable') {
        activity.record({
          level: 'error',
          category: 'auth',
          actor: rawUsername,
          action: 'Active Directory unreachable',
          detail: adResult.message,
          ip,
        });
        // Fallback to local if configured and not already tried
        if (!shouldTryLocalFirst && adConfig.allowLocalFallback) {
          authenticatedUser = authStore.authenticateLocal(rawUsername, password);
          if (authenticatedUser) authMethod = 'local';
        }
      }
    }

    if (!authenticatedUser) {
      recordFailure(rateKey);
      activity.record({
        level: 'warning',
        category: 'auth',
        actor: rawUsername,
        action: 'Sign-in failed',
        detail: explicitAdError || 'Invalid username or password',
        ip,
      });
      res.status(401).json({ error: explicitAdError || 'Invalid username or password' });
      return;
    }

    clearFailures(rateKey);
    const session = authStore.createSession(authenticatedUser.id);
    setSessionCookie(req, res, session.token);

    activity.record({
      level: 'info',
      category: 'auth',
      actor: authenticatedUser.username,
      action: 'Signed in',
      detail: `Signed in via ${authMethod === 'ad' ? 'Active Directory' : 'local account'} (${authenticatedUser.role})`,
      ip,
    });

    res.json({
      user: authenticatedUser,
      branding: configStore.getBranding(),
    });
  });

  // Public: logout
  router.post('/auth/logout', (req: AuthenticatedRequest, res) => {
    const actor = req.user?.username;
    if (req.sessionToken) {
      authStore.revokeSession(req.sessionToken);
    }
    clearSessionCookie(res);
    if (actor) {
      activity.record({
        level: 'info',
        category: 'auth',
        actor,
        action: 'Signed out',
        detail: 'Session ended',
        ip: getClientIp(req),
      });
    }
    res.json({ ok: true });
  });

  // Authenticated: change own password (local users)
  router.post('/auth/change-password', requireAuth, (req: AuthenticatedRequest, res) => {
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    try {
      const updated = authStore.changeOwnPassword(req.user!.id, currentPassword, newPassword);
      activity.record({
        level: 'info',
        category: 'auth',
        actor: updated.username,
        action: 'Password changed',
        detail: 'Updated own account password',
        ip: getClientIp(req),
      });
      res.json({ user: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to change password' });
    }
  });

  // Admin: Users & Roles management
  router.get('/users', requireRole('admin'), (_req, res) => {
    res.json({ users: authStore.listUsers() });
  });

  router.post('/users', requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const role = req.body?.role as UserRole;
    if (!VALID_ROLES.includes(role)) {
      res.status(400).json({ error: 'Role must be admin, operator, or viewer' });
      return;
    }
    try {
      const created = authStore.createLocalUser({
        username: String(req.body?.username || ''),
        password: String(req.body?.password || ''),
        displayName: typeof req.body?.displayName === 'string' ? req.body.displayName : undefined,
        email: typeof req.body?.email === 'string' ? req.body.email : undefined,
        role,
        mustChangePassword: Boolean(req.body?.mustChangePassword),
      });
      activity.record({
        level: 'info',
        category: 'user',
        actor: req.user!.username,
        action: 'User created',
        detail: `Created local user "${created.username}" (${created.role})`,
        ip: getClientIp(req),
      });
      res.status(201).json(created);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create user' });
    }
  });

  router.put('/users/:id', requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id);
    if (req.body?.role !== undefined && !VALID_ROLES.includes(req.body.role)) {
      res.status(400).json({ error: 'Role must be admin, operator, or viewer' });
      return;
    }
    try {
      const updated = authStore.updateUser(id, {
        displayName: typeof req.body?.displayName === 'string' ? req.body.displayName : undefined,
        email: typeof req.body?.email === 'string' ? req.body.email : undefined,
        role: req.body?.role,
        enabled: req.body?.enabled !== undefined ? Boolean(req.body.enabled) : undefined,
        password: typeof req.body?.password === 'string' ? req.body.password : undefined,
        mustChangePassword:
          req.body?.mustChangePassword !== undefined ? Boolean(req.body.mustChangePassword) : undefined,
      });
      activity.record({
        level: 'info',
        category: 'user',
        actor: req.user!.username,
        action: 'User updated',
        detail: `Updated "${updated.username}" (role: ${updated.role}, enabled: ${updated.enabled})`,
        ip: getClientIp(req),
      });
      res.json(updated);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update user';
      res.status(msg === 'User not found' ? 404 : 400).json({ error: msg });
    }
  });

  router.delete('/users/:id', requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id);
    if (id === req.user!.id) {
      res.status(400).json({ error: 'You cannot delete your own currently signed-in account' });
      return;
    }
    try {
      const target = authStore.getUserById(id);
      const deleted = authStore.deleteUser(id);
      if (!deleted) {
        res.status(404).json({ error: 'User not found' });
        return;
      }
      activity.record({
        level: 'warning',
        category: 'user',
        actor: req.user!.username,
        action: 'User deleted',
        detail: `Deleted user "${target?.username || id}"`,
        ip: getClientIp(req),
      });
      res.json({ deleted: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete user' });
    }
  });

  // Admin: Active Directory / LDAP configuration & connection testing
  router.get('/auth/ad', requireRole('admin'), (_req, res) => {
    res.json(authStore.getActiveDirectoryConfigPublic());
  });

  router.put('/auth/ad', requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const updated = authStore.updateActiveDirectoryConfig(req.body || {});
    activity.record({
      level: 'info',
      category: 'system',
      actor: req.user!.username,
      action: 'Active Directory updated',
      detail: `AD ${updated.enabled ? 'enabled' : 'disabled'} (${updated.url || 'no server URL'})`,
      ip: getClientIp(req),
    });
    res.json(updated);
  });

  router.post('/auth/ad/test', requireRole('admin'), async (req: AuthenticatedRequest, res) => {
    const savedRaw = authStore.getActiveDirectoryConfigRaw();
    const body = req.body || {};
    const draftConfig = {
      ...savedRaw,
      url: typeof body.url === 'string' ? body.url.trim() : savedRaw.url,
      startTls: body.startTls !== undefined ? Boolean(body.startTls) : savedRaw.startTls,
      tlsRejectUnauthorized:
        body.tlsRejectUnauthorized !== undefined
          ? Boolean(body.tlsRejectUnauthorized)
          : savedRaw.tlsRejectUnauthorized,
      domain: typeof body.domain === 'string' ? body.domain.trim() : savedRaw.domain,
      baseDn: typeof body.baseDn === 'string' ? body.baseDn.trim() : savedRaw.baseDn,
      bindDn: typeof body.bindDn === 'string' ? body.bindDn.trim() : savedRaw.bindDn,
      userFilter: typeof body.userFilter === 'string' && body.userFilter.trim() ? body.userFilter.trim() : savedRaw.userFilter,
      adminGroups: Array.isArray(body.adminGroups) ? body.adminGroups : savedRaw.adminGroups,
      operatorGroups: Array.isArray(body.operatorGroups) ? body.operatorGroups : savedRaw.operatorGroups,
      viewerGroups: Array.isArray(body.viewerGroups) ? body.viewerGroups : savedRaw.viewerGroups,
      defaultRole: body.defaultRole ?? savedRaw.defaultRole,
    };

    const bindPassword =
      typeof body.bindPassword === 'string' && body.bindPassword.length > 0
        ? body.bindPassword
        : authStore.getActiveDirectoryBindPassword();
    const testUsername = typeof body.testUsername === 'string' ? body.testUsername.trim() : undefined;

    const result = await testActiveDirectoryConnection(draftConfig, bindPassword, testUsername);
    activity.record({
      level: result.ok ? 'info' : 'warning',
      category: 'system',
      actor: req.user!.username,
      action: 'Active Directory test',
      detail: result.ok ? result.message : `${result.message} (${result.error || 'unknown error'})`,
      ip: getClientIp(req),
    });
    res.json(result);
  });

  return router;
}
