/**
 * Scoped API tokens: generation (shown once), HMAC storage, verification,
 * IP allow-listing (exact IPs + IPv4 CIDR) and usage logging.
 */
import { Op } from 'sequelize';
import config from '../config/index.js';
import { ApiToken, ApiTokenUsage } from '../models/index.js';
import { hmac, randomToken } from './crypto.js';
import { HttpError, notFound, ValidationError } from './errors.js';
import hooks from './hooks.js';
import registry from '../models/registry.js';

const TOKEN_PREFIX = 'tq_';
const ACTIONS = ['read', 'create', 'update', 'delete', 'publish'];

const ipv4ToInt = (ip) => ip.split('.').reduce((acc, oct) => (acc << 8) + (Number(oct) & 255), 0) >>> 0;
const isIpv4 = (ip) => /^(\d{1,3}\.){3}\d{1,3}$/.test(ip);

export function ipAllowed(list, ip) {
  if (!Array.isArray(list) || !list.length) return true;
  const clean = String(ip || '').replace(/^::ffff:/, '');
  return list.some((rule) => {
    const r = String(rule).trim();
    if (!r) return false;
    if (!r.includes('/')) return r === clean;
    const [base, bitsStr] = r.split('/');
    const bits = Number(bitsStr);
    if (!isIpv4(base) || !isIpv4(clean) || !(bits >= 0 && bits <= 32)) return false;
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return (ipv4ToInt(base) & mask) === (ipv4ToInt(clean) & mask);
  });
}

const hashToken = (plain) => hmac(plain, config.security.apiTokenSalt);

function normalize(input) {
  const errors = {};
  const name = String(input.name || '').trim();
  if (!name || name.length > 150) errors.name = 'Name is required (≤ 150 chars).';
  const type = ['read-only', 'full-access', 'custom'].includes(input.type) ? input.type : 'read-only';
  let permissions = null;
  if (type === 'custom') {
    permissions = {};
    for (const [uid, actions] of Object.entries(input.permissions || {})) {
      if (!registry.has(uid)) continue;
      const list = Object.entries(actions || {}).filter(([a, on]) => on && ACTIONS.includes(a)).map(([a]) => a);
      if (list.length) permissions[uid] = list;
    }
    if (!Object.keys(permissions).length) errors.permissions = 'Select at least one permission for a custom token.';
  }
  let expiresAt = null;
  if (input.duration && input.duration !== 'unlimited') {
    const days = Number(input.duration);
    if (!Number.isInteger(days) || days < 1 || days > 3650) errors.duration = 'Invalid duration.';
    else expiresAt = new Date(Date.now() + days * 86_400_000);
  }
  const ipAllowlist = String(input.ipAllowlist || '')
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const ip of ipAllowlist) {
    if (!/^[0-9a-fA-F:.]+(\/\d{1,3})?$/.test(ip)) errors.ipAllowlist = `"${ip}" is not a valid IP or CIDR.`;
  }
  if (Object.keys(errors).length) throw new ValidationError(errors, Object.values(errors)[0]);
  return {
    name,
    description: input.description ? String(input.description).slice(0, 500) : null,
    type,
    permissions,
    expiresAt,
    ipAllowlist: ipAllowlist.length ? ipAllowlist : null,
  };
}

export const apiTokenService = {
  ACTIONS,

  /** @returns {Promise<{ token: string, record: ApiToken }>} — plain token is never stored */
  async create(input, { user = null } = {}) {
    const data = normalize(input);
    const token = `${TOKEN_PREFIX}${randomToken(24)}`;
    const record = await ApiToken.create({ ...data, tokenHash: hashToken(token), tokenPrefix: token.slice(0, 10), createdById: user?.id ?? null });
    await hooks.run('api.token', { action: 'create', token: { id: record.id, name: record.name, type: record.type }, user });
    return { token, record };
  },

  async regenerate(id, { user = null } = {}) {
    const record = await ApiToken.findByPk(id);
    if (!record) throw notFound('API token');
    const token = `${TOKEN_PREFIX}${randomToken(24)}`;
    record.tokenHash = hashToken(token);
    record.tokenPrefix = token.slice(0, 10);
    await record.save();
    await hooks.run('api.token', { action: 'regenerate', token: { id: record.id, name: record.name }, user });
    return { token, record };
  },

  async setActive(id, isActive, { user = null } = {}) {
    const record = await ApiToken.findByPk(id);
    if (!record) throw notFound('API token');
    record.isActive = Boolean(isActive);
    await record.save();
    await hooks.run('api.token', { action: isActive ? 'activate' : 'revoke', token: { id: record.id, name: record.name }, user });
    return record;
  },

  async remove(id, { user = null } = {}) {
    const record = await ApiToken.findByPk(id);
    if (!record) throw notFound('API token');
    await ApiTokenUsage.destroy({ where: { tokenId: record.id } });
    await record.destroy();
    await hooks.run('api.token', { action: 'delete', token: { id: record.id, name: record.name }, user });
    return true;
  },

  looksLikeToken(value) {
    return typeof value === 'string' && value.startsWith(TOKEN_PREFIX) && value.length > 20;
  },

  /** Verify a plain token for a request IP; throws HttpError on failure. */
  async verify(plain, ip) {
    const record = await ApiToken.findOne({ where: { tokenHash: hashToken(plain) } });
    if (!record || !record.isActive) throw new HttpError(401, 'Invalid API token.');
    if (record.isExpired) throw new HttpError(401, 'API token has expired.');
    if (!ipAllowed(record.ipAllowlist, ip)) {
      hooks.emit('api.token.denied', { token: { id: record.id, name: record.name }, ip });
      throw new HttpError(403, 'API token is not allowed from this IP address.');
    }
    return record;
  },

  can(record, action, uid) {
    if (!record) return false;
    if (record.type === 'full-access') return true;
    if (record.type === 'read-only') return action === 'read';
    return Array.isArray(record.permissions?.[uid]) && record.permissions[uid].includes(action);
  },

  /** Fire-and-forget usage log. */
  recordUsage(record, { method, path, apiVersion, statusCode, ip, userAgent, durationMs }) {
    ApiTokenUsage.create({ tokenId: record.id, method, path: String(path).slice(0, 500), apiVersion, statusCode, ip, userAgent: String(userAgent || '').slice(0, 300), durationMs })
      .then(() => ApiToken.update({ lastUsedAt: new Date(), usageCount: (record.usageCount || 0) + 1 }, { where: { id: record.id }, hooks: false }))
      .catch((err) => console.error('[api-token] usage log failed:', err.message));
  },

  async usage(id, { page = 1, pageSize = 50 } = {}) {
    const { rows, count } = await ApiTokenUsage.findAndCountAll({
      where: { tokenId: id },
      order: [['createdAt', 'DESC']],
      limit: pageSize,
      offset: (page - 1) * pageSize,
    });
    const since = new Date(Date.now() - 24 * 3600 * 1000);
    const last24h = await ApiTokenUsage.count({ where: { tokenId: id, createdAt: { [Op.gte]: since } } });
    return { rows, count, last24h, page, pageCount: Math.ceil(count / pageSize) };
  },
};

export default apiTokenService;
