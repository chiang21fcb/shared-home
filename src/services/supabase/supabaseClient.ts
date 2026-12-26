import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cachedClient: SupabaseClient | null = null;
let cachedConfigKey: string | null = null;

export type SupabaseConfigStatus =
  | { configured: true; url: string; key: string }
  | { configured: false; reason: 'MISSING_CONFIG' | 'INVALID_CONFIG' };

function isValidSupabaseUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:') return true;
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function getSupabaseConfigStatus(): SupabaseConfigStatus {
  const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
  const pubKey =
    (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim() ||
    (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ||
    '';

  if (!url || !pubKey) {
    return { configured: false, reason: 'MISSING_CONFIG' };
  }

  // Runtime safety guardrail: refuse to initialize if a secret/service_role key was ever pasted accidentally.
  if (pubKey.startsWith('sb_secret_') || pubKey.includes('service_role')) {
    console.error('[shared-home] Refusing to initialize Supabase with a privileged server key.');
    return { configured: false, reason: 'INVALID_CONFIG' };
  }

  if (!isValidSupabaseUrl(url)) {
    console.error('[shared-home] Invalid Supabase URL protocol.');
    return { configured: false, reason: 'INVALID_CONFIG' };
  }

  return { configured: true, url, key: pubKey };
}

export function getSupabaseConfig(): { url: string; key: string } | null {
  const status = getSupabaseConfigStatus();
  return status.configured ? { url: status.url, key: status.key } : null;
}

export function isSupabaseConfigured(): boolean {
  return getSupabaseConfigStatus().configured;
}

export function getSupabaseClient(): SupabaseClient {
  const cfg = getSupabaseConfig();
  if (!cfg) {
    throw new Error('Supabase environment variables are not configured');
  }
  const keyTag = `${cfg.url}|${cfg.key.length}`;
  if (cachedClient && cachedConfigKey === keyTag) return cachedClient;
  cachedConfigKey = keyTag;
  cachedClient = createClient(cfg.url, cfg.key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      storageKey: 'shared-home-supabase-auth-v1',
    },
    realtime: {
      params: {
        eventsPerSecond: 4,
      },
    },
  });
  return cachedClient;
}

export function resetSupabaseClientForTests(): void {
  cachedClient = null;
  cachedConfigKey = null;
}

/**
 * Extracts a private invite token strictly from the URL fragment (#invite=...)
 * so tokens are never sent in HTTP Referer headers or server access logs.
 * Tokens are NEVER logged.
 */
export function extractInviteTokenFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const hash = window.location.hash || '';
  const match = hash.match(/(?:^#|&)invite=([^&]+)/);
  if (!match) return null;
  try {
    const token = decodeURIComponent(match[1]).trim();
    return token.length >= 16 ? token : null;
  } catch {
    return null;
  }
}

/**
 * Immediately wipes #invite=... from the address bar and session history
 * after a device has been bound or rejected so private tokens are not left visible.
 */
export function stripInviteTokenFromUrl(): void {
  if (typeof window === 'undefined') return;
  if (!window.location.hash.includes('invite=')) return;
  const cleanUrl = `${window.location.pathname}${window.location.search}`;
  window.history.replaceState(null, '', cleanUrl);
}
