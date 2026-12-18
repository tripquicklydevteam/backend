/** Global Trash page: everything moved to the Trash, across all content types + media. */
import trashService from '../services/trashService.js';
import registry from '../models/registry.js';

export const trashController = {
  async page(req, res) {
    const type = registry.has(String(req.query.type || '')) || req.query.type === 'media' ? String(req.query.type) : '';
    const overview = await trashService.overview(req.user, { type, q: String(req.query.q || '').slice(0, 100) });
    res.render('trash/index', {
      title: 'Trash',
      overview,
      type,
      q: req.query.q || '',
      canDeletePermanently: trashService.canDeletePermanently(req.user),
      autoEmptyDays: trashService.autoEmptyDays(),
    });
  },

  async empty(req, res) {
    const removed = await trashService.empty(req.user, {});
    req.flash('success', removed ? `Trash emptied — ${removed} item(s) permanently deleted.` : 'The Trash is already empty.');
    res.redirect('/admin/trash');
  },
};

export default trashController;
