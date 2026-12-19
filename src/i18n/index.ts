import { zhCN, type MessageKey } from '@/i18n/zh-CN/messages';
import { esCL } from '@/i18n/es-CL/messages';
import type { BilingualText, Locale } from '@/types/game';

export type { MessageKey };

export const TRANSLATIONS: Record<Locale, Record<MessageKey, string>> = {
  'zh-CN': zhCN,
  'es-CL': esCL,
};

export function t(
  locale: Locale,
  key: MessageKey,
  params?: Record<string, string | number>
): string {
  const dict = TRANSLATIONS[locale] ?? zhCN;
  let text = dict[key] ?? zhCN[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
  }
  return text;
}

export function pickText(text: BilingualText, locale: Locale): string {
  return text[locale] ?? text['zh-CN'];
}
