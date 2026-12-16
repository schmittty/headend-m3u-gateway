import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { ActivityCategory, ActivityEntry, ActivityLevel } from './types.js';

const MAX_ENTRIES = 500;

export class ActivityLog {
  private readonly filePath: string;
  private entries: ActivityEntry[];

  constructor(dataDir: string) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.filePath = path.join(dataDir, 'activity.json');
    this.entries = this.load();
  }

  private load(): ActivityEntry[] {
    if (!fs.existsSync(this.filePath)) return [];
    try {
      const raw = fs.readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as ActivityEntry[]).slice(0, MAX_ENTRIES) : [];
    } catch {
      return [];
    }
  }

  private persist(): void {
    try {
      const tmp = `${this.filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.entries, null, 2), 'utf-8');
      fs.renameSync(tmp, this.filePath);
    } catch {
      // non-fatal
    }
  }

  record(input: {
    level?: ActivityLevel;
    category: ActivityCategory;
    actor: string;
    action: string;
    detail: string;
    ip?: string;
  }): ActivityEntry {
    const entry: ActivityEntry = {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      level: input.level ?? 'info',
      category: input.category,
      actor: input.actor || 'system',
      action: input.action,
      detail: input.detail,
      ip: input.ip,
    };
    this.entries.unshift(entry);
    if (this.entries.length > MAX_ENTRIES) {
      this.entries.length = MAX_ENTRIES;
    }
    this.persist();
    return entry;
  }

  list(options?: {
    level?: ActivityLevel;
    category?: ActivityCategory;
    search?: string;
    limit?: number;
  }): ActivityEntry[] {
    let items = this.entries;
    if (options?.level) {
      items = items.filter((e) => e.level === options.level);
    }
    if (options?.category) {
      items = items.filter((e) => e.category === options.category);
    }
    if (options?.search && options.search.trim()) {
      const q = options.search.trim().toLowerCase();
      items = items.filter(
        (e) =>
          e.action.toLowerCase().includes(q) ||
          e.detail.toLowerCase().includes(q) ||
          e.actor.toLowerCase().includes(q) ||
          e.category.toLowerCase().includes(q)
      );
    }
    const limit = Math.max(1, Math.min(MAX_ENTRIES, options?.limit ?? 150));
    return items.slice(0, limit);
  }
}
