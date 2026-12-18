/** Email & SMS notifications: templates, rules and the delivery log. Templates and rules go to the Trash, never deleted. */
import { DataTypes, Model } from 'sequelize';

export function defineModels(sequelize) {
  class NotifyEmailTemplate extends Model {}
  NotifyEmailTemplate.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    key: { type: DataTypes.STRING(80), allowNull: false, unique: true },
    name: { type: DataTypes.STRING(150), allowNull: false },
    subject: { type: DataTypes.STRING(250), allowNull: false },
    html: { type: DataTypes.TEXT, allowNull: false }, // body with {{placeholders}}
    useLayout: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }, // wrap in the branded layout
    enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    updatedById: { type: DataTypes.INTEGER, allowNull: true },
    deletedById: { type: DataTypes.INTEGER, allowNull: true },
  }, { sequelize, modelName: 'NotifyEmailTemplate', tableName: 'notify_email_templates', underscored: true, paranoid: true });

  class NotifySmsTemplate extends Model {}
  NotifySmsTemplate.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    key: { type: DataTypes.STRING(80), allowNull: false, unique: true },
    name: { type: DataTypes.STRING(150), allowNull: false },
    templateId: { type: DataTypes.STRING(64), allowNull: true }, // MSG91 template / flow id (DLT approved)
    senderId: { type: DataTypes.STRING(6), allowNull: true }, // overrides the default sender
    body: { type: DataTypes.TEXT, allowNull: true }, // the approved DLT text, ##var1## marks variables (preview & log)
    variables: { type: DataTypes.JSON, allowNull: true }, // [{ name: 'var1', value: '{{order.number}}' }]
    enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    updatedById: { type: DataTypes.INTEGER, allowNull: true },
    deletedById: { type: DataTypes.INTEGER, allowNull: true },
  }, { sequelize, modelName: 'NotifySmsTemplate', tableName: 'notify_sms_templates', underscored: true, paranoid: true });

  /** When <event> happens (and the filter matches) → send email and/or SMS with these templates to these recipients. */
  class NotifyRule extends Model {}
  NotifyRule.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    name: { type: DataTypes.STRING(150), allowNull: false },
    event: { type: DataTypes.STRING(60), allowNull: false },
    filterValue: { type: DataTypes.STRING(120), allowNull: true }, // content type uid / new status / option ('' = any)
    email: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    sms: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    emailTemplateId: { type: DataTypes.INTEGER, allowNull: true },
    smsTemplateId: { type: DataTypes.INTEGER, allowNull: true },
    recipients: { type: DataTypes.JSON, allowNull: true }, // [{ type: contact|actor|role|team|emails|phones, value }]
    enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }, // switched on / off by a Super Admin only
    enabledAt: { type: DataTypes.DATE, allowNull: true },
    enabledById: { type: DataTypes.INTEGER, allowNull: true },
    createdById: { type: DataTypes.INTEGER, allowNull: true },
    updatedById: { type: DataTypes.INTEGER, allowNull: true },
    deletedById: { type: DataTypes.INTEGER, allowNull: true },
  }, { sequelize, modelName: 'NotifyRule', tableName: 'notify_rules', underscored: true, paranoid: true, indexes: [{ fields: ['event', 'enabled'] }] });

  /** One email / SMS: queued → sent | failed (retried) | skipped (shield) | test (logged only). */
  class NotifyLog extends Model {}
  NotifyLog.init({
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    channel: { type: DataTypes.STRING(5), allowNull: false }, // email | sms
    event: { type: DataTypes.STRING(60), allowNull: false },
    ruleId: { type: DataTypes.INTEGER, allowNull: true },
    templateId: { type: DataTypes.INTEGER, allowNull: true },
    recipient: { type: DataTypes.STRING(190), allowNull: false }, // email / 91XXXXXXXXXX
    subject: { type: DataTypes.STRING(250), allowNull: true },
    body: { type: DataTypes.TEXT, allowNull: true }, // email HTML / SMS text as sent
    textBody: { type: DataTypes.TEXT, allowNull: true },
    vars: { type: DataTypes.JSON, allowNull: true }, // SMS variables sent to MSG91
    providerTemplateId: { type: DataTypes.STRING(64), allowNull: true },
    senderId: { type: DataTypes.STRING(6), allowNull: true },
    status: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'queued' },
    reason: { type: DataTypes.STRING(300), allowNull: true }, // why skipped / failed
    providerId: { type: DataTypes.STRING(120), allowNull: true },
    attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    sendAfter: { type: DataTypes.DATE, allowNull: true },
    sentAt: { type: DataTypes.DATE, allowNull: true },
    ref: { type: DataTypes.STRING(120), allowNull: true }, // record the message is about (dedupe)
    test: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }, // sent with "Send test"
    createdById: { type: DataTypes.INTEGER, allowNull: true },
  }, { sequelize, modelName: 'NotifyLog', tableName: 'notify_logs', underscored: true, indexes: [{ fields: ['status'] }, { fields: ['channel', 'created_at'] }, { fields: ['recipient'] }, { fields: ['event'] }] });

  return { NotifyEmailTemplate, NotifySmsTemplate, NotifyRule, NotifyLog };
}

export default defineModels;
