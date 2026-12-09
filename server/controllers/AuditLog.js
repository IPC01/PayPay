const { AuditLog } = require('../models');
const { logActivity } = require('../helpers/auditLogger');
const { isStaff } = require('../middleware/staffAccess');

// Eventos que o cliente (frontend) pode registar diretamente
const CLIENT_EVENT_ACTIONS = new Set(['page_view', 'view_wallets_page']);

class AuditLogController {

  async list(req, res) {
    try {
      const { entity, entityId } = req.query;
      const where = {};

      if (entity) {
        where.entity = entity;
      }

      if (entityId) {
        where.entityId = entityId;
      }

      // Clientes só veem o seu próprio histórico; a equipa vê tudo
      if (!isStaff(req.user)) {
        where.userId = req.user.userId;
      }

      const logs = await AuditLog.findAll({
        where,
        order: [['createdAt', 'DESC']],
        limit: 500
      });

      return res.json(logs);

    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }

  async create(req, res) {
    try {
      const { action, entity, entityId, path } = req.body || {};
      if (!CLIENT_EVENT_ACTIONS.has(action)) {
        return res.status(400).json({ error: 'Evento não suportado' });
      }

      const audit = await logActivity(req, {
        action,
        entity: typeof entity === 'string' ? entity : null,
        entityId: entityId ?? null,
        details: typeof path === 'string' ? { path: path.slice(0, 200) } : null
      });

      return res.status(201).json(audit || {});
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }
}

module.exports = new AuditLogController();
