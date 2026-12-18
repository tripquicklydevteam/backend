/**
 * Referral programme tables. Nothing is ever deleted: codes are disabled, referrals change status,
 * and every step is kept in the referral's timeline (notes).
 */
import { DataTypes, Model } from 'sequelize';

export function defineModels(sequelize) {
  const money = () => ({ type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 });

  /** One referral code per customer (unique). Admins can change it to a custom code or disable it. */
  class ReferralCode extends Model {}
  ReferralCode.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    customerId: { type: DataTypes.INTEGER, allowNull: false, unique: true }, // WcCustomer
    code: { type: DataTypes.STRING(24), allowNull: false, unique: true }, // upper case, e.g. TQ-ASHA7K2
    status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'active' }, // active | disabled
    custom: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }, // set by the team (not generated)
    uses: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 }, // referrals made with it
    rewarded: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 }, // referrals rewarded
    earned: money(), // referrer rewards credited (net of reversals)
    statusReason: { type: DataTypes.STRING(300), allowNull: true },
    createdById: { type: DataTypes.INTEGER, allowNull: true },
    updatedById: { type: DataTypes.INTEGER, allowNull: true },
  }, { sequelize, modelName: 'ReferralCode', tableName: 'referral_codes', underscored: true, indexes: [{ fields: ['status'] }] });

  /**
   * A referral: referrer (code owner) → referee (new customer).
   * status: pending (waiting for the first booking) | qualified (waiting for approval) | rewarded | reversed | rejected | expired
   */
  class Referral extends Model {}
  Referral.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    codeId: { type: DataTypes.INTEGER, allowNull: false },
    code: { type: DataTypes.STRING(24), allowNull: false }, // code as used (kept if the code changes later)
    referrerId: { type: DataTypes.INTEGER, allowNull: false }, // WcCustomer (sender)
    refereeId: { type: DataTypes.INTEGER, allowNull: true, unique: true }, // WcCustomer (receiver) — a customer is referred once
    refereeEmail: { type: DataTypes.STRING(190), allowNull: true },
    refereePhone: { type: DataTypes.STRING(20), allowNull: true }, // E.164
    refereeName: { type: DataTypes.STRING(190), allowNull: true },
    status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'pending' },
    source: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'checkout' }, // checkout | api | admin
    orderId: { type: DataTypes.INTEGER, allowNull: true }, // booking the code was used on (package order)
    bookingId: { type: DataTypes.INTEGER, allowNull: true }, // … or hotel booking
    qualifyingType: { type: DataTypes.STRING(8), allowNull: true }, // package | hotel
    qualifyingId: { type: DataTypes.INTEGER, allowNull: true },
    qualifyingNumber: { type: DataTypes.STRING(40), allowNull: true },
    qualifyingAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: true },
    referrerReward: money(),
    refereeReward: money(),
    referrerTxnId: { type: DataTypes.INTEGER, allowNull: true }, // WcWalletTxn
    refereeTxnId: { type: DataTypes.INTEGER, allowNull: true },
    recovered: money(), // taken back on reversal
    shortfall: money(), // could not be taken back (already spent)
    qualifiedAt: { type: DataTypes.DATE, allowNull: true },
    rewardedAt: { type: DataTypes.DATE, allowNull: true },
    lockedAt: { type: DataTypes.DATE, allowNull: true }, // final: a later cancellation no longer reverses it
    reversedAt: { type: DataTypes.DATE, allowNull: true },
    closedReason: { type: DataTypes.STRING(300), allowNull: true }, // rejected / expired / reversed because …
    expiresAt: { type: DataTypes.DATE, allowNull: true }, // pending until
    ip: { type: DataTypes.STRING(64), allowNull: true },
    notes: { type: DataTypes.JSON, allowNull: true }, // timeline [{ at, by, text }]
    createdById: { type: DataTypes.INTEGER, allowNull: true },
  }, {
    sequelize, modelName: 'Referral', tableName: 'referrals', underscored: true,
    indexes: [{ fields: ['status'] }, { fields: ['referrer_id'] }, { fields: ['code_id'] }, { fields: ['referee_email'] }, { fields: ['referee_phone'] }, { fields: ['created_at'] }],
  });

  return { ReferralCode, Referral };
}

export default defineModels;
