/**
 * Events that can send an Email / SMS. Each event:
 *   hook      the system hook it listens to
 *   filter    optional extra condition a rule can set (content type, new status …)
 *   contacts  who can receive it besides the team (customer, guest, agent, referrer …)
 *   build(p, h) → { data (template variables), contacts: { key: { name, email, phone } }, filterValue, ref }
 *   sample    example data for previews and the variables list
 * h (helpers): { site, actor(user), contentInfo(uid,row), customer(id), statusLabel(kind, key), adminUrl }
 */
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o?.[k] !== undefined).map((k) => [k, o[k]]));
const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
const plain = (x) => (x?.get ? x.get({ plain: true }) : x || {});

const ORDER = (o, h) => {
  const x = plain(o);
  return {
    id: x.id, number: x.number || `#${x.id}`, status: x.status, statusLabel: h.statusLabel('order', x.status), total: num(x.total), amountPaid: num(x.amountPaid), balance: Math.max(0, (num(x.total) || 0) - (num(x.amountPaid) || 0)),
    discount: num(x.discountTotal), tax: num(x.taxTotal), travelDate: x.travelDate || null, paymentMethod: x.paymentMethodTitle || x.paymentMethod || null,
    customerName: x.customerName || null, customerEmail: x.customerEmail || null, customerPhone: x.customerPhone || null, adminUrl: h.adminUrl(`/admin/plugins/woocommerce/orders/${x.id}`),
  };
};
const BOOKING = (b, h) => {
  const x = plain(b);
  return {
    id: x.id, number: x.number || `#${x.id}`, hotelName: x.hotelName || null, checkIn: x.checkIn, checkOut: x.checkOut, nights: x.nights, rooms: x.roomsCount, guests: (x.adults || 0) + (x.children || 0),
    status: x.status, statusLabel: h.statusLabel('hotel', x.status), paymentStatus: x.paymentStatus, total: num(x.total), amountPaid: num(x.amountPaid), balance: Math.max(0, (num(x.total) || 0) - (num(x.amountPaid) || 0)),
    customerName: x.customerName || null, customerEmail: x.customerEmail || null, customerPhone: x.customerPhone || null, adminUrl: h.adminUrl(`/admin/plugins/hotel/bookings/${x.id}`),
  };
};
const ORDER_SAMPLE = { id: 1042, number: 'TQ-1042', status: 'processing', statusLabel: 'Processing', total: 76000, amountPaid: 19000, balance: 57000, discount: 4000, tax: 3619.05, travelDate: '2027-03-06', paymentMethod: 'Razorpay', customerName: 'Meera Rao', customerEmail: 'meera@example.com', customerPhone: '+919876543210', adminUrl: 'https://cms.example.com/admin/plugins/woocommerce/orders/1042' };
const BOOKING_SAMPLE = { id: 207, number: 'HB-1207', hotelName: 'Snow Peak Resort', checkIn: '2026-12-20', checkOut: '2026-12-23', nights: 3, rooms: 1, guests: 2, status: 'confirmed', statusLabel: 'Confirmed', paymentStatus: 'paid', total: 15750, amountPaid: 15750, balance: 0, customerName: 'Arjun Mehta', customerEmail: 'arjun@example.com', customerPhone: '+919812345678', adminUrl: 'https://cms.example.com/admin/plugins/hotel/bookings/207' };
const person = (name, email, phone) => ({ name: name || null, email: email || null, phone: phone || null });

export const EVENT_GROUPS = ['Content', 'Users & security', 'Packages (WooCommerce)', 'Hotels', 'TripQuickly Wallet', 'Referrals', 'Agents', 'Enquiries'];

export const EVENTS = {
  // ── Content (every collection / single type) ─────────────────────────────────
  ...Object.fromEntries([
    ['content.created', 'entry.afterCreate', 'Entry created'],
    ['content.updated', 'entry.afterUpdate', 'Entry updated'],
    ['content.published', 'entry.afterPublish', 'Entry published'],
    ['content.trashed', 'entry.afterTrash', 'Entry moved to the Trash'],
    ['content.restored', 'entry.afterRestore', 'Entry restored from the Trash'],
    ['content.deleted', 'entry.afterDelete', 'Entry deleted permanently'],
  ].map(([key, hook, label]) => [key, {
    group: 'Content', label, hook, filter: { kind: 'contentType', label: 'Content type' }, contacts: { record: 'Email / phone in the entry' },
    build(p, h) {
      const row = plain(p.after || p.before || {});
      const fields = row.data && typeof row.data === 'object' ? row.data : row;
      const info = h.contentInfo(p.uid, fields);
      const simple = Object.fromEntries(Object.entries(fields).filter(([, v]) => v === null || ['string', 'number', 'boolean'].includes(typeof v)).map(([k, v]) => [k, typeof v === 'string' ? v.slice(0, 500) : v]));
      const email = Object.entries(simple).find(([k, v]) => /e-?mail/i.test(k) && typeof v === 'string' && v.includes('@'))?.[1];
      const phone = Object.entries(simple).find(([k, v]) => /(phone|mobile|whatsapp)/i.test(k) && typeof v === 'string' && /\d{8,}/.test(v.replace(/\D/g, '')))?.[1];
      return {
        filterValue: p.uid, ref: `${p.uid}:${p.id}`,
        data: { contentType: { uid: p.uid, name: info.typeName }, entry: { id: p.id, title: info.title, ...simple, adminUrl: h.adminUrl(`/admin/content/${p.uid}/${p.id}`) } },
        contacts: { record: person(info.title, email, phone) },
      };
    },
    sample: { contentType: { uid: 'group-package', name: 'Group Package' }, entry: { id: 12, title: 'Kedarnath Yatra', slug: 'kedarnath-yatra', status: 'published', adminUrl: 'https://cms.example.com/admin/content/group-package/12' } },
  }])),

  // ── Users & security ─────────────────────────────────────────────────────────
  'user.created': { group: 'Users & security', label: 'Admin user added', hook: 'user.created', contacts: { user: 'The new user' },
    build: (p) => { const u = plain(p.user); const name = [u.firstname, u.lastname].filter(Boolean).join(' ') || u.email; return { ref: `user:${u.id}`, data: { newUser: { id: u.id, name, email: u.email } }, contacts: { user: person(name, u.email, null) } }; },
    sample: { newUser: { id: 7, name: 'Priya Nair', email: 'priya@example.com' } } },
  'user.deleted': { group: 'Users & security', label: 'Admin user removed', hook: 'user.deleted', contacts: {},
    build: (p) => { const u = plain(p.user); return { ref: `user:${u.id}`, data: { removedUser: { id: u.id, name: [u.firstname, u.lastname].filter(Boolean).join(' ') || u.email, email: u.email } }, contacts: {} }; },
    sample: { removedUser: { id: 7, name: 'Priya Nair', email: 'priya@example.com' } } },
  'password.lockout': { group: 'Users & security', label: 'Account locked (too many wrong passwords)', hook: 'password.lockout', contacts: { user: 'The locked user' },
    build: (p) => { const u = plain(p.user); return { ref: `lock:${u.id}`, data: { lockedUser: { name: [u.firstname, u.lastname].filter(Boolean).join(' ') || u.email, email: u.email }, ip: p.ip || null }, contacts: { user: person(u.firstname, u.email, null) } }; },
    sample: { lockedUser: { name: 'Priya Nair', email: 'priya@example.com' }, ip: '203.0.113.7' } },
  'media.uploaded': { group: 'Users & security', label: 'Files uploaded to the Media Library', hook: 'media.uploaded', contacts: {},
    build: (p) => ({ ref: `media:${(p.files || []).map((f) => f.id).join(',')}`, data: { files: { count: (p.files || []).length, names: (p.files || []).map((f) => f.name).slice(0, 10).join(', ') } }, contacts: {} }),
    sample: { files: { count: 2, names: 'kedarnath-1.jpg, kedarnath-2.jpg' } } },

  // ── Packages ────────────────────────────────────────────────────────────────
  'wc.orderCreated': { group: 'Packages (WooCommerce)', label: 'Package order placed', hook: 'wc.orderCreated', contacts: { customer: 'Customer' },
    build: (p, h) => { const o = ORDER(p.order, h); return { ref: `order:${o.id}`, data: { order: o }, contacts: { customer: person(o.customerName, o.customerEmail, o.customerPhone) } }; }, sample: { order: ORDER_SAMPLE } },
  'wc.orderStatusChanged': { group: 'Packages (WooCommerce)', label: 'Package order status changed', hook: 'wc.orderStatusChanged', filter: { kind: 'status', of: 'order', label: 'New status' }, contacts: { customer: 'Customer' },
    build: (p, h) => { const o = ORDER(p.order, h); return { filterValue: p.to, ref: `order:${o.id}:${p.to}`, data: { order: o, from: h.statusLabel('order', p.from), to: h.statusLabel('order', p.to) }, contacts: { customer: person(o.customerName, o.customerEmail, o.customerPhone) } }; },
    sample: { order: { ...ORDER_SAMPLE, status: 'cancelled', statusLabel: 'Cancelled' }, from: 'Processing', to: 'Cancelled' } },
  'wc.paymentReceived': { group: 'Packages (WooCommerce)', label: 'Payment received for a package order', hook: 'wc.paymentReceived', contacts: { customer: 'Customer' },
    build: (p, h) => { const o = ORDER(p.order, h); const pay = plain(p.payment); return { ref: `payment:${pay.id || o.id}`, data: { order: o, payment: { amount: num(pay.amount), method: pay.method, reference: pay.transactionId || pay.receiptNo || null } }, contacts: { customer: person(o.customerName, o.customerEmail, o.customerPhone) } }; },
    sample: { order: ORDER_SAMPLE, payment: { amount: 19000, method: 'razorpay', reference: 'pay_N8x2' } } },
  'wc.orderRefunded': { group: 'Packages (WooCommerce)', label: 'Package order refunded', hook: 'wc.orderRefunded', contacts: { customer: 'Customer' },
    build: (p, h) => { const o = ORDER(p.order, h); return { ref: `refund:${o.id}:${p.amount || ''}`, data: { order: o, refund: { amount: num(p.amount), reason: p.reason || null } }, contacts: { customer: person(o.customerName, o.customerEmail, o.customerPhone) } }; },
    sample: { order: ORDER_SAMPLE, refund: { amount: 19000, reason: 'Plans changed' } } },

  // ── Hotels ──────────────────────────────────────────────────────────────────
  'hotel.bookingCreated': { group: 'Hotels', label: 'Hotel booking made', hook: 'hotel.bookingCreated', contacts: { customer: 'Guest' },
    build: (p, h) => { const b = BOOKING(p.booking, h); return { ref: `hotel:${b.id}`, data: { booking: b }, contacts: { customer: person(b.customerName, b.customerEmail, b.customerPhone) } }; }, sample: { booking: BOOKING_SAMPLE } },
  'hotel.bookingStatus': { group: 'Hotels', label: 'Hotel booking status changed', hook: 'hotel.bookingStatus', filter: { kind: 'status', of: 'hotel', label: 'New status' }, contacts: { customer: 'Guest' },
    build: (p, h) => { const b = BOOKING(p.booking, h); return { filterValue: p.to, ref: `hotel:${b.id}:${p.to}`, data: { booking: b, from: h.statusLabel('hotel', p.from), to: h.statusLabel('hotel', p.to) }, contacts: { customer: person(b.customerName, b.customerEmail, b.customerPhone) } }; },
    sample: { booking: { ...BOOKING_SAMPLE, status: 'checked_in', statusLabel: 'Checked in' }, from: 'Confirmed', to: 'Checked in' } },
  'hotel.bookingModified': { group: 'Hotels', label: 'Hotel booking changed (dates, rooms, guests)', hook: 'hotel.bookingModified', contacts: { customer: 'Guest' },
    build: (p, h) => { const b = BOOKING(p.booking, h); return { ref: `hotel:${b.id}:mod:${Date.now()}`, data: { booking: b }, contacts: { customer: person(b.customerName, b.customerEmail, b.customerPhone) } }; }, sample: { booking: BOOKING_SAMPLE } },

  // ── Wallet ──────────────────────────────────────────────────────────────────
  'wc.walletChanged': { group: 'TripQuickly Wallet', label: 'TripQuickly Wallet credited / debited', hook: 'wc.walletChanged', filter: { kind: 'options', label: 'Only', options: { credit: 'Credits (money added)', debit: 'Debits (money used / taken)' } }, contacts: { customer: 'Customer' },
    async build(p, h) {
      const t = plain(p.txn); const c = await h.customer(p.customerId);
      return { filterValue: t.type, ref: `wallet:${t.id}`, data: { wallet: { name: h.walletName(), type: t.type, kind: t.kind, amount: num(t.amount), balance: num(t.balanceAfter), reason: t.reason || null, expiresAt: t.expiresAt || null }, customer: c || {} }, contacts: { customer: c ? person(c.name, c.email, c.phone) : person() } };
    },
    sample: { wallet: { name: 'TripQuickly Wallet', type: 'credit', kind: 'cancellation', amount: 19000, balance: 21500, reason: 'Cancellation of order TQ-1042', expiresAt: '2027-11-26' }, customer: { name: 'Meera Rao', firstName: 'Meera', email: 'meera@example.com', phone: '+919876543210' } } },

  // ── Referrals ───────────────────────────────────────────────────────────────
  'referral.rewarded': { group: 'Referrals', label: 'Referral rewarded (both wallets credited)', hook: 'referral.rewarded', contacts: { referrer: 'Sender (code owner)', referee: 'Receiver (new customer)' },
    build: (p) => ({ ref: `referral:${p.referral?.id}`, data: { referral: { code: p.referral?.code, booking: p.referral?.qualifyingNumber, referrerReward: p.referrerReward, refereeReward: p.refereeReward, wallet: p.wallet }, referrer: p.referrer || {}, referee: p.referee || {} }, contacts: { referrer: person(p.referrer?.name, p.referrer?.email, p.referrer?.phone), referee: person(p.referee?.name, p.referee?.email, p.referee?.phone) } }),
    sample: { referral: { code: 'TQ-7K2M9P', booking: 'TQ-1042', referrerReward: 500, refereeReward: 250, wallet: 'TripQuickly Wallet' }, referrer: { name: 'Asha Rao', firstName: 'Asha', email: 'asha@example.com', phone: '+919811100001' }, referee: { name: 'Chitra Iyer', firstName: 'Chitra', email: 'chitra@example.com', phone: '+919811100003' } } },
  'referral.reversed': { group: 'Referrals', label: 'Referral reward reversed', hook: 'referral.reversed', contacts: { referrer: 'Sender (code owner)', referee: 'Receiver (new customer)' },
    build: (p) => ({ ref: `referral:${p.referral?.id}:rev`, data: { referral: { code: p.referral?.code, booking: p.referral?.qualifyingNumber, reason: p.reason || null, wallet: p.wallet }, referrer: p.referrer || {}, referee: p.referee || {} }, contacts: { referrer: person(p.referrer?.name, p.referrer?.email, p.referrer?.phone), referee: person(p.referee?.name, p.referee?.email, p.referee?.phone) } }),
    sample: { referral: { code: 'TQ-7K2M9P', booking: 'TQ-1042', reason: 'order cancelled', wallet: 'TripQuickly Wallet' }, referrer: { name: 'Asha Rao', firstName: 'Asha' }, referee: { name: 'Chitra Iyer', firstName: 'Chitra' } } },

  // ── Agents ──────────────────────────────────────────────────────────────────
  'agents.applied': { group: 'Agents', label: 'Agent applied online', hook: 'agents.applied', contacts: { agent: 'The agent' },
    build: (p) => ({ ref: `agent:${p.agent?.id}:apply`, data: { agent: p.agent || {} }, contacts: { agent: person(p.agent?.name, p.agent?.email, p.agent?.phone) } }), sample: { agent: { name: 'Sara Travels', firstName: 'Sara', company: 'Sara Travels', code: 'AG-TGJ744', email: 'sara@example.com', phone: '+919876522222', city: 'Goa' } } },
  'agents.created': { group: 'Agents', label: 'Agent added by the team', hook: 'agents.created', contacts: { agent: 'The agent' },
    build: (p) => ({ ref: `agent:${p.agent?.id}:new`, data: { agent: p.agent || {} }, contacts: { agent: person(p.agent?.name, p.agent?.email, p.agent?.phone) } }), sample: { agent: { name: 'Ravi Kumar', firstName: 'Ravi', company: 'Ravi Travels', code: 'AG-RLW4WS', email: 'ravi@example.com', phone: '+919876511111' } } },
  'agents.statusChanged': { group: 'Agents', label: 'Agent approved / suspended / reactivated / rejected', hook: 'agents.statusChanged', filter: { kind: 'options', label: 'Only when', options: { approve: 'Approved', suspend: 'Suspended', reactivate: 'Reactivated', reject: 'Rejected' } }, contacts: { agent: 'The agent' },
    build: (p) => ({ filterValue: p.action, ref: `agent:${p.agent?.id}:${p.action}`, data: { agent: p.agent || {}, action: p.action, reason: p.reason || null }, contacts: { agent: person(p.agent?.name, p.agent?.email, p.agent?.phone) } }), sample: { agent: { name: 'Ravi Kumar', firstName: 'Ravi', code: 'AG-RLW4WS' }, action: 'approve', reason: null } },
  'agents.booking': { group: 'Agents', label: 'Booking made with an agent’s code', hook: 'agents.booking', contacts: { agent: 'The agent' },
    build: (p) => ({ ref: `agentbooking:${p.booking?.id}`, data: { agent: p.agent || {}, booking: { number: p.number, type: p.type === 'hotel' ? 'Hotel' : 'Package', title: p.booking?.title, customerName: p.customerName, commission: p.commission, code: p.booking?.code } }, contacts: { agent: person(p.agent?.name, p.agent?.email, p.agent?.phone) } }),
    sample: { agent: { name: 'Ravi Kumar', firstName: 'Ravi', code: 'AG-RLW4WS' }, booking: { number: 'TQ-1042', type: 'Package', title: 'Kedarnath Yatra', customerName: 'Meera Rao', commission: 3619.05, code: 'ag-rlw4ws' } } },
  'agents.payoutPaid': { group: 'Agents', label: 'Agent commission paid', hook: 'agents.payoutPaid', contacts: { agent: 'The agent' },
    build: (p) => ({ ref: `payout:${p.payout?.id}`, data: { agent: p.agent || {}, payout: { number: p.payout?.number, net: p.net, gross: p.gross, tds: p.tds, reference: p.reference } }, contacts: { agent: person(p.agent?.name, p.agent?.email, p.agent?.phone) } }),
    sample: { agent: { name: 'Ravi Kumar', firstName: 'Ravi', code: 'AG-RLW4WS' }, payout: { number: 'AP-2026-0001', net: 8866.67, gross: 9047.62, tds: 180.95, reference: 'UTR123456789' } } },

  // ── Enquiries ───────────────────────────────────────────────────────────────
  'contact.received': { group: 'Enquiries', label: 'Contact form message received', hook: 'contact.received', contacts: { sender: 'The person who wrote' },
    build: (p) => { const m = plain(p.message); return { ref: `contact:${m.id}`, data: { message: pick(m, ['reference', 'name', 'email', 'phone', 'phoneDisplay', 'place', 'message']) }, contacts: { sender: person(m.name, m.email, m.phone) } }; },
    sample: { message: { reference: 'CF-2026-0042', name: 'Kiran Shah', email: 'kiran@example.com', phone: '+919811100010', place: 'Pune', message: 'Do you have Char Dham packages in May?' } } },
};

/** Common variables in every template. */
export const COMMON_SAMPLE = { site: { name: 'TripQuickly', url: 'https://tripquickly.com', adminUrl: 'https://cms.example.com/admin' }, actor: { name: 'Admin', email: 'admin@example.com' }, today: '2026-11-26' };

export default EVENTS;
