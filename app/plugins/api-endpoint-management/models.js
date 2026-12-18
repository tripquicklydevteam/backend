/**
 * API Endpoint Management tables.
 *   api_endpoint_settings — one row per (API version, endpoint) that the Super Admin has changed.
 *   No row = the endpoint is enabled. Rows are only ever updated (never deleted), so the history of
 *   who switched what lives in the Audit log and the row keeps the last change.
 *
 * Customer sign-in (Phase 2) — never deleted (accounts are paranoid; OTP and session rows are kept as history):
 *   customer_accounts — phone (E.164, unique) + password hash, linked to the store customer (wc_customers) once the phone is verified.
 *   customer_otps     — one row per code sent: only an HMAC of the code is stored, with expiry, attempts and resend time.
 *   customer_sessions — one row per refresh token (only its SHA-256 hash); a sign-in starts a "family", each refresh
 *                       uses up one row and adds the next. Re-using a used refresh token revokes the whole family.
 */
import { DataTypes, Model } from 'sequelize';

export function defineModels(sequelize) {
  class ApiEndpointSetting extends Model {}
  ApiEndpointSetting.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    versionId: { type: DataTypes.INTEGER, allowNull: false }, // ApiVersion
    endpointId: { type: DataTypes.STRING(80), allowNull: false }, // registry id, e.g. store.cart.add
    enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    note: { type: DataTypes.STRING(300), allowNull: true }, // why it was switched off (shown to the team)
    updatedById: { type: DataTypes.INTEGER, allowNull: true },
  }, {
    sequelize, modelName: 'ApiEndpointSetting', tableName: 'api_endpoint_settings', underscored: true,
    indexes: [{ unique: true, fields: ['version_id', 'endpoint_id'] }],
  });

  class CustomerAccount extends Model {}
  CustomerAccount.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    phoneE164: { type: DataTypes.STRING(20), allowNull: false }, // +919876543210 — the sign-in name
    phone: { type: DataTypes.STRING(40), allowNull: true }, // display: +91 98765 43210
    firstName: { type: DataTypes.STRING(100), allowNull: true },
    lastName: { type: DataTypes.STRING(100), allowNull: true },
    email: { type: DataTypes.STRING(190), allowNull: true },
    passwordHash: { type: DataTypes.STRING(100), allowNull: false },
    status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'pending' }, // pending (phone not verified yet) | active | blocked
    phoneVerifiedAt: { type: DataTypes.DATE, allowNull: true },
    wcCustomerId: { type: DataTypes.INTEGER, allowNull: true }, // store customer (orders, hotel bookings, wallet) — set after verification
    tokenVersion: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 }, // +1 on password change / reset → old tokens stop working
    failedLoginAttempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    lockedUntil: { type: DataTypes.DATE, allowNull: true },
    lastLoginAt: { type: DataTypes.DATE, allowNull: true },
    passwordChangedAt: { type: DataTypes.DATE, allowNull: true },
  }, {
    sequelize, modelName: 'CustomerAccount', tableName: 'customer_accounts', underscored: true, paranoid: true,
    indexes: [{ unique: true, fields: ['phone_e164'] }, { fields: ['wc_customer_id'] }],
  });

  class CustomerOtp extends Model {}
  CustomerOtp.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    accountId: { type: DataTypes.INTEGER, allowNull: true },
    purpose: { type: DataTypes.STRING(20), allowNull: false }, // register | login | reset
    phoneE164: { type: DataTypes.STRING(20), allowNull: false },
    salt: { type: DataTypes.STRING(32), allowNull: false },
    codeHash: { type: DataTypes.STRING(64), allowNull: false }, // HMAC-SHA256(salt:phone:purpose:code, CUSTOMER_OTP_SECRET)
    expiresAt: { type: DataTypes.DATE, allowNull: false },
    resendAfter: { type: DataTypes.DATE, allowNull: false },
    attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    maxAttempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 5 },
    consumedAt: { type: DataTypes.DATE, allowNull: true },
    provider: { type: DataTypes.STRING(10), allowNull: false }, // log | msg91
    delivery: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'sent' }, // sent | bypass (Development: nothing sent) | failed | silent (no account — nothing sent)
    providerRef: { type: DataTypes.STRING(80), allowNull: true },
    error: { type: DataTypes.STRING(300), allowNull: true },
    ip: { type: DataTypes.STRING(64), allowNull: true },
  }, {
    sequelize, modelName: 'CustomerOtp', tableName: 'customer_otps', underscored: true,
    indexes: [{ fields: ['phone_e164', 'purpose'] }, { fields: ['created_at'] }],
  });

  class CustomerSession extends Model {}
  CustomerSession.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    accountId: { type: DataTypes.INTEGER, allowNull: false },
    familyId: { type: DataTypes.STRING(32), allowNull: false }, // one sign-in; carried in the access token as "sid"
    refreshHash: { type: DataTypes.STRING(64), allowNull: false }, // SHA-256 of the refresh token
    expiresAt: { type: DataTypes.DATE, allowNull: false },
    usedAt: { type: DataTypes.DATE, allowNull: true }, // exchanged for a new pair
    revokedAt: { type: DataTypes.DATE, allowNull: true },
    revokedReason: { type: DataTypes.STRING(40), allowNull: true }, // logout | logout-all | password | reuse | blocked
    ip: { type: DataTypes.STRING(64), allowNull: true },
    userAgent: { type: DataTypes.STRING(200), allowNull: true },
  }, {
    sequelize, modelName: 'CustomerSession', tableName: 'customer_sessions', underscored: true,
    indexes: [{ unique: true, fields: ['refresh_hash'] }, { fields: ['family_id'] }, { fields: ['account_id'] }],
  });

  /** Idempotency-Key answers (checkout, hotel booking, payment calls) — kept 24 hours, then the key can be reused. */
  class ApiIdempotencyKey extends Model {}
  ApiIdempotencyKey.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    keyHash: { type: DataTypes.STRING(64), allowNull: false }, // SHA-256 of endpoint | caller | key
    endpointId: { type: DataTypes.STRING(80), allowNull: false },
    requestHash: { type: DataTypes.STRING(64), allowNull: false },
    status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'processing' }, // processing | done | failed
    statusCode: { type: DataTypes.INTEGER, allowNull: true },
    response: { type: DataTypes.TEXT, allowNull: true }, // the JSON answer that is replayed
    expiresAt: { type: DataTypes.DATE, allowNull: false },
  }, {
    sequelize, modelName: 'ApiIdempotencyKey', tableName: 'api_idempotency_keys', underscored: true,
    indexes: [{ unique: true, fields: ['key_hash'] }, { fields: ['expires_at'] }],
  });

  /** Response fields (Phase 4): what an API response contains, per version × target (content type uid or module:…). */
  class ApiFieldConfig extends Model {}
  ApiFieldConfig.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    versionId: { type: DataTypes.INTEGER, allowNull: false },
    target: { type: DataTypes.STRING(120), allowNull: false }, // content type uid (group-package) or module:package …
    config: { type: DataTypes.JSON, allowNull: true }, // content: { fields: {…} } allow-list · module: { hidden: [paths] } · null = not configured
    updatedById: { type: DataTypes.INTEGER, allowNull: true },
  }, {
    sequelize, modelName: 'ApiFieldConfig', tableName: 'api_field_configs', underscored: true,
    indexes: [{ unique: true, fields: ['version_id', 'target'] }],
  });

  /** Reset / set-password links created by staff for a customer (one-time; only the SHA-256 of the token is kept). */
  class CustomerPasswordLink extends Model {}
  CustomerPasswordLink.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    accountId: { type: DataTypes.INTEGER, allowNull: false },
    purpose: { type: DataTypes.STRING(10), allowNull: false }, // reset (account had a password) | set (new account made by staff)
    tokenHash: { type: DataTypes.STRING(64), allowNull: false },
    expiresAt: { type: DataTypes.DATE, allowNull: false },
    usedAt: { type: DataTypes.DATE, allowNull: true },
    revokedAt: { type: DataTypes.DATE, allowNull: true }, // a newer link was made, or staff set the password
    createdById: { type: DataTypes.INTEGER, allowNull: true },
  }, {
    sequelize, modelName: 'CustomerPasswordLink', tableName: 'customer_password_links', underscored: true,
    indexes: [{ unique: true, fields: ['token_hash'] }, { fields: ['account_id'] }],
  });

  return { ApiEndpointSetting, CustomerAccount, CustomerOtp, CustomerSession, ApiIdempotencyKey, ApiFieldConfig, CustomerPasswordLink };
}

export default defineModels;
