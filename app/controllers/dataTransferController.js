/** Import / Export for every admin section (see services/dataTransferService.js). */
import multer from 'multer';
import dataTransferService, { LIMITS } from '../services/dataTransferService.js';
import requestContext from '../services/requestContext.js';
import { HttpError, badRequest } from '../services/errors.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: LIMITS.importBytes, files: 1, fields: 20 },
  fileFilter(req, file, cb) {
    const ext = String(file.originalname || '').toLowerCase().split('.').pop();
    if (['csv', 'tsv', 'txt', 'xlsx', 'json', 'xml'].includes(ext)) return cb(null, true);
    if (ext === 'pdf') return cb(new HttpError(415, 'PDF files can only be exported. To import, use CSV, Excel (.xlsx), JSON or XML.'));
    if (ext === 'xls') return cb(new HttpError(415, 'Old .xls files are not supported — save the sheet as .xlsx or CSV.'));
    return cb(new HttpError(415, 'Use a CSV, Excel (.xlsx), JSON or XML file.'));
  },
}).single('file');

function receive(req, res) {
  const ctx = requestContext.get();
  return new Promise((resolve, reject) => {
    upload(req, res, (err) => requestContext.run(ctx || {}, () => {
      if (err?.code === 'LIMIT_FILE_SIZE') return reject(new HttpError(413, `The file is too large (max ${LIMITS.importBytes / 1024 / 1024} MB).`));
      return err ? reject(err) : resolve(req.file);
    }));
  });
}

const flag = (v) => ['1', 'true', 'on', 'yes'].includes(String(v ?? '').toLowerCase());

/** The list's query string without paging / format keys. */
function listQuery(req) {
  const { format, page, ...rest } = req.query;
  return rest;
}

function sendFile(res, file) {
  res.set('Content-Type', file.mime);
  res.set('Content-Disposition', `attachment; filename="${file.filename}"`);
  res.set('X-Content-Type-Options', 'nosniff');
  if (file.rows !== undefined) res.set('X-Export-Rows', String(file.rows));
  res.send(file.buffer);
}

export const dataTransferController = {
  /** Hub: every section the user can export / import. */
  async page(req, res) {
    const list = await dataTransferService.available(req.user);
    const groups = [];
    for (const d of list) {
      let g = groups.find((x) => x.name === d.group);
      if (!g) groups.push((g = { name: d.group, items: [] }));
      g.items.push(d);
    }
    res.render('data/index', { title: 'Import / Export', groups, formats: dataTransferService.EXPORT_FORMATS, limits: LIMITS });
  },

  async info(req, res) {
    res.json({ data: await dataTransferService.describe(req.user, req.params.key) });
  },

  async exportFile(req, res) {
    const file = await dataTransferService.exportFile(req.params.key, { user: req.user, query: listQuery(req), format: String(req.query.format || 'csv') });
    sendFile(res, file);
  },

  async template(req, res) {
    sendFile(res, await dataTransferService.templateFile(req.params.key, { user: req.user, format: String(req.query.format || 'csv') }));
  },

  async importFile(req, res) {
    const file = await receive(req, res);
    if (!file) throw badRequest('Choose a file to import.');
    const result = await dataTransferService.importFile(req.params.key, {
      user: req.user,
      buffer: file.buffer,
      filename: file.originalname,
      dryRun: req.body.confirm !== '1',
      options: { mode: req.body.mode, match: req.body.match, emptyCells: req.body.emptyCells, skipInvalid: flag(req.body.skipInvalid) },
    });
    res.json({ data: result });
  },
};

export default dataTransferController;
