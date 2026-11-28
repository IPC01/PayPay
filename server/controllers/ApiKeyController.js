const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const {
  ApiKey,
  ApiKeyScope,
  ApiKeyWallet,
  Permission,
  Wallet,
  User
} = require('../models');
const { encryptApiKey, decryptApiKey } = require('../helpers/apiKeyCrypto');

// Limita tentativas erradas de palavra-passe ao revelar chaves (por utilizador).
const REVEAL_MAX_FAILURES = 5;
const REVEAL_WINDOW_MS = 15 * 60 * 1000;
const revealFailures = new Map();

function isRevealBlocked(userId) {
  const entry = revealFailures.get(userId);
  if (!entry) return false;
  if (Date.now() - entry.firstAt > REVEAL_WINDOW_MS) {
    revealFailures.delete(userId);
    return false;
  }
  return entry.count >= REVEAL_MAX_FAILURES;
}

function registerRevealFailure(userId) {
  const entry = revealFailures.get(userId);
  if (!entry || Date.now() - entry.firstAt > REVEAL_WINDOW_MS) {
    revealFailures.set(userId, { count: 1, firstAt: Date.now() });
  } else {
    entry.count += 1;
  }
}
const { hasApprovedKyc } = require('../helpers/kycHelper');
const { hasActivePackage, getAllowedScopesForUser } = require('../helpers/subscriptionHelper');

class ApiKeyController {

  async create(req, res) {
    try {

      const userId = req.user.userId;

      if (!(await hasApprovedKyc(userId, req.user.roleId))) {
        return res.status(403).json({ error: 'KYC deve ser aprovado para criar chaves de API' });
      }

      if (!(await hasActivePackage(userId, req.user.roleId))) {
        return res.status(403).json({ error: 'Deve subscrever um pacote para poder criar chaves de API' });
      }

      const {
        name,
        scopes = [],
        expiresAt,
        walletIds = []
      } = req.body;

      if (!name) {
        return res.status(400).json({
          error: 'Name is required'
        });
      }

      const allowedScopes = await getAllowedScopesForUser(userId, req.user.roleId);
      if (allowedScopes) {
        const disallowed = scopes.filter((scope) => !allowedScopes.includes(scope));
        if (disallowed.length > 0) {
          return res.status(403).json({
            error: `O seu pacote não permite os seguintes escopos: ${disallowed.join(', ')}`
          });
        }
      }

      if (!Array.isArray(walletIds) || walletIds.length === 0) {
        return res.status(400).json({
          error: 'Selecione pelo menos uma carteira para associar à chave'
        });
      }

      const wallets = await Wallet.findAll({
        where: { id: walletIds, userId }
      });

      if (wallets.length !== walletIds.length) {
        return res.status(400).json({
          error: 'Uma ou mais carteiras selecionadas não pertencem ao utilizador'
        });
      }

      const payload = {
        userId,
        name,
        scopes,
        walletIds
      };

      const options = {};
      if (expiresAt) {
        const expiresInSeconds = Math.max(1, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000));
        options.expiresIn = expiresInSeconds;
      }

      const rawKey = jwt.sign(payload, process.env.JWT_SECRET, options);
      const keyHash = crypto
        .createHash('sha256')
        .update(rawKey)
        .digest('hex');

      const apiKey = await ApiKey.create({
        userId,
        name,
        expiresAt,
        keyHash,
        keyEncrypted: encryptApiKey(rawKey)
      });

      for (const scopeName of scopes) {

        const permission =
          await Permission.findOne({
            where: {
              name: scopeName
            }
          });

        if (!permission) {

          await apiKey.destroy();

          return res.status(400).json({
            error: `Invalid scope: ${scopeName}`
          });
        }

        await ApiKeyScope.create({
          apiKeyId: apiKey.id,
          permission: permission.name
        });
      }

      for (const wallet of wallets) {
        await ApiKeyWallet.create({
          apiKeyId: apiKey.id,
          walletId: wallet.id
        });
      }

      return res.status(201).json({
        message: 'API Key created successfully',

        tokenType: 'Bearer',

        token: rawKey,
        bearerToken: rawKey,

        authorizationHeader:
          `Bearer ${rawKey}`,

        expiresAt: apiKey.expiresAt
      });

    } catch (error) {

      return res.status(500).json({
        error: error.message
      });

    }
  }

  async list(req, res) {
    try {

      const userId = req.user.userId;

      const apiKeys = await ApiKey.findAll({
        where: { userId },

        attributes: [
          'id',
          'name',
          'expiresAt',
          'isActive',
          'lastUsedAt',
          'createdAt',
          'keyEncrypted'
        ],

        include: [
          {
            model: Wallet,
            attributes: ['id', 'walletCode', 'walletName'],
            through: { attributes: [] }
          }
        ]
      });

      // Nunca devolve a chave cifrada: só indica se pode ser revelada.
      return res.json({
        apiKeys: apiKeys.map((apiKey) => {
          const { keyEncrypted, ...data } = apiKey.toJSON();
          return { ...data, canReveal: Boolean(keyEncrypted) };
        })
      });

    } catch (error) {

      return res.status(500).json({
        error: error.message
      });

    }
  }

  async update(req, res) {
    try {

      const userId = req.user.userId;
      const { id } = req.params;

      const {
        isActive,
        expiresAt,
        action
      } = req.body;

      const apiKey =
        await ApiKey.findOne({
          where: {
            id,
            userId
          }
        });

      if (!apiKey) {
        return res.status(404).json({
          error: 'API key not found'
        });
      }

      if (
        typeof isActive !== 'undefined'
      ) {
        apiKey.isActive = Boolean(isActive);
      }

      if (action === 'renew') {

        apiKey.expiresAt = new Date(
          Date.now() +
          (30 * 24 * 60 * 60 * 1000)
        );

      } else if (expiresAt) {

        const parsed =
          new Date(expiresAt);

        if (
          Number.isNaN(
            parsed.getTime()
          )
        ) {
          return res.status(400).json({
            error: 'Invalid expiresAt date'
          });
        }

        apiKey.expiresAt = parsed;
      }

      await apiKey.save();

      return res.json({
        apiKey
      });

    } catch (error) {

      return res.status(500).json({
        error: error.message
      });

    }
  }

  // Mostra a chave em claro depois de confirmar a palavra-passe do utilizador.
  async reveal(req, res) {
    const userId = req.user.userId;
    const password = req.body?.password;
    if (req.body) delete req.body.password;

    try {
      if (typeof password !== 'string' || password.length === 0) {
        return res.status(400).json({ error: 'Informe a sua palavra-passe para ver a chave.' });
      }

      if (isRevealBlocked(userId)) {
        return res.status(429).json({
          error: 'Demasiadas tentativas com palavra-passe errada. Tente novamente dentro de 15 minutos.'
        });
      }

      const user = await User.findByPk(userId, { attributes: ['passwordHash'] });
      if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
        registerRevealFailure(userId);
        return res.status(403).json({ error: 'Palavra-passe incorreta.' });
      }
      revealFailures.delete(userId);

      const apiKey = await ApiKey.findOne({ where: { id: req.params.id, userId } });
      if (!apiKey) {
        return res.status(404).json({ error: 'API key not found' });
      }

      if (!apiKey.keyEncrypted) {
        return res.status(409).json({
          error: 'Esta chave foi criada antes desta funcionalidade e não pode ser revelada. Crie uma nova chave se precisar dela.'
        });
      }

      const rawKey = decryptApiKey(apiKey.keyEncrypted);
      res.set('Cache-Control', 'no-store');
      return res.json({
        id: apiKey.id,
        name: apiKey.name,
        tokenType: 'Bearer',
        token: rawKey,
        authorizationHeader: `Bearer ${rawKey}`,
        expiresAt: apiKey.expiresAt
      });
    } catch (error) {
      console.error('API key reveal failed:', error.message);
      return res.status(500).json({ error: 'Não foi possível mostrar a chave. Tente novamente.' });
    }
  }

  async delete(req, res) {
    try {

      const userId = req.user.userId;
      const { id } = req.params;

      const apiKey =
        await ApiKey.findOne({
          where: {
            id,
            userId
          }
        });

      if (!apiKey) {
        return res.status(404).json({
          error: 'API key not found'
        });
      }

      await apiKey.destroy();

      return res.json({
        success: true
      });

    } catch (error) {

      return res.status(500).json({
        error: error.message
      });

    }
  }
}

module.exports = new ApiKeyController();
module.exports._resetRevealFailures = () => revealFailures.clear();