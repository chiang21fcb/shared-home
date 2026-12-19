import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cachedClient: SupabaseClient | null = null;

export function getSupabaseConfig(): { url: string; key: string } | null {
  const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
  const pubKey =
    (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim() ||
    (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ||
    '';

  if (!url || !pubKey) {
    return null;
  }

  // Runtime safety guardrail: refuse to initialize if a secret/service_role key was ever pasted accidentally!
  if (pubKey.startsWith('sb_secret_') || pubKey.includes('service_role')) {
    console.error(
      '[shared-home] Refusing to initialize Supabase with a secret/service_role key in the browser!'
    );
    return null;
  }

  return { url, key: pubKey };
}

export function isSupabaseConfigured(): boolean {
  return getSupabaseConfig() !== null;
}

export function getSupabaseClient(): SupabaseClient {
  if (cachedClient) return cachedClient;
  const cfg = getSupabaseConfig();
  if (!cfg) {
    throw new Error('Supabase environment variables are not configured');
  }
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

/**
 * Extracts a private invite token strictly from the URL fragment (#invite=...)
 * so tokens are never sent in HTTP Referer headers or server access logs.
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
 * after a device has been bound so private tokens are not left visible.
 */
export function stripInviteTokenFromUrl(): void {
  if (typeof window === 'undefined') return;
  if (!window.location.hash.includes('invite=')) return;
  const cleanUrl = `${window.location.pathname}${window.location.search}`;
  window.history.replaceState(null, '', cleanUrl);
}
