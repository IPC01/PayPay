const { AuditLog } = require('../models');

const MAX_FIELD_LENGTH = 255;

function clip(value, max = MAX_FIELD_LENGTH) {
  if (value === null || value === undefined) return null;
  const text = String(value);
  return text.length > max ? text.slice(0, max) : text;
}

function serializeDetails(details) {
  if (details === null || details === undefined) return null;
  if (typeof details === 'string') return details;
  try {
    return JSON.stringify(details);
  } catch (_) {
    return null;
  }
}

// Usa req.ip (respeita a configuração 'trust proxy' do Express) em vez de ler X-Forwarded-For
// diretamente, que o cliente pode falsificar.
function clientIp(req) {
  return req?.ip || req?.socket?.remoteAddress || null;
}

async function createAuditLog({ userId, action, entity = null, entityId = null, ip = null, userAgent = null, details = null, transaction = null }) {
  return AuditLog.create({
    userId,
    action: clip(action),
    entity: clip(entity),
    entityId: clip(entityId),
    ip: clip(ip, 64),
    userAgent: clip(userAgent),
    details: serializeDetails(details)
  }, { transaction });
}

// Regista uma atividade a partir de um pedido HTTP. Nunca lança: uma falha no registo
// não pode impedir a operação do utilizador.
async function logActivity(req, { userId, action, entity = null, entityId = null, details = null }) {
  const actorId = userId ?? req?.user?.userId;
  if (!actorId || !action) return null;
  try {
    return await createAuditLog({
      userId: actorId,
      action,
      entity,
      entityId: entityId === null || entityId === undefined ? null : String(entityId),
      ip: clientIp(req),
      userAgent: req?.headers?.['user-agent'] || null,
      details
    });
  } catch (error) {
    console.warn('[audit] não foi possível registar a atividade:', error.message);
    return null;
  }
}

// Pedidos que já têm um registo próprio e mais descritivo, ou que só geram ruído.
const SKIPPED_REQUEST_PATTERNS = [
  /^\/api\/audit\b/,
  /^\/api\/auth\/logout\b/,
  /^\/api\/notifications\b/,
  /^\/api\/admin\/users\/[^/]+\/(approve|reject)$/
];

// Regista automaticamente todos os pedidos que alteram dados (POST/PUT/PATCH/DELETE)
// feitos por utilizadores autenticados, com a rota, o alvo e o resultado.
function trackRequestActivity(req, res) {
  if (!req?.method || typeof res?.on !== 'function') return;
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return;
  const path = (req.originalUrl || req.url || '').split('?')[0];
  if (SKIPPED_REQUEST_PATTERNS.some((pattern) => pattern.test(path))) return;

  res.on('finish', () => {
    const route = req.route?.path ? `${req.baseUrl || ''}${req.route.path}` : path;
    const targetId = req.params?.id || req.params?.walletId || null;
    logActivity(req, {
      action: `${req.method} ${route}`,
      entity: 'Request',
      entityId: targetId,
      details: { method: req.method, path, status: res.statusCode }
    });
  });
}

// Formato devolvido pela API para uma entrada do histórico (details já em objeto)
function parseDetails(details) {
  if (!details) return null;
  try {
    return JSON.parse(details);
  } catch (_) {
    return { text: details };
  }
}

function serializeActivity(log) {
  const data = typeof log.toJSON === 'function' ? log.toJSON() : log;
  return {
    id: data.id,
    userId: data.userId,
    action: data.action,
    entity: data.entity,
    entityId: data.entityId,
    ip: data.ip,
    userAgent: data.userAgent,
    details: parseDetails(data.details),
    createdAt: data.createdAt,
    user: data.User
      ? { id: data.User.id, name: data.User.name, email: data.User.email, role: data.User.Role?.name || null }
      : null
  };
}

module.exports = {
  serializeActivity,
  createAuditLog,
  logActivity,
  trackRequestActivity,
  clientIp
};
