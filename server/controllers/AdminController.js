const { Op, fn, col } = require('sequelize');
const walletTransactionWhere = require('../helpers/walletTransactionWhere');
const { logActivity, serializeActivity } = require('../helpers/auditLogger');
const { isOperator } = require('../middleware/staffAccess');
const EmailService = require('../services/EmailService');
const {
  User, Wallet, WalletType, Transaction, Ticket, TicketMessage, Subscription, Package, Role,
  AuditLog, Kyc, WithdrawalRequest
} = require('../models');

// Filtros por categoria no histórico de atividade
const ACTIVITY_CATEGORIES = {
  auth: { action: { [Op.in]: ['login', 'logout', 'login_failed', 'register'] } },
  security: { action: { [Op.in]: ['login_failed', 'account_rejected'] } },
  review: { action: { [Op.in]: ['account_approved', 'account_rejected'] } },
  operations: { action: { [Op.regexp]: '^(POST|PUT|PATCH|DELETE) ' } },
  navigation: { action: { [Op.in]: ['page_view', 'view_wallets_page'] } }
};

function parseDate(value, endOfDay = false) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  if (endOfDay && /^\d{4}-\d{2}-\d{2}$/.test(String(value))) date.setHours(23, 59, 59, 999);
  return date;
}

// Indicadores adicionais do painel: aprovações, filas de trabalho, volumes e atividade recente.
async function buildPlatformOverview(now = new Date()) {
  const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const clientRole = { model: Role, attributes: [], where: { name: 'user' } };
  const volumeWhere = { type: { [Op.ne]: 'reversal' }, status: 'success' };
  const sumAmount = async (where) => Number(Number(await Transaction.sum('amount', { where: { ...volumeWhere, ...where } }) || 0).toFixed(2));

  const [
    clientCount,
    pendingApprovalCount,
    rejectedAccountCount,
    blockedUserCount,
    newClientsThisMonth,
    newClientsLastMonth,
    pendingKycCount,
    pendingWithdrawalCount,
    activeUsers24h,
    activeUsers7d,
    failedLogins24h,
    c2bVolume,
    b2cVolume,
    volume7d,
    statusRows,
    recentActivity,
    pendingAccounts
  ] = await Promise.all([
    User.count({ include: [clientRole] }),
    User.count({ where: { approvalStatus: 'pending' } }),
    User.count({ where: { approvalStatus: 'rejected' } }),
    User.count({ where: { isActive: false } }),
    User.count({ where: { createdAt: { [Op.gte]: monthStart } }, include: [clientRole] }),
    User.count({ where: { createdAt: { [Op.gte]: lastMonthStart, [Op.lt]: monthStart } }, include: [clientRole] }),
    Kyc.count({ where: { status: 'PENDING' } }),
    WithdrawalRequest.count({ where: { status: 'pending' } }),
    AuditLog.count({ where: { createdAt: { [Op.gte]: dayAgo } }, distinct: true, col: 'userId' }),
    AuditLog.count({ where: { createdAt: { [Op.gte]: weekAgo } }, distinct: true, col: 'userId' }),
    AuditLog.count({ where: { action: 'login_failed', createdAt: { [Op.gte]: dayAgo } } }),
    sumAmount({ paymentMode: 'C2B' }),
    sumAmount({ paymentMode: 'B2C' }),
    sumAmount({ createdAt: { [Op.gte]: weekAgo } }),
    Transaction.findAll({
      attributes: ['status', [fn('COUNT', col('id')), 'count']],
      group: ['status'],
      raw: true
    }),
    AuditLog.findAll({
      order: [['createdAt', 'DESC']],
      limit: 12,
      include: [{ model: User, attributes: ['id', 'name', 'email'], include: [{ model: Role, attributes: ['name'] }] }]
    }),
    User.findAll({
      where: { approvalStatus: 'pending' },
      attributes: ['id', 'name', 'email', 'createdAt'],
      order: [['createdAt', 'ASC']],
      limit: 5
    })
  ]);

  const transactionsByStatus = statusRows.reduce((acc, row) => {
    acc[String(row.status || 'unknown').toLowerCase()] = Number(row.count) || 0;
    return acc;
  }, {});

  return {
    clientCount,
    pendingApprovalCount,
    rejectedAccountCount,
    blockedUserCount,
    newClientsThisMonth,
    newClientsLastMonth,
    pendingKycCount,
    pendingWithdrawalCount,
    activeUsers24h,
    activeUsers7d,
    failedLogins24h,
    c2bVolume,
    b2cVolume,
    volume7d,
    transactionsByStatus,
    recentActivity: recentActivity.map(serializeActivity),
    pendingAccounts
  };
}

// Decisão sobre o registo de um cliente (aprovar/rejeitar), com email e registo de atividade.
async function reviewUser(req, res, approved) {
  try {
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 1000) : '';
    if (!approved && !note) {
      return res.status(400).json({ error: 'Indique o motivo da rejeição.' });
    }

    const user = await User.findByPk(req.params.id, { include: [{ model: Role, attributes: ['name'] }] });
    if (!user) return res.status(404).json({ error: 'Utilizador não encontrado' });
    if (user.id === req.user.userId) {
      return res.status(400).json({ error: 'Não pode rever o seu próprio registo.' });
    }

    const nextStatus = approved ? 'approved' : 'rejected';
    await user.update({
      approvalStatus: nextStatus,
      approvalReviewedBy: req.user.userId,
      approvalReviewedAt: new Date(),
      approvalNote: note || null
    });

    await logActivity(req, {
      action: approved ? 'account_approved' : 'account_rejected',
      entity: 'User',
      entityId: user.id,
      details: { targetName: user.name, targetEmail: user.email, note: note || undefined }
    });

    let emailSent = true;
    try {
      await EmailService.sendAccountReview({
        to: user.email,
        name: user.name,
        approved,
        note,
        loginUrl: `${(process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '')}/login`
      });
    } catch (error) {
      emailSent = false;
      console.warn('[admin] email de revisão da conta não enviado:', error.message);
    }

    return res.json({
      message: approved ? 'Conta aprovada.' : 'Registo rejeitado.',
      emailSent,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        approvalStatus: user.approvalStatus,
        approvalReviewedAt: user.approvalReviewedAt,
        approvalNote: user.approvalNote
      }
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}

class AdminController {
  async getStats(req, res) {
    try {
      const now = new Date();
      const days = Array.from({ length: 7 }, (_, index) => {
        const day = new Date(now);
        day.setDate(now.getDate() - (6 - index));
        day.setHours(0, 0, 0, 0);
        return day;
      });

      const [userCount, walletCount, transactionCount, activeWalletCount, openTicketCount, pendingTransactionsCount] = await Promise.all([
        User.count(),
        Wallet.count(),
        Transaction.count(),
        Wallet.count({ where: { status: 'ACTIVE' } }),
        Ticket.count({ where: { status: { [Op.in]: ['open', 'pending'] } } }),
        Transaction.count({ where: { status: 'pending' } })
      ]);

      const weeklyGrowth = await Promise.all(
        days.map(async (day) => {
          const nextDay = new Date(day);
          nextDay.setDate(day.getDate() + 1);
          return User.count({
            where: {
              createdAt: {
                [Op.gte]: day,
                [Op.lt]: nextDay
              }
            }
          });
        })
      );

      const dailyTransactions = await Promise.all(
        days.map(async (day) => {
          const nextDay = new Date(day);
          nextDay.setDate(day.getDate() + 1);
          return Transaction.count({
            where: {
              createdAt: {
                [Op.gte]: day,
                [Op.lt]: nextDay
              }
            }
          });
        })
      );

      // Lucros da plataforma: taxas retidas em transações C2B/B2C concluídas.
      // Estornos mantêm a taxa retida (contam); falhadas devolvem-na (não contam);
      // registos do tipo 'reversal' são excluídos para não duplicar a taxa original.
      const feeBaseWhere = {
        type: { [Op.ne]: 'reversal' },
        status: { [Op.in]: ['success', 'reversed'] }
      };
      const sumFees = async (where = {}) => {
        const total = await Transaction.sum('fee', { where: { ...feeBaseWhere, ...where } });
        return Number(Number(total || 0).toFixed(2));
      };

      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
      const [totalFeeRevenue, c2bFeeRevenue, b2cFeeRevenue, monthlyFeeRevenue] = await Promise.all([
        sumFees(),
        sumFees({ paymentMode: 'C2B' }),
        sumFees({ paymentMode: 'B2C' }),
        sumFees({ createdAt: { [Op.gte]: monthStart } })
      ]);

      const dailyFeeRevenue = await Promise.all(
        days.map(async (day) => {
          const nextDay = new Date(day);
          nextDay.setDate(day.getDate() + 1);
          return sumFees({ createdAt: { [Op.gte]: day, [Op.lt]: nextDay } });
        })
      );

      const overview = await buildPlatformOverview(now);

      return res.json({
        ...overview,
        userCount,
        walletCount,
        transactionCount,
        activeWalletCount,
        openTicketCount,
        pendingTransactionsCount,
        weeklyGrowth,
        dailyTransactions,
        totalFeeRevenue,
        c2bFeeRevenue,
        b2cFeeRevenue,
        monthlyFeeRevenue,
        dailyFeeRevenue
      });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }

  // GET /api/admin/activity — histórico de atividade com filtros e paginação.
  // O operador só vê a atividade de clientes.
  async getActivity(req, res) {
    try {
      const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
      const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 25));
      const where = {};

      if (req.query.userId) where.userId = Number(req.query.userId);

      const categoryFilter = ACTIVITY_CATEGORIES[req.query.category];
      if (categoryFilter) Object.assign(where, categoryFilter);

      const createdAt = {};
      const from = parseDate(req.query.from);
      const to = parseDate(req.query.to, true);
      if (from) createdAt[Op.gte] = from;
      if (to) createdAt[Op.lte] = to;
      if (Object.getOwnPropertySymbols(createdAt).length) where.createdAt = createdAt;

      const search = String(req.query.search || '').trim();
      const userWhere = search
        ? { [Op.or]: [{ name: { [Op.like]: `%${search}%` } }, { email: { [Op.like]: `%${search}%` } }] }
        : undefined;

      const scope = isOperator(req.user) ? 'clients' : req.query.scope;
      const roleWhere = scope === 'clients'
        ? { name: 'user' }
        : scope === 'staff'
          ? { name: { [Op.in]: ['admin', 'operator'] } }
          : undefined;

      const { rows, count } = await AuditLog.findAndCountAll({
        where,
        order: [['createdAt', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true,
        include: [{
          model: User,
          attributes: ['id', 'name', 'email'],
          required: Boolean(userWhere || roleWhere),
          ...(userWhere ? { where: userWhere } : {}),
          include: [{
            model: Role,
            attributes: ['name'],
            required: Boolean(roleWhere),
            ...(roleWhere ? { where: roleWhere } : {})
          }]
        }]
      });

      return res.json({
        items: rows.map(serializeActivity),
        total: count,
        page,
        pages: Math.max(1, Math.ceil(count / limit)),
        limit
      });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }

  // GET /api/admin/users/:id/overview — ficha completa do cliente para o painel de detalhes.
  async getUserOverview(req, res) {
    try {
      const userId = Number(req.params.id);
      const user = await User.findByPk(userId, {
        attributes: [
          'id', 'name', 'email', 'profilePhotoUrl', 'isActive', 'createdAt', 'updatedAt',
          'approvalStatus', 'approvalReviewedAt', 'approvalReviewedBy', 'approvalNote',
          'lastLoginAt', 'lastLoginIp'
        ],
        include: [{ model: Role, attributes: ['id', 'name'] }]
      });
      if (!user) return res.status(404).json({ error: 'Utilizador não encontrado' });

      const wallets = await Wallet.findAll({ where: { userId }, attributes: ['walletCode', 'balance', 'status'] });
      const walletCodes = wallets.map((wallet) => wallet.walletCode);
      const txWhere = { walletCode: { [Op.in]: walletCodes.length ? walletCodes : ['__none__'] } };

      const [reviewer, kyc, transactionCount, successVolume, failedCount, ticketCount, activityCount, lastActivity, failedLogins30d, recentActivity] = await Promise.all([
        user.approvalReviewedBy ? User.findByPk(user.approvalReviewedBy, { attributes: ['id', 'name', 'email'] }) : null,
        Kyc.findOne({ where: { userId }, order: [['updatedAt', 'DESC']], attributes: ['id', 'type', 'status', 'submittedAt', 'approvedAt', 'rejectionReason'] }),
        Transaction.count({ where: txWhere }),
        Transaction.sum('amount', { where: { ...txWhere, status: 'success', type: { [Op.ne]: 'reversal' } } }),
        Transaction.count({ where: { ...txWhere, status: 'failed' } }),
        Ticket.count({ where: { userId } }),
        AuditLog.count({ where: { userId } }),
        AuditLog.findOne({ where: { userId }, order: [['createdAt', 'DESC']], attributes: ['createdAt'] }),
        AuditLog.count({ where: { userId, action: 'login_failed', createdAt: { [Op.gte]: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } } }),
        AuditLog.findAll({ where: { userId }, order: [['createdAt', 'DESC']], limit: 15 })
      ]);

      return res.json({
        user: { ...user.toJSON(), reviewer: reviewer ? reviewer.toJSON() : null },
        kyc,
        summary: {
          walletCount: wallets.length,
          activeWalletCount: wallets.filter((wallet) => wallet.status === 'ACTIVE').length,
          totalBalance: Number(wallets.reduce((sum, wallet) => sum + Number(wallet.balance || 0), 0).toFixed(2)),
          transactionCount,
          successVolume: Number(Number(successVolume || 0).toFixed(2)),
          failedTransactionCount: failedCount,
          ticketCount,
          activityCount,
          lastActivityAt: lastActivity?.createdAt || null,
          failedLogins30d
        },
        recentActivity: recentActivity.map(serializeActivity)
      });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }

  // POST /api/admin/users/:id/approve | /reject — decisão sobre o registo de um cliente.
  // GET /api/admin/pending-counts — contadores leves para os indicadores do menu lateral.
  async getPendingCounts(req, res) {
    try {
      const [pendingApprovalCount, pendingKycCount, openTicketCount, pendingWithdrawalCount] = await Promise.all([
        User.count({ where: { approvalStatus: 'pending' } }),
        Kyc.count({ where: { status: 'PENDING' } }),
        Ticket.count({ where: { status: { [Op.in]: ['open', 'pending'] } } }),
        WithdrawalRequest.count({ where: { status: 'pending' } })
      ]);
      return res.json({ pendingApprovalCount, pendingKycCount, openTicketCount, pendingWithdrawalCount });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }

  approveUser(req, res) {
    return reviewUser(req, res, true);
  }

  rejectUser(req, res) {
    return reviewUser(req, res, false);
  }

  async getAllWallets(req, res) {
    try {
      const wallets = await Wallet.findAll({
        order: [['createdAt', 'DESC']],
        include: [
          {
            model: WalletType,
            attributes: ['id', 'code', 'name', 'provider', 'imageUrl']
          },
          {
            model: User,
            attributes: ['id', 'name', 'email'],
            include: [{ model: Role, attributes: ['name'] }]
          }
        ]
      });

      return res.json(wallets);
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }

  async getWalletTransactions(req, res) {
    try {
      const wallet = await Wallet.findByPk(req.params.id, {
        include: [
          { model: WalletType, attributes: ['code', 'name', 'provider', 'imageUrl'] },
          { model: User, attributes: ['id', 'name', 'email'] }
        ]
      });
      if (!wallet) return res.status(404).json({ error: 'Carteira não encontrada' });

      const transactions = await Transaction.findAll({
        where: walletTransactionWhere(wallet),
        order: [['createdAt', 'DESC']]
      });
      return res.json(transactions.map((transaction) => ({
        ...transaction.toJSON(),
        walletInfo: {
          walletTypeCode: wallet.WalletType?.code,
          walletTypeName: wallet.WalletType?.name,
          walletTypeProvider: wallet.WalletType?.provider,
          walletTypeImageUrl: wallet.WalletType?.imageUrl,
          user: wallet.User ? { id: wallet.User.id, name: wallet.User.name, email: wallet.User.email } : null
        }
      })));
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }

  async getAllTransactions(req, res) {
    try {
      const transactions = await Transaction.findAll({
        order: [['createdAt', 'DESC']]
      });

      const walletCodes = [...new Set(transactions.map((tx) => tx.walletCode))];
      const detailedWallets = await Wallet.findAll({
        where: { walletCode: { [Op.in]: walletCodes } },
        include: [
          {
            model: WalletType,
            attributes: ['code', 'name', 'provider', 'imageUrl']
          },
          {
            model: User,
            attributes: ['id', 'name', 'email']
          }
        ]
      });

      const walletMap = detailedWallets.reduce((acc, wallet) => {
        acc[wallet.walletCode] = {
          walletTypeCode: wallet.WalletType?.code,
          walletTypeName: wallet.WalletType?.name,
          walletTypeProvider: wallet.WalletType?.provider,
          walletTypeImageUrl: wallet.WalletType?.imageUrl,
          user: wallet.User ? {
            id: wallet.User.id,
            name: wallet.User.name,
            email: wallet.User.email
          } : null
        };
        return acc;
      }, {});

      const enrichedTransactions = transactions.map((transaction) => ({
        ...transaction.toJSON(),
        walletInfo: walletMap[transaction.walletCode] || null
      }));

      return res.json(enrichedTransactions);
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }

  async getAllTickets(req, res) {
    try {
      const tickets = await Ticket.findAll({
        order: [['updatedAt', 'DESC']],
        include: [
          {
            model: User,
            attributes: ['id', 'name', 'email']
          }
        ]
      });

      return res.json(tickets);
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }

  async getTicketMessages(req, res) {
    try {
      const { id } = req.params;
      const ticket = await Ticket.findByPk(id, {
        include: [
          {
            model: User,
            attributes: ['id', 'name', 'email']
          }
        ]
      });

      if (!ticket) {
        return res.status(404).json({ error: 'Ticket not found' });
      }

      const messages = await TicketMessage.findAll({
        where: { ticketId: id },
        include: [
          {
            model: User,
            attributes: ['id', 'name', 'email']
          }
        ],
        order: [['createdAt', 'ASC']]
      });

      return res.json({ ticket, messages });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }

  async getUserWallets(req, res) {
    try {
      const userId = Number(req.params.id);

      const wallets = await Wallet.findAll({
        where: { userId },
        order: [['createdAt', 'DESC']],
        include: [
          {
            model: WalletType,
            attributes: ['id', 'code', 'name', 'provider', 'imageUrl']
          }
        ]
      });

      return res.json(wallets);
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }

  async getUserTransactions(req, res) {
    try {
      const userId = Number(req.params.id);
      const wallets = await Wallet.findAll({
        where: { userId },
        attributes: ['walletCode']
      });

      const walletCodes = wallets.map((wallet) => wallet.walletCode);

      if (walletCodes.length === 0) {
        return res.json([]);
      }

      const transactions = await Transaction.findAll({
        where: { walletCode: { [Op.in]: walletCodes } },
        order: [['createdAt', 'DESC']]
      });

      const detailedWallets = await Wallet.findAll({
        where: { walletCode: walletCodes },
        include: [
          {
            model: WalletType,
            attributes: ['code', 'name', 'provider', 'imageUrl']
          },
          {
            model: User,
            attributes: ['id', 'name', 'email']
          }
        ]
      });

      const walletMap = detailedWallets.reduce((acc, wallet) => {
        acc[wallet.walletCode] = {
          walletTypeCode: wallet.WalletType?.code,
          walletTypeName: wallet.WalletType?.name,
          walletTypeProvider: wallet.WalletType?.provider,
          walletTypeImageUrl: wallet.WalletType?.imageUrl,
          user: wallet.User ? {
            id: wallet.User.id,
            name: wallet.User.name,
            email: wallet.User.email
          } : null
        };
        return acc;
      }, {});

      const enrichedTransactions = transactions.map((transaction) => ({
        ...transaction.toJSON(),
        walletInfo: walletMap[transaction.walletCode] || null
      }));

      return res.json(enrichedTransactions);
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }

  async getSubscriptions(req, res) {
    try {
      const subscriptions = await Subscription.findAll({
        order: [['createdAt', 'DESC']],
        include: [
          {
            model: Package
          },
          {
            model: User,
            attributes: ['id', 'name', 'email']
          },
          {
            model: Transaction,
            as: 'PaymentTransaction'
          }
        ]
      });

      return res.json(subscriptions);
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }

  async getSubscriptionStats(req, res) {
    try {
      const now = new Date();

      const totalRevenue = await Subscription.sum('pricePaid');
      const activeSubscriptions = await Subscription.count({
        where: { status: 'active', expiresAt: { [Op.gt]: now } }
      });
      const expiredSubscriptions = await Subscription.count({
        where: {
          [Op.or]: [
            { status: 'expired' },
            { status: 'active', expiresAt: { [Op.lte]: now } }
          ]
        }
      });
      const cancelledSubscriptions = await Subscription.count({ where: { status: 'cancelled' } });
      const monthlyRevenue = await Subscription.sum('pricePaid', {
        where: {
          createdAt: {
            [Op.gte]: new Date(new Date().setDate(new Date().getDate() - 30))
          }
        }
      });

      const activeCustomers = await Subscription.count({
        where: { status: 'active', expiresAt: { [Op.gt]: now } },
        distinct: true,
        col: 'userId'
      });

      const packages = await Package.findAll({ attributes: ['id', 'name', 'code', 'isFree'] });
      const byPackage = await Promise.all(
        packages.map(async (pack) => {
          const [activeCount, revenue] = await Promise.all([
            Subscription.count({
              where: { packageId: pack.id, status: 'active', expiresAt: { [Op.gt]: now } }
            }),
            Subscription.sum('pricePaid', { where: { packageId: pack.id } })
          ]);

          return {
            packageId: pack.id,
            name: pack.name,
            code: pack.code,
            isFree: pack.isFree,
            activeCount,
            revenue: revenue || 0
          };
        })
      );

      return res.json({
        totalRevenue: totalRevenue || 0,
        activeSubscriptions,
        expiredSubscriptions,
        cancelledSubscriptions,
        monthlyRevenue: monthlyRevenue || 0,
        activeCustomers,
        byPackage
      });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }
}

module.exports = new AdminController();
