/**
 * Agent reference-code bookings. Nothing is deleted: agents go to the Trash, coupons are disabled,
 * commissions change status, payouts are cancelled — every change keeps its history.
 */
import { DataTypes, Model } from 'sequelize';

export function defineModels(sequelize) {
  const money = (nullable = false) => ({ type: DataTypes.DECIMAL(12, 2), allowNull: nullable, ...(nullable ? {} : { defaultValue: 0 }) });

  /** A travel agent / partner. Logs in as an admin user with the "Agent" role. */
  class Agent extends Model {}
  Agent.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    userId: { type: DataTypes.INTEGER, allowNull: true, unique: true }, // login (null while an application waits)
    code: { type: DataTypes.STRING(24), allowNull: false, unique: true }, // agent reference code, e.g. AG-RAVI01
    name: { type: DataTypes.STRING(150), allowNull: false },
    company: { type: DataTypes.STRING(150), allowNull: true },
    email: { type: DataTypes.STRING(190), allowNull: false },
    phone: { type: DataTypes.STRING(40), allowNull: true },
    city: { type: DataTypes.STRING(100), allowNull: true },
    state: { type: DataTypes.STRING(100), allowNull: true },
    gstin: { type: DataTypes.STRING(15), allowNull: true },
    pan: { type: DataTypes.STRING(10), allowNull: true },
    status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'pending' }, // pending | active | suspended | rejected
    statusReason: { type: DataTypes.STRING(300), allowNull: true },
    tier: { type: DataTypes.STRING(40), allowNull: true }, // fixed tier name (null = automatic by sales)
    packagesRate: { type: DataTypes.DECIMAL(5, 2), allowNull: true }, // % override (null = tier rate)
    hotelsRate: { type: DataTypes.DECIMAL(5, 2), allowNull: true },
    canCreateCoupons: { type: DataTypes.BOOLEAN, allowNull: true }, // null = setting
    payout: { type: DataTypes.JSON, allowNull: true }, // { method: upi|bank, upiId, accountName, accountNumber, ifsc, bankName }
    notes: { type: DataTypes.TEXT, allowNull: true }, // team only
    source: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'admin' }, // admin | application
    approvedAt: { type: DataTypes.DATE, allowNull: true },
    approvedById: { type: DataTypes.INTEGER, allowNull: true },
    invitedAt: { type: DataTypes.DATE, allowNull: true },
    createdById: { type: DataTypes.INTEGER, allowNull: true },
    deletedById: { type: DataTypes.INTEGER, allowNull: true },
  }, { sequelize, modelName: 'Agent', tableName: 'agents', underscored: true, paranoid: true, indexes: [{ fields: ['status'] }, { fields: ['email'] }] });

  /** A WooCommerce coupon that belongs to an agent (the coupon itself lives in wc_coupons). */
  class AgentCoupon extends Model {}
  AgentCoupon.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    agentId: { type: DataTypes.INTEGER, allowNull: false },
    couponId: { type: DataTypes.INTEGER, allowNull: false, unique: true },
    code: { type: DataTypes.STRING(64), allowNull: false, unique: true }, // lower case, as WooCommerce stores it
    byAgent: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    createdById: { type: DataTypes.INTEGER, allowNull: true },
  }, { sequelize, modelName: 'AgentCoupon', tableName: 'agent_coupons', underscored: true, indexes: [{ fields: ['agent_id'] }] });

  /**
   * One booking brought by an agent and its commission.
   * status: pending (booked) · approved (earned, payable) · paid · cancelled (booking cancelled before payout)
   *         · reversed (cancelled after payout — taken from the next payout) · recovered (taken back)
   */
  class AgentBooking extends Model {}
  AgentBooking.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    agentId: { type: DataTypes.INTEGER, allowNull: false },
    type: { type: DataTypes.STRING(8), allowNull: false }, // package | hotel
    refId: { type: DataTypes.INTEGER, allowNull: false }, // WcOrder / HotelBooking id
    number: { type: DataTypes.STRING(40), allowNull: true },
    via: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'coupon' }, // coupon | reference | manual
    code: { type: DataTypes.STRING(64), allowNull: true }, // coupon or reference code used
    title: { type: DataTypes.STRING(255), allowNull: true }, // package / hotel name
    customerId: { type: DataTypes.INTEGER, allowNull: true },
    customerName: { type: DataTypes.STRING(190), allowNull: true },
    travellers: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    travelDate: { type: DataTypes.DATEONLY, allowNull: true }, // departure / check-in
    endDate: { type: DataTypes.DATEONLY, allowNull: true }, // check-out
    amount: money(), // booking total
    discount: money(),
    base: money(), // commission base
    rate: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
    commission: money(),
    adjusted: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }, // changed by the team
    status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'pending' },
    bookingStatus: { type: DataTypes.STRING(20), allowNull: true },
    payoutId: { type: DataTypes.INTEGER, allowNull: true },
    recoveryPayoutId: { type: DataTypes.INTEGER, allowNull: true },
    approvedAt: { type: DataTypes.DATE, allowNull: true },
    cancelledAt: { type: DataTypes.DATE, allowNull: true },
    bookedAt: { type: DataTypes.DATE, allowNull: true },
    notes: { type: DataTypes.JSON, allowNull: true }, // [{ at, by, text }]
  }, {
    sequelize, modelName: 'AgentBooking', tableName: 'agent_bookings', underscored: true,
    indexes: [{ unique: true, fields: ['type', 'ref_id'] }, { fields: ['agent_id', 'status'] }, { fields: ['travel_date'] }, { fields: ['booked_at'] }],
  });

  /** Commission paid to an agent (TDS deducted). */
  class AgentPayout extends Model {}
  AgentPayout.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    agentId: { type: DataTypes.INTEGER, allowNull: false },
    number: { type: DataTypes.STRING(30), allowNull: false, unique: true }, // AP-2026-0001
    gross: money(),
    deductions: money(), // reversed commissions taken back
    tdsPercent: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
    tds: money(),
    net: money(),
    items: { type: DataTypes.JSON, allowNull: true }, // [{ id, number, type, commission, sign }]
    status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'pending' }, // pending | paid | cancelled
    payoutTo: { type: DataTypes.JSON, allowNull: true }, // masked snapshot of the agent's payout details
    method: { type: DataTypes.STRING(20), allowNull: true },
    reference: { type: DataTypes.STRING(120), allowNull: true }, // UTR / transaction id
    note: { type: DataTypes.STRING(500), allowNull: true },
    paidAt: { type: DataTypes.DATE, allowNull: true },
    paidById: { type: DataTypes.INTEGER, allowNull: true },
    cancelledAt: { type: DataTypes.DATE, allowNull: true },
    createdById: { type: DataTypes.INTEGER, allowNull: true },
  }, { sequelize, modelName: 'AgentPayout', tableName: 'agent_payouts', underscored: true, indexes: [{ fields: ['agent_id', 'status'] }] });

  return { Agent, AgentCoupon, AgentBooking, AgentPayout };
}

export default defineModels;
