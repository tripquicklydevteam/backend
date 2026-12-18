/**
 * Application logs.
 *
 * Everything the app writes with console.debug / log / info / warn / error goes through here:
 *  - LOG_LEVEL (error | warn | info | debug) drops the lower levels. Default: debug in Development, info elsewhere.
 *  - LOG_FORMAT=json (default in UAT / Production) writes one JSON object per line —
 *    {"time","level","env","msg"[,"stack"]} — for PM2 / aaPanel logs and log tools.
 *    LOG_FORMAT=pretty (default in Development) keeps the normal console output.
 * Secret-looking values (password=…, token: "…", Bearer …) are masked in JSON lines.
 * Installed once, from app/config/index.js, before anything else logs.
 */
import util from 'node:util';

const ORDER = { error: 0, warn: 1, info: 2, debug: 3 };
const METHOD_LEVEL = { error: 'error', warn: 'warn', info: 'info', log: 'info', debug: 'debug' };
const SECRET = /\b((?:pass(?:word)?|secret|token|api[-_]?key|auth[-_]?key|authorization|otp|code_hash|salt)["']?\s*[:=]\s*["']?)([^\s"',&}]{3,})/gi;
const BEARER = /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/g;

export const redact = (text) => String(text).replace(SECRET, '$1[hidden]').replace(BEARER, '$1[hidden]');

let installed = false;

/** Text of console arguments, and the first error's stack. */
function describe(args) {
  let stack = null;
  const parts = args.map((a) => {
    if (a instanceof Error) {
      stack = stack || a.stack || null;
      return a.message;
    }
    return typeof a === 'string' ? a : util.inspect(a, { depth: 4, breakLength: Infinity });
  });
  return { msg: parts.join(' '), stack };
}

export function installLogger({ level = 'info', format = 'pretty', env = 'development' } = {}) {
  if (installed) return;
  installed = true;
  const max = ORDER[level] ?? ORDER.info;
  const json = format === 'json';
  for (const [method, lvl] of Object.entries(METHOD_LEVEL)) {
    const original = console[method].bind(console);
    console[method] = (...args) => {
      if (ORDER[lvl] > max) return;
      if (!json) return original(...args);
      const { msg, stack } = describe(args);
      const line = { time: new Date().toISOString(), level: lvl, env, msg: redact(msg) };
      if (stack && ORDER[lvl] <= ORDER.warn) line.stack = redact(stack);
      (ORDER[lvl] <= ORDER.warn ? process.stderr : process.stdout).write(`${JSON.stringify(line)}\n`);
    };
  }
}

/** Access-log line for morgan in JSON mode (query values of secret-looking keys hidden). */
export function jsonAccessLog(tokens, req, res) {
  let url = tokens.url(req, res) || '';
  const q = url.indexOf('?');
  if (q >= 0) {
    const params = new URLSearchParams(url.slice(q + 1));
    for (const k of [...params.keys()]) if (/pass|secret|token|key|otp|code|signature/i.test(k)) params.set(k, '[hidden]');
    url = `${url.slice(0, q)}?${params.toString()}`;
  }
  return JSON.stringify({
    time: new Date().toISOString(), level: 'info', type: 'http',
    method: tokens.method(req, res), url, status: Number(tokens.status(req, res)) || null,
    ms: Number(tokens['response-time'](req, res)) || null, bytes: Number(tokens.res(req, res, 'content-length')) || null,
    ip: tokens['remote-addr'](req, res), ua: tokens['user-agent'](req, res),
  });
}

export default { installLogger, jsonAccessLog, redact };
