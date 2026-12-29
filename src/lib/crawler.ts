import type { PropPlan } from '../types';

export interface UrlValidationOk {
  ok: true;
  url: URL;
}

export interface UrlValidationError {
  ok: false;
  error: string;
}

export type UrlValidationResult = UrlValidationOk | UrlValidationError;

export interface SavedFirmSource {
  firm: string;
  plansUrl: string;
  rulesUrl: string;
  lastCrawledAt?: string;
}

function parseIpv4(ip: string): number[] | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    if (part.length > 1 && part.startsWith('0')) return null;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    nums.push(n);
  }
  return nums;
}

function isBlockedIpv4Bytes(bytes: number[]): boolean {
  const [a, b, c] = bytes;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 private
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 private
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24 TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24 TEST-NET-3
  if (a >= 224) return true; // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved/broadcast
  return false;
}

function expandIpv6(ip: string): number[] | null {
  const clean = ip.toLowerCase().split('%')[0];
  if (!clean.includes(':')) return null;

  // Handle IPv4-embedded IPv6 suffix (e.g. ::ffff:127.0.0.1)
  let working = clean;
  const lastColon = working.lastIndexOf(':');
  const tail = working.slice(lastColon + 1);
  if (tail.includes('.')) {
    const v4 = parseIpv4(tail);
    if (!v4) return null;
    const hi = ((v4[0] << 8) | v4[1]).toString(16);
    const lo = ((v4[2] << 8) | v4[3]).toString(16);
    working = `${working.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const halves = working.split('::');
  if (halves.length > 2) return null;

  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];

  const missing = halves.length === 2 ? 8 - (left.length + right.length) : 0;
  if (missing < 0 || (halves.length === 1 && left.length !== 8)) return null;

  const groups = [...left, ...Array(missing).fill('0'), ...right];
  if (groups.length !== 8) return null;

  const words: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    words.push(parseInt(g, 16));
  }
  return words;
}

/**
 * Returns true if the IP address is loopback, private, link-local, metadata,
 * multicast, reserved, or malformed (fail-closed).
 */
export function isBlockedIpAddress(rawIp: string): boolean {
  const ip = rawIp.trim().replace(/^\[|\]$/g, '');
  if (!ip) return true;

  if (!ip.includes(':')) {
    const v4 = parseIpv4(ip);
    if (!v4) return true;
    return isBlockedIpv4Bytes(v4);
  }

  const words = expandIpv6(ip);
  if (!words) return true;

  // :: (unspecified) or ::1 (loopback)
  const allZeroPrefix =
    words[0] === 0 &&
    words[1] === 0 &&
    words[2] === 0 &&
    words[3] === 0 &&
    words[4] === 0 &&
    words[5] === 0;
  if (allZeroPrefix && words[6] === 0 && (words[7] === 0 || words[7] === 1)) {
    return true;
  }

  // IPv4-mapped ::ffff:0:0/96 or IPv4-compatible ::/96
  if (
    words[0] === 0 &&
    words[1] === 0 &&
    words[2] === 0 &&
    words[3] === 0 &&
    words[4] === 0 &&
    (words[5] === 0xffff || words[5] === 0)
  ) {
    const v4 = [(words[6] >> 8) & 0xff, words[6] & 0xff, (words[7] >> 8) & 0xff, words[7] & 0xff];
    return isBlockedIpv4Bytes(v4);
  }

  // Unique local fc00::/7
  if ((words[0] & 0xfe00) === 0xfc00) return true;
  // Link-local fe80::/10
  if ((words[0] & 0xffc0) === 0xfe80) return true;
  // Deprecated site-local fec0::/10
  if ((words[0] & 0xffc0) === 0xfec0) return true;
  // Multicast ff00::/8
  if ((words[0] & 0xff00) === 0xff00) return true;
  // Documentation 2001:db8::/32
  if (words[0] === 0x2001 && words[1] === 0x0db8) return true;

  return false;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
]);

/**
 * Validates that a user-supplied URL is a public http/https website URL
 * without embedded credentials, private IP literals, or internal hostnames.
 */
export function validatePublicHttpUrl(rawUrl: string): UrlValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, error: 'Informe um endereço URL válido.' };
  }
  if (trimmed.length > 2048) {
    return { ok: false, error: 'A URL informada é longa demais.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'URL inválida. Comece com https:// ou http://.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Apenas links públicos http:// ou https:// são aceitos.' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'URLs com usuário ou senha embutidos não são permitidas.' };
  }

  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    return { ok: false, error: 'Apenas portas web padrão (80 ou 443) são permitidas.' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host) {
    return { ok: false, error: 'URL sem domínio válido.' };
  }

  if (
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa')
  ) {
    return { ok: false, error: 'Endereços locais ou internos não podem ser acessados.' };
  }

  // Block integer/hex/octal IP shorthands (e.g. 2130706433, 0x7f000001) and IP literals pointing to private ranges
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    return { ok: false, error: 'Endereço IP inválido ou não permitido.' };
  }

  const looksLikeIp = host.includes(':') || /^[\d.]+$/.test(host);
  if (looksLikeIp) {
    if (isBlockedIpAddress(host)) {
      return { ok: false, error: 'Endereços de rede privada ou local não são permitidos.' };
    }
  } else if (!host.includes('.')) {
    return { ok: false, error: 'Informe um domínio completo (ex: https://site-da-mesa.com.br).' };
  }

  return { ok: true, url: parsed };
}

const NAMED_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  ndash: '–',
  mdash: '—',
  bull: '•',
  hellip: '...',
  copy: '©',
  reg: '®',
  ordm: 'º',
  ordf: 'ª',
  aacute: 'á',
  agrave: 'à',
  acirc: 'â',
  atilde: 'ã',
  eacute: 'é',
  ecirc: 'ê',
  iacute: 'í',
  oacute: 'ó',
  ocirc: 'ô',
  otilde: 'õ',
  uacute: 'ú',
  uuml: 'ü',
  ccedil: 'ç',
  Aacute: 'Á',
  Agrave: 'À',
  Acirc: 'Â',
  Atilde: 'Ã',
  Eacute: 'É',
  Ecirc: 'Ê',
  Iacute: 'Í',
  Oacute: 'Ó',
  Ocirc: 'Ô',
  Otilde: 'Õ',
  Uacute: 'Ú',
  Ccedil: 'Ç',
};

function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (_match, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = parseInt(entity.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }
    if (entity.startsWith('#')) {
      const code = parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }
    return NAMED_ENTITIES[entity] ?? ' ';
  });
}

export function extractPageTitle(html: string): string {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!match) return '';
  return decodeHtmlEntities(match[1].replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

/**
 * Strips scripts, styles, SVGs and markup from HTML while keeping readable
 * line breaks and table cell separators for pricing and rules extraction.
 */
export function extractReadableTextFromHtml(html: string, maxChars = 18000): string {
  if (!html) return '';

  let text = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|iframe|template|canvas)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<head[^>]*>[\s\S]*?<\/head>/gi, ' ')
    .replace(/<\/(td|th)>/gi, ' | ')
    .replace(/<(br|hr)\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|section|article|header|footer|dt|dd|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  text = decodeHtmlEntities(text);

  const lines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t\f\v]+/g, ' ').replace(/\s*\|\s*/g, ' | ').trim())
    .filter((line) => line.length > 0 && line !== '|');

  const deduped: string[] = [];
  for (const line of lines) {
    if (deduped.length === 0 || deduped[deduped.length - 1] !== line) {
      deduped.push(line);
    }
  }

  return deduped.join('\n').slice(0, maxChars).trim();
}

function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

const SKIP_EXTENSIONS = /\.(png|jpe?g|webp|gif|svg|ico|css|js|mjs|woff2?|ttf|eot|zip|rar|mp4|mp3|avi|pdf)$/i;
const NEGATIVE_KEYWORDS =
  /(login|signin|sign-in|entrar|cadastro|register|carrinho|cart|checkout|conta\/|minha-conta|privacidade|privacy|cookies|whatsapp|instagram|facebook|youtube|linkedin|twitter|tiktok|telegram|blog\/)/i;
const PLANS_KEYWORDS = [
  'plano',
  'avaliac',
  'desafio',
  'mesa',
  'preco',
  'valor',
  'simulador',
  'direto',
  'pacote',
  'wdo',
  'win',
  'futuros',
  'b3',
];
const RULES_KEYWORDS = [
  'regulam',
  'regra',
  'termo',
  'faq',
  'duvida',
  'ajuda',
  'saque',
  'drawdown',
  'consist',
  'manual',
  'como-funciona',
  'contrato',
  'politica',
];

/**
 * Discovers relevant same-origin links inside a fetched HTML page so the crawler
 * can follow secondary pricing or rules pages automatically without leaving the firm's domain.
 */
export function discoverSameOriginSublinks(
  html: string,
  baseUrl: string,
  kind: 'plans' | 'rules',
  limit = 2,
): string[] {
  let base: URL;
  try {
    base = new URL(baseUrl);
  } catch {
    return [];
  }

  const baseNormalized = `${base.origin}${base.pathname.replace(/\/$/, '')}${base.search}`;
  const keywords = kind === 'plans' ? PLANS_KEYWORDS : RULES_KEYWORDS;
  const primaryStem = kind === 'plans' ? 'plano' : 'regulam';
  const scored = new Map<string, number>();

  const anchorRegex = /<a\b[^>]*\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;

  while ((match = anchorRegex.exec(html)) !== null) {
    const rawHref = (match[1] ?? match[2] ?? match[3] ?? '').trim();
    if (!rawHref || rawHref.startsWith('#') || /^(mailto:|tel:|javascript:)/i.test(rawHref)) {
      continue;
    }

    let resolved: URL;
    try {
      resolved = new URL(rawHref, base);
    } catch {
      continue;
    }

    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') continue;
    if (resolved.origin !== base.origin) continue;
    if (SKIP_EXTENSIONS.test(resolved.pathname)) continue;

    resolved.hash = '';
    const normalized = `${resolved.origin}${resolved.pathname.replace(/\/$/, '')}${resolved.search}`;
    if (normalized === baseNormalized) continue;

    const cleanAnchorText = stripAccents(
      decodeHtmlEntities(match[4].replace(/<[^>]+>/g, ' '))
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase(),
    );
    const pathAndQuery = stripAccents(`${resolved.pathname} ${resolved.search}`.toLowerCase());
    const combined = `${pathAndQuery} ${cleanAnchorText}`;

    if (NEGATIVE_KEYWORDS.test(combined)) continue;

    let score = 0;
    if (pathAndQuery.includes(primaryStem)) score += 6;
    for (const kw of keywords) {
      if (pathAndQuery.includes(kw)) score += 3;
      if (cleanAnchorText.includes(kw)) score += 2;
    }

    if (score > 0) {
      const prev = scored.get(resolved.toString()) ?? 0;
      if (score > prev) {
        scored.set(resolved.toString(), score);
      }
    }
  }

  return Array.from(scored.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([url]) => url);
}

export interface ResearchedFirmSummary extends SavedFirmSource {
  planCount: number;
  lastUpdatedAt?: string;
}

function newestIsoDate(a?: string, b?: string): string | undefined {
  if (!a) return b;
  if (!b) return a;
  return a >= b ? a : b;
}

function resolveRulesHubUrl(existingUrl: string, incomingUrl: string, plansUrl: string): string {
  const cleanExisting = existingUrl.trim();
  const cleanIncoming = incomingUrl.trim();
  if (!cleanIncoming) return cleanExisting;
  if (!cleanExisting || (plansUrl && cleanExisting === plansUrl && cleanIncoming !== plansUrl)) {
    return cleanIncoming;
  }
  if (cleanExisting === cleanIncoming) return cleanExisting;

  try {
    const a = new URL(cleanExisting);
    const b = new URL(cleanIncoming);
    if (a.origin !== b.origin) return cleanExisting;
    const segsA = a.pathname.split('/').filter(Boolean);
    const segsB = b.pathname.split('/').filter(Boolean);
    if (
      segsA.length >= 2 &&
      segsB.length >= 2 &&
      segsA[0].toLowerCase() === segsB[0].toLowerCase() &&
      /regulam|regra|termo/i.test(segsA[0])
    ) {
      return `${a.origin}/${segsA[0]}`;
    }
  } catch {
    // Keep existing URL on parse error
  }
  return cleanExisting;
}

/**
 * Merges firm URL pairs from the current catalog plans and user-saved sources
 * so each researched firm can be listed and re-crawled with 1 click using its 2 URLs.
 */
export function mergeFirmSources(
  plans: PropPlan[],
  saved: SavedFirmSource[],
): ResearchedFirmSummary[] {
  const byKey = new Map<string, ResearchedFirmSummary>();

  for (const plan of plans) {
    const firm = plan.firm.trim();
    if (!firm) continue;
    const key = firm.toLowerCase();
    const existing = byKey.get(key);
    const planSource = plan.sourceUrl?.trim() || '';
    const planRules = plan.rulesUrl?.trim() || '';

    const plansUrl = existing?.plansUrl || planSource;
    const rulesUrl = resolveRulesHubUrl(existing?.rulesUrl || '', planRules, plansUrl);

    byKey.set(key, {
      firm: existing?.firm || firm,
      plansUrl,
      rulesUrl,
      planCount: (existing?.planCount ?? 0) + 1,
      lastCrawledAt: existing?.lastCrawledAt,
      lastUpdatedAt: newestIsoDate(existing?.lastUpdatedAt, plan.reviewedAt?.slice(0, 10)),
    });
  }

  for (const item of saved) {
    const firm = item.firm.trim();
    if (!firm) continue;
    const key = firm.toLowerCase();
    const existing = byKey.get(key);
    const savedPlansUrl = item.plansUrl.trim();
    const savedRulesUrl = item.rulesUrl.trim();
    const savedDate = item.lastCrawledAt?.slice(0, 10);

    byKey.set(key, {
      firm: existing?.firm || firm,
      plansUrl: savedPlansUrl || existing?.plansUrl || '',
      rulesUrl: savedRulesUrl || existing?.rulesUrl || '',
      planCount: existing?.planCount ?? 0,
      lastCrawledAt: savedDate || existing?.lastCrawledAt,
      lastUpdatedAt: newestIsoDate(existing?.lastUpdatedAt, savedDate),
    });
  }

  return Array.from(byKey.values()).sort((a, b) => a.firm.localeCompare(b.firm, 'pt-BR'));
}
