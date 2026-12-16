import { Client } from 'ldapts';
import type {
  ActiveDirectoryConfig,
  ActiveDirectoryTestResult,
  UserRole,
} from './types.js';

/**
 * Escapes special characters in an LDAP search filter value per RFC 4515.
 */
export function escapeLdapFilterValue(input: string): string {
  return input
    .replace(/\\/g, '\\5c')
    .replace(/\*/g, '\\2a')
    .replace(/\(/g, '\\28')
    .replace(/\)/g, '\\29')
    .replace(/\0/g, '\\00');
}

function extractCn(dn: string): string {
  const match = dn.match(/^cn=([^,]+)/i);
  return match ? match[1].trim().toLowerCase() : dn.trim().toLowerCase();
}

function groupMatches(userGroupDns: string[], configuredGroups: string[]): boolean {
  if (configuredGroups.length === 0 || userGroupDns.length === 0) return false;
  const userDnSet = new Set(userGroupDns.map((g) => g.trim().toLowerCase()));
  const userCnSet = new Set(userGroupDns.map(extractCn));

  for (const target of configuredGroups) {
    const norm = target.trim().toLowerCase();
    if (!norm) continue;
    if (userDnSet.has(norm) || userCnSet.has(norm) || userCnSet.has(extractCn(norm))) {
      return true;
    }
  }
  return false;
}

export function resolveRoleFromGroups(groups: string[], config: ActiveDirectoryConfig): UserRole | null {
  if (groupMatches(groups, config.adminGroups)) return 'admin';
  if (groupMatches(groups, config.operatorGroups)) return 'operator';
  if (groupMatches(groups, config.viewerGroups)) return 'viewer';
  if (config.defaultRole !== 'none') return config.defaultRole;
  return null;
}

function normalizeMemberOf(raw: unknown): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.map((x) => String(x));
  return [String(raw)];
}

function createLdapClient(config: ActiveDirectoryConfig): Client {
  return new Client({
    url: config.url,
    timeout: 7000,
    connectTimeout: 7000,
    tlsOptions: {
      rejectUnauthorized: config.tlsRejectUnauthorized,
    },
  });
}

function buildDirectBindIdentity(username: string, domain: string): string {
  const clean = username.trim();
  if (clean.includes('@') || clean.includes('\\') || clean.includes('=')) {
    return clean;
  }
  if (domain.trim()) {
    return `${clean}@${domain.trim()}`;
  }
  return clean;
}

function buildUserSearchFilter(template: string, username: string): string {
  const escaped = escapeLdapFilterValue(username.trim());
  const base = template.trim() || '(|(sAMAccountName={{username}})(userPrincipalName={{username}}))';
  return base.replace(/\{\{\s*username\s*\}\}/g, escaped);
}

export interface AdAuthSuccess {
  ok: true;
  username: string;
  displayName: string;
  email: string;
  role: UserRole;
  groups: string[];
}

export interface AdAuthFailure {
  ok: false;
  reason: 'not_configured' | 'invalid_credentials' | 'no_role' | 'unreachable';
  message: string;
}

export type AdAuthResult = AdAuthSuccess | AdAuthFailure;

export async function authenticateActiveDirectory(
  config: ActiveDirectoryConfig,
  bindPassword: string,
  username: string,
  password: string
): Promise<AdAuthResult> {
  if (!config.enabled || !config.url || !config.baseDn) {
    return { ok: false, reason: 'not_configured', message: 'Active Directory is not configured' };
  }
  if (!password) {
    return { ok: false, reason: 'invalid_credentials', message: 'Password is required' };
  }

  const client = createLdapClient(config);

  try {
    if (config.startTls && config.url.toLowerCase().startsWith('ldap://')) {
      await client.startTLS({ rejectUnauthorized: config.tlsRejectUnauthorized });
    }

    let userDn = '';
    let displayName = username;
    let email = '';
    let groups: string[] = [];
    let resolvedUsername = username.trim().toLowerCase();

    if (config.bindDn) {
      // Mode 1: Service account lookup -> verify user credentials via bind
      await client.bind(config.bindDn, bindPassword);
      const filter = buildUserSearchFilter(config.userFilter, username);
      const { searchEntries } = await client.search(config.baseDn, {
        scope: 'sub',
        filter,
        attributes: ['dn', 'cn', 'displayName', 'mail', 'sAMAccountName', 'userPrincipalName', 'memberOf'],
        sizeLimit: 2,
      });

      if (searchEntries.length !== 1) {
        return { ok: false, reason: 'invalid_credentials', message: 'Invalid username or password' };
      }

      const entry = searchEntries[0];
      userDn = entry.dn;
      displayName = String(entry.displayName || entry.cn || username);
      email = String(entry.mail || entry.userPrincipalName || '');
      groups = normalizeMemberOf(entry.memberOf);
      if (entry.sAMAccountName) {
        resolvedUsername = String(entry.sAMAccountName).toLowerCase();
      }

      // Bind as the actual user to verify their password
      const userClient = createLdapClient(config);
      try {
        if (config.startTls && config.url.toLowerCase().startsWith('ldap://')) {
          await userClient.startTLS({ rejectUnauthorized: config.tlsRejectUnauthorized });
        }
        await userClient.bind(userDn, password);
      } catch {
        return { ok: false, reason: 'invalid_credentials', message: 'Invalid username or password' };
      } finally {
        await userClient.unbind().catch(() => {});
      }
    } else {
      // Mode 2: Direct UPN / DN bind as the user, then read own directory entry
      const bindIdentity = buildDirectBindIdentity(username, config.domain);
      try {
        await client.bind(bindIdentity, password);
      } catch {
        return { ok: false, reason: 'invalid_credentials', message: 'Invalid username or password' };
      }

      const filter = buildUserSearchFilter(config.userFilter, username);
      const { searchEntries } = await client.search(config.baseDn, {
        scope: 'sub',
        filter,
        attributes: ['dn', 'cn', 'displayName', 'mail', 'sAMAccountName', 'userPrincipalName', 'memberOf'],
        sizeLimit: 2,
      });

      if (searchEntries.length >= 1) {
        const entry = searchEntries[0];
        displayName = String(entry.displayName || entry.cn || username);
        email = String(entry.mail || entry.userPrincipalName || '');
        groups = normalizeMemberOf(entry.memberOf);
        if (entry.sAMAccountName) {
          resolvedUsername = String(entry.sAMAccountName).toLowerCase();
        }
      }
    }

    const role = resolveRoleFromGroups(groups, config);
    if (!role) {
      return {
        ok: false,
        reason: 'no_role',
        message: 'Your Active Directory account is not a member of an authorized group for this gateway.',
      };
    }

    return {
      ok: true,
      username: resolvedUsername,
      displayName,
      email,
      role,
      groups,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to reach Active Directory server';
    return {
      ok: false,
      reason: 'unreachable',
      message,
    };
  } finally {
    await client.unbind().catch(() => {});
  }
}

export async function testActiveDirectoryConnection(
  config: ActiveDirectoryConfig,
  bindPassword: string,
  testUsername?: string
): Promise<ActiveDirectoryTestResult> {
  const started = Date.now();
  const steps = { connect: false, bind: false, searchBaseDn: false };

  if (!config.url) {
    return {
      ok: false,
      latencyMs: 0,
      steps,
      message: 'LDAP / LDAPS Server URL is required.',
      error: 'Missing LDAP URL',
    };
  }

  const client = createLdapClient(config);

  try {
    if (config.startTls && config.url.toLowerCase().startsWith('ldap://')) {
      await client.startTLS({ rejectUnauthorized: config.tlsRejectUnauthorized });
    }
    steps.connect = true;

    if (config.bindDn) {
      await client.bind(config.bindDn, bindPassword);
      steps.bind = true;
    } else {
      // Anonymous rootDSE probe when no service bind DN is provided
      await client.search('', {
        scope: 'base',
        filter: '(objectClass=*)',
        attributes: ['defaultNamingContext', 'dnsHostName'],
      });
      steps.bind = true;
    }

    if (config.baseDn) {
      await client.search(config.baseDn, {
        scope: 'base',
        filter: '(objectClass=*)',
        attributes: ['dn'],
        sizeLimit: 1,
      });
      steps.searchBaseDn = true;
    }

    let sampleUser: ActiveDirectoryTestResult['sampleUser'];
    if (testUsername && testUsername.trim() && config.baseDn && config.bindDn) {
      const filter = buildUserSearchFilter(config.userFilter, testUsername.trim());
      const { searchEntries } = await client.search(config.baseDn, {
        scope: 'sub',
        filter,
        attributes: ['dn', 'cn', 'displayName', 'memberOf'],
        sizeLimit: 1,
      });
      if (searchEntries.length === 1) {
        const entry = searchEntries[0];
        const groups = normalizeMemberOf(entry.memberOf);
        sampleUser = {
          dn: entry.dn,
          displayName: String(entry.displayName || entry.cn || testUsername),
          groups,
          mappedRole: resolveRoleFromGroups(groups, config),
        };
      }
    }

    return {
      ok: true,
      latencyMs: Date.now() - started,
      steps,
      message: config.bindDn
        ? 'Connected, service bind succeeded, and Base DN is reachable.'
        : 'Connected to LDAP server (direct user UPN bind mode — configure a Service Bind DN to test group lookup).',
      sampleUser,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      latencyMs: Date.now() - started,
      steps,
      message: 'Active Directory connection test failed.',
      error: message,
    };
  } finally {
    await client.unbind().catch(() => {});
  }
}
