/**
 * Customer SMS codes (OTP) per environment — runs the real sign-in code (customer/auth.js + sender.js)
 * against in-memory models, with a fake MSG91 connection (no SMS is ever sent).
 *
 *   node --test test/
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createCustomerAuth } from '../app/plugins/api-endpoint-management/customer/auth.js';
import { createSender } from '../app/plugins/api-endpoint-management/customer/sender.js';
import { fakeModel, fakePasswords } from './helpers/fakeModels.mjs';

const PHONE = '89614 49726';
const PHONE_E164 = '918961449726';
const PASSWORD = 'Str0ng!Passw0rd';

/** Settings as app/config/index.js builds them for each environment. */
function customerCfg(appEnv, over = {}) {
  const dev = appEnv === 'development';
  return {
    otpEnabled: !dev, otpBypass: dev, otpProvider: dev ? 'bypass' : 'msg91', otpRequired: true, loginOtpRequired: appEnv === 'uat',
    otpLength: 6, otpTtlSeconds: 300, otpResendSeconds: 60, otpMaxAttempts: 3, otpMaxPerHour: 5,
    otpSecret: 'x'.repeat(40), msg91TemplateId: '66156552d6fc054e8c17da22', msg91NameVar: 'var1', msg91OtpVar: 'var2', msg91MinutesVar: 'var3',
    accessTokenMinutes: 15, refreshTokenDays: 30, maxLoginAttempts: 5, lockMinutes: 15,
    ...over,
  };
}

/** A sign-in service for one environment. Returns the service, the SMS that were "sent" and a clock. */
function setup(appEnv, over = {}) {
  let t = new Date('2026-12-13T10:00:00Z').getTime();
  const clock = () => new Date(t);
  const sms = []; // every request that would have gone to MSG91
  const logs = [];
  const cfg = customerCfg(appEnv, over);
  const fetchImpl = async (url, opt) => { sms.push(JSON.parse(opt.body)); return new Response(JSON.stringify({ type: 'success', message: 'req-1' }), { status: 200 }); };
  const sender = createSender({
    cfg: () => cfg, isProd: () => appEnv === 'production', appEnv: () => appEnv, fetchImpl,
    msg91: () => ({ authKey: 'test-key', senderId: '', testNumbers: [PHONE_E164] }), log: (l) => logs.push(l),
  });
  const models = { CustomerAccount: fakeModel(clock), CustomerOtp: fakeModel(clock), CustomerSession: fakeModel(clock) };
  const auth = createCustomerAuth({
    models, cfg: () => cfg, jwtSecret: 'j'.repeat(48), isProd: () => appEnv === 'production', appEnv: () => appEnv,
    sender, passwords: fakePasswords, hooks: null, storeCustomer: () => null, now: clock,
  });
  const lastCode = () => sms.at(-1)?.recipients?.[0]?.var2; // the code MSG91 would have put in the SMS
  return { auth, sms, logs, models, cfg, lastCode, advance: (s) => { t += s * 1000; } };
}

const meta = { ip: '127.0.0.1', ua: 'node-test' };

/** Phone + password to the end: with the code step where the server asks for it (UAT). */
async function signIn(s, password) {
  const r = await s.auth.login({ phone: PHONE, password }, meta);
  if (!r.data.otpRequired) return r;
  assert.equal(r.data.accessToken, undefined, 'no tokens before the code');
  return s.auth.verifyLogin({ phone: PHONE, code: s.lastCode() }, meta);
}

describe('Development: OTP bypass', () => {
  test('registration works without an SMS provider and with any 6-digit code', async () => {
    const s = setup('development');
    const r = await s.auth.register({ phone: PHONE, password: PASSWORD, firstName: 'Riya' }, meta);
    assert.equal(r.data.otpRequired, true);
    assert.equal(s.sms.length, 0, 'no SMS is sent in Development');
    const v = await s.auth.verifyRegistration({ phone: PHONE, code: '000000' }, meta);
    assert.equal(v.status, 201);
    assert.ok(v.data.accessToken && v.data.refreshToken);
    assert.equal(v.data.customer.phoneVerified, true);
  });

  test('sign-in by code, forgot password and phone change all work with any code', async () => {
    const s = setup('development');
    await s.auth.register({ phone: PHONE, password: PASSWORD, firstName: 'Riya' }, meta);
    await s.auth.verifyRegistration({ phone: PHONE, code: '111111' }, meta);
    s.advance(61);
    await s.auth.requestLoginOtp({ phone: PHONE }, meta);
    const login = await s.auth.verifyLogin({ phone: PHONE, code: '424242' }, meta);
    assert.ok(login.data.accessToken);
    s.advance(61);
    await s.auth.forgotPassword({ phone: PHONE }, meta);
    const reset = await s.auth.resetPassword({ phone: PHONE, code: '999999', password: 'An0ther!Passw0rd' }, meta);
    assert.equal(reset.data.ok, true);
    const account = await s.models.CustomerAccount.findOne({ where: { phoneE164: `+${PHONE_E164}` } });
    s.advance(61);
    await s.auth.requestPhoneChange(account, { phone: '91234 56789', password: 'An0ther!Passw0rd' }, meta);
    const changed = await s.auth.verifyPhoneChange(account, { phone: '91234 56789', code: '123123' }, meta);
    assert.equal(changed.data.phone.replace(/\s/g, ''), '+919123456789');
    assert.equal(s.sms.length, 0, 'still no SMS');
  });

  test('the bypass still needs a code to be asked for first, and a code in the right format', async () => {
    const s = setup('development');
    await assert.rejects(() => s.auth.verifyLogin({ phone: PHONE, code: '123456' }, meta), /wrong or has expired/);
    await s.auth.register({ phone: PHONE, password: PASSWORD, firstName: 'Riya' }, meta);
    await assert.rejects(() => s.auth.verifyRegistration({ phone: PHONE, code: '12' }, meta), /6-digit code/);
  });

  test('the code is never written to the log', async () => {
    const s = setup('development');
    await s.auth.register({ phone: PHONE, password: PASSWORD, firstName: 'Riya' }, meta);
    const otp = await s.models.CustomerOtp.findOne({ where: { purpose: 'register' } });
    assert.equal(otp.delivery, 'bypass');
    assert.ok(s.logs.length >= 1);
    for (const line of s.logs) assert.doesNotMatch(line, /\d{6}/, 'no 6-digit number in the log');
    assert.doesNotMatch(s.logs.join(' '), /98765 ?43210/, 'phone is masked');
  });

  test('the public config tells the frontend about the bypass (Development only)', async () => {
    const s = setup('development');
    const dev = await setup('development').auth.publicConfig();
    assert.equal(dev.devOtpBypass, true);
    const uat = await setup('uat').auth.publicConfig();
    assert.equal(uat.devOtpBypass, undefined);
  });
});

for (const appEnv of ['uat', 'production']) {
  describe(`${appEnv === 'uat' ? 'UAT' : 'Production'}: OTP mandatory`, () => {
    test('a real SMS request is made with the template and the right variables', async () => {
      const s = setup(appEnv);
      await s.auth.register({ phone: PHONE, password: PASSWORD, firstName: 'Riya Sharma' }, meta);
      assert.equal(s.sms.length, 1);
      const body = s.sms[0];
      assert.equal(body.template_id, '66156552d6fc054e8c17da22');
      assert.equal(body.recipients[0].mobiles, PHONE_E164);
      assert.equal(body.recipients[0].var1, 'Riya');
      assert.match(body.recipients[0].var2, /^\d{6}$/);
      assert.equal(body.recipients[0].var3, '5');
    });

    test('a wrong code is refused; the right one works', async () => {
      const s = setup(appEnv);
      await s.auth.register({ phone: PHONE, password: PASSWORD, firstName: 'Riya' }, meta);
      const right = s.lastCode();
      const wrong = right === '000000' ? '111111' : '000000';
      await assert.rejects(() => s.auth.verifyRegistration({ phone: PHONE, code: wrong }, meta), /Wrong code/);
      const ok = await s.auth.verifyRegistration({ phone: PHONE, code: right }, meta);
      assert.equal(ok.status, 201);
    });

    test('maximum wrong attempts ends the code', async () => {
      const s = setup(appEnv);
      await s.auth.register({ phone: PHONE, password: PASSWORD, firstName: 'Riya' }, meta);
      const right = s.lastCode();
      const wrong = right === '000000' ? '111111' : '000000';
      for (let i = 0; i < 3; i += 1) await assert.rejects(() => s.auth.verifyRegistration({ phone: PHONE, code: wrong }, meta));
      await assert.rejects(() => s.auth.verifyRegistration({ phone: PHONE, code: right }, meta), /wrong or has expired|Too many/);
    });

    test('the code expires', async () => {
      const s = setup(appEnv);
      await s.auth.register({ phone: PHONE, password: PASSWORD, firstName: 'Riya' }, meta);
      const right = s.lastCode();
      s.advance(301);
      await assert.rejects(() => s.auth.verifyRegistration({ phone: PHONE, code: right }, meta), /expired/);
    });

    test('resend has a cooldown', async () => {
      const s = setup(appEnv);
      await s.auth.register({ phone: PHONE, password: PASSWORD, firstName: 'Riya' }, meta);
      await assert.rejects(() => s.auth.resend({ phone: PHONE, purpose: 'register' }, meta), (e) => e.status === 429);
      s.advance(61);
      const r = await s.auth.resend({ phone: PHONE, purpose: 'register' }, meta);
      assert.equal(r.status, 200);
      assert.equal(s.sms.length, 2);
    });

    test('a bypass setting is ignored: no "any code" even if the settings were tampered with', async () => {
      // config refuses OTP_BYPASS outside Development; this checks the second lock inside auth.js / sender.js.
      const s = setup(appEnv, { otpBypass: true, otpProvider: 'bypass' });
      await assert.rejects(() => s.auth.register({ phone: PHONE, password: PASSWORD, firstName: 'Riya' }, meta), /could not be sent|only allowed/);
      const otp = await s.models.CustomerOtp.findOne({ where: { purpose: 'register' } });
      assert.equal(otp.delivery, 'failed');
      await assert.rejects(() => s.auth.verifyRegistration({ phone: PHONE, code: '123456' }, meta), /Wrong code|wrong or has expired/);
    });

    test('password sign-in and password reset by code still work', async () => {
      const s = setup(appEnv);
      await s.auth.register({ phone: PHONE, password: PASSWORD, firstName: 'Riya' }, meta);
      await s.auth.verifyRegistration({ phone: PHONE, code: s.lastCode() }, meta);
      assert.ok((await signIn(s, PASSWORD)).data.accessToken);
      await assert.rejects(() => s.auth.login({ phone: PHONE, password: 'nope-Nope1!' }, meta), /Wrong mobile number or password/);
      s.advance(61);
      await s.auth.forgotPassword({ phone: PHONE }, meta);
      await assert.rejects(() => s.auth.resetPassword({ phone: PHONE, code: '000001' === s.lastCode() ? '000002' : '000001', password: 'An0ther!Passw0rd' }, meta));
      const reset = await s.auth.resetPassword({ phone: PHONE, code: s.lastCode(), password: 'An0ther!Passw0rd' }, meta);
      assert.equal(reset.data.ok, true);
      s.advance(61);
      const again = await signIn(s, 'An0ther!Passw0rd');
      assert.ok(again.data.accessToken);
    });
  });
}

describe('Registration with the phone number only', () => {
  for (const appEnv of ['development', 'uat', 'production']) {
    test(`${appEnv}: { phone } alone registers; sign-in by code; a first password needs no current one`, async () => {
      const s = setup(appEnv);
      const r = await s.auth.register({ phone: PHONE }, meta);
      assert.equal(r.status, 200);
      assert.equal(r.data.otpRequired, true);
      const code = appEnv === 'development' ? '555555' : s.lastCode();
      if (appEnv !== 'development') assert.equal(s.sms[0].recipients[0].var1, 'Customer', 'no name yet → "Customer" in the SMS');
      const v = await s.auth.verifyRegistration({ phone: PHONE, code }, meta);
      assert.equal(v.status, 201);
      assert.equal(v.data.customer.hasPassword, false);
      assert.equal(v.data.customer.firstName, '');
      // no password → password sign-in fails with the usual message
      await assert.rejects(() => s.auth.login({ phone: PHONE, password: 'Anything#123' }, meta), /Wrong mobile number or password/);
      // sign in with a code
      s.advance(61);
      await s.auth.requestLoginOtp({ phone: PHONE }, meta);
      const login = await s.auth.verifyLogin({ phone: PHONE, code: appEnv === 'development' ? '777777' : s.lastCode() }, meta);
      assert.ok(login.data.accessToken);
      // first password without currentPassword, then it is needed
      const account = await s.models.CustomerAccount.findOne({ where: { phoneE164: `+${PHONE_E164}` } });
      const set = await s.auth.changePassword(account, 'sid', { password: PASSWORD }, meta);
      assert.ok(set.data.accessToken);
      assert.equal(set.data.customer.hasPassword, true);
      await assert.rejects(() => s.auth.changePassword(account, 'sid', { password: 'An0ther!Passw0rd' }, meta), /current password/);
      s.advance(61);
      const pw = await signIn(s, PASSWORD);
      assert.ok(pw.data.accessToken);
    });
  }
  test('a password given at registration must still follow the rules', async () => {
    const s = setup('uat');
    const r = await s.auth.register({ phone: PHONE, password: '' }, meta);
    assert.equal(r.status, 200);
  });
  test('without SMS codes on the server, a password is required', async () => {
    const s = setup('development', { otpProvider: 'none', otpBypass: false, otpEnabled: false, otpRequired: false });
    await assert.rejects(() => s.auth.register({ phone: PHONE }, meta), /Enter a password/);
    const ok = await s.auth.register({ phone: PHONE, password: PASSWORD }, meta);
    assert.equal(ok.status, 201);
  });
});

describe('SMS code at every sign-in (UAT)', () => {
  const ready = async (env, over) => { const s = setup(env, over); await s.auth.register({ phone: PHONE, password: PASSWORD, firstName: 'Riya' }, meta); await s.auth.verifyRegistration({ phone: PHONE, code: env === 'development' ? '123456' : s.lastCode() }, meta); s.advance(61); return s; };

  test('phone + password gives no tokens, only a code; the code gives them', async () => {
    const s = await ready('uat');
    const sent = s.sms.length; const sessions = s.models.CustomerSession.rows.length;
    const r = await s.auth.login({ phone: PHONE, password: PASSWORD }, meta);
    assert.deepEqual([r.data.otpRequired, r.data.purpose, r.data.accessToken, r.data.refreshToken], [true, 'login', undefined, undefined]);
    assert.equal(s.sms.length, sent + 1);
    assert.equal(s.models.CustomerSession.rows.length, sessions, 'no session before the code');
    const right = s.lastCode();
    await assert.rejects(() => s.auth.verifyLogin({ phone: PHONE, code: right === '000000' ? '111111' : '000000' }, meta), /Wrong code/);
    assert.ok((await s.auth.verifyLogin({ phone: PHONE, code: right }, meta)).data.accessToken);
  });

  test('a wrong password sends no SMS', async () => {
    const s = await ready('uat'); const sent = s.sms.length;
    await assert.rejects(() => s.auth.login({ phone: PHONE, password: 'Wrong#Passw0rd' }, meta), /Wrong mobile number or password/);
    assert.equal(s.sms.length, sent);
  });

  test('Production is unchanged: the right password gives the tokens — unless the setting is on', async () => {
    const s = await ready('production');
    assert.ok((await s.auth.login({ phone: PHONE, password: PASSWORD }, meta)).data.accessToken);
    const on = await ready('production', { loginOtpRequired: true });
    assert.equal((await on.auth.login({ phone: PHONE, password: PASSWORD }, meta)).data.otpRequired, true);
  });

  test('the sign-in settings tell the website', async () => {
    assert.equal((await setup('uat').auth.publicConfig()).loginOtpRequired, true);
    assert.equal((await setup('production').auth.publicConfig()).loginOtpRequired, false);
  });

  test('changing the password from the dashboard needs no code', async () => {
    const s = await ready('uat'); const sent = s.sms.length;
    const account = s.models.CustomerAccount.rows[0];
    const r = await s.auth.changePassword(account, 'sid', { currentPassword: PASSWORD, password: 'An0ther!Passw0rd', passwordConfirmation: 'An0ther!Passw0rd' }, meta);
    assert.ok(r.data.accessToken); assert.equal(s.sms.length, sent);
  });
});
