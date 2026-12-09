const AuthService = require('../services/AuthService');
const { Op } = require('sequelize');
const { User, Role, AuditLog } = require('../models');
const { createAuditLog, logActivity, clientIp, serializeActivity } = require('../helpers/auditLogger');

// simples "logout" via blacklist em memória (MVP)
const tokenBlacklist = new Set();

const EXPOSED_ERROR_CODES = new Set([
  'EMAIL_SEND_FAILED',
  'OTP_RATE_LIMITED',
  'ACCOUNT_PENDING',
  'ACCOUNT_REJECTED',
  'ACCOUNT_BLOCKED'
]);

function sendCodeError(res, err, fallbackStatus) {
  if (err.retryAfter) res.set('Retry-After', String(err.retryAfter));
  return res.status(err.status || fallbackStatus).json({
    error: err.message,
    ...(EXPOSED_ERROR_CODES.has(err.code) ? { code: err.code } : {}),
    ...(err.retryAfter ? { retryAfter: err.retryAfter } : {})
  });
}

// Tentativas falhadas numa conta existente ficam no histórico do cliente (sinal de acesso indevido).
async function logFailedSignIn(req, email, err) {
  if (!email) return;
  try {
    const user = await User.findOne({ where: { email }, attributes: ['id'] });
    if (!user) return;
    const reason = err.code || (err.message === 'Invalid credentials' ? 'INVALID_PASSWORD' : 'INVALID_CODE');
    await logActivity(req, {
      userId: user.id,
      action: 'login_failed',
      entity: 'User',
      entityId: user.id,
      details: { reason }
    });
  } catch (_) {
    // o registo de tentativas nunca altera a resposta
  }
}

class AuthController {
  async requestRegistrationCode(req, res) {
    try {
      const { name, email } = req.body;

      const result = await AuthService.requestRegistrationCode(name, email);

      return res.json(result);
    } catch (err) {
      return sendCodeError(res, err, 400);
    }
  }

  async verifyCredentials(req, res) {
    try {
      const { email, password } = req.body;

      const result = await AuthService.verifyCredentials(email, password);

      return res.json({
        message: 'Credentials valid. Verification code sent.',
        userId: result.userId,
        roleId: result.roleId,
        email: result.email,
        otpToken: result.otpToken,
        expiresIn: result.expiresIn
      });
    } catch (err) {
      if (err.code !== 'OTP_RATE_LIMITED' && err.code !== 'EMAIL_SEND_FAILED') {
        await logFailedSignIn(req, req.body?.email, err);
      }
      return sendCodeError(res, err, 401);
    }
  }

  async register(req, res) {
    try {
      const { name, email, password, otpToken, otp } = req.body;

      const result = await AuthService.register(name, email, password, otpToken, otp);

      await logActivity(req, {
        userId: result.user.id,
        action: 'register',
        entity: 'User',
        entityId: result.user.id
      });

      return res.status(201).json({
        message: 'Conta criada. Aguarda aprovação da equipa antes de poder entrar.',
        pendingApproval: true,
        user: result.user
      });

    } catch (err) {
      return res.status(400).json({
        error: err.message
      });
    }
  }

  async login(req, res) {
    try {
      const { email, password, otpToken, otp } = req.body;

      const result = await AuthService.login(email, password, otpToken, otp);

      await logActivity(req, {
        userId: result.userId,
        action: 'login',
        entity: 'User',
        entityId: result.userId
      });
      await User.update(
        { lastLoginAt: new Date(), lastLoginIp: clientIp(req) },
        { where: { id: result.userId } }
      ).catch((error) => console.warn('[auth] lastLoginAt não atualizado:', error.message));

      return res.json({
        message: 'Login successful',
        token: result.token,
        expiresIn: result.expiresIn,
        expiresAt: result.expiresAt
      });

    } catch (err) {
      await logFailedSignIn(req, req.body?.email, err);
      return sendCodeError(res, err, 401);
    }
  }

  async forgotPassword(req, res) {
    try {
      const { email } = req.body;
      const result = await AuthService.forgotPassword(email);
      return res.json(result);
    } catch (err) {
      return res.status(err.status || 400).json({ error: err.message });
    }
  }

  async resetPassword(req, res) {
    try {
      const { token, password } = req.body;

      if (!token || !password) {
        return res.status(400).json({ error: 'Token and password are required' });
      }

      const result = await AuthService.resetPassword(token, password);
      return res.json(result);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
  }

  async logout(req, res) {
    try {
      const token = req.headers.authorization?.split(' ')[1];

      if (!token) {
        return res.status(400).json({ error: 'Token missing' });
      }

      await createAuditLog({
        userId: req.user?.userId || null,
        action: 'logout',
        entity: 'User',
        entityId: String(req.user?.userId || ''),
        ip: req.ip,
        userAgent: req.headers['user-agent']
      });

      tokenBlacklist.add(token);

      return res.json({
        message: 'Logout successful'
      });

    } catch (err) {
      return res.status(500).json({
        error: err.message
      });
    }
  }

  async me(req, res) {
    try {
      const user = await User.findByPk(req.user.userId, {
        attributes: ['id', 'name', 'email', 'createdAt', 'profilePhotoUrl', 'roleId', 'lastLoginAt', 'lastLoginIp', 'approvalStatus'],
        include: [{ model: Role, attributes: ['id', 'name'] }]
      });

      if (!user) {
        return res.status(404).json({ error: 'User not found' });
      }

      return res.json(user);
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }

  // GET /api/auth/activity — histórico da própria conta (sessões, tentativas falhadas e operações).
  // As páginas visitadas ficam de fora: só interessam à equipa e tornariam a lista ilegível.
  async myActivity(req, res) {
    try {
      const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
      const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
      const where = {
        userId: req.user.userId,
        action: { [Op.notIn]: ['page_view', 'view_wallets_page'] }
      };
      if (req.query.category === 'security') {
        where.action = { [Op.in]: ['login', 'logout', 'login_failed', 'register'] };
      }

      const { rows, count } = await AuditLog.findAndCountAll({
        where,
        order: [['createdAt', 'DESC']],
        limit,
        offset: (page - 1) * limit
      });

      const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const failedLogins30d = await AuditLog.count({
        where: { userId: req.user.userId, action: 'login_failed', createdAt: { [Op.gte]: since } }
      });

      return res.json({
        items: rows.map(serializeActivity),
        total: count,
        page,
        pages: Math.max(1, Math.ceil(count / limit)),
        failedLogins30d
      });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }

  isBlacklisted(token) {
    return tokenBlacklist.has(token);
  }
}

module.exports = new AuthController();
module.exports.tokenBlacklist = tokenBlacklist;