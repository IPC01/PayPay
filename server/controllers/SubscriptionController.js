const { Op } = require('sequelize');
const { Subscription, Package, Transaction, User } = require('../models');
const PaymentController = require('./PaymentController');
const { generateReference } = require('../helpers/mpesaPayment');

const DAYS_PER_MONTH = 30;
const MAX_MONTHS = 12;

// Número de meses a pagar (1..12). Valores inválidos são rejeitados.
function parseMonths(value) {
  if (value === undefined || value === null || value === '') return 1;
  const months = Number(value);
  if (!Number.isInteger(months) || months < 1 || months > MAX_MONTHS) {
    const error = new Error(`O número de meses deve ser um inteiro entre 1 e ${MAX_MONTHS}.`);
    error.statusCode = 400;
    throw error;
  }
  return months;
}

function monthlyPrice(pack, now) {
  if (pack.isFree) return 0;
  const promoActive = pack.promoPrice && pack.promoStartDate && pack.promoEndDate
    && now >= pack.promoStartDate && now <= pack.promoEndDate;
  return parseFloat(promoActive ? pack.promoPrice : pack.price);
}

class SubscriptionController {
  constructor() {
    this.expireOldSubscriptions = this.expireOldSubscriptions.bind(this);
    this.getUserSubscriptions = this.getUserSubscriptions.bind(this);
    this.getAllSubscriptions = this.getAllSubscriptions.bind(this);
    this.subscribe = this.subscribe.bind(this);
    this.renew = this.renew.bind(this);
  }

  async expireOldSubscriptions(filter = {}) {
    const now = new Date();
    const where = {
      ...filter,
      expiresAt: { [Op.lt]: now },
      status: 'active'
    };
    await Subscription.update({ status: 'expired' }, { where });
  }

  async getUserSubscriptions(req, res) {
    try {
      const userId = req.user.userId;
      await this.expireOldSubscriptions({ userId });
      const subscriptions = await Subscription.findAll({
        where: { userId },
        include: [{ model: Package }, { model: Transaction, as: 'PaymentTransaction' }],
        order: [['createdAt', 'DESC']]
      });
      return res.json(subscriptions);
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }

  async getAllSubscriptions(req, res) {
    try {
      await this.expireOldSubscriptions();
      const subscriptions = await Subscription.findAll({
        include: [{ model: Package }, { model: User }, { model: Transaction, as: 'PaymentTransaction' }],
        order: [['createdAt', 'DESC']]
      });
      return res.json(subscriptions);
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }

  // Encaminha o pagamento da subscri\u00e7\u00e3o para a rota de pagamento direto na API
  // principal (POST /api/payments/direct), sem apontar para nenhuma carteira
  async _processSubscriptionPayment({ price, paymentMethod, paymentNumber, reference, userId }) {
    const { transaction } = await PaymentController.processDirectPayment({
      amount: price,
      phone: paymentNumber,
      reference,
      provider: paymentMethod,
      type: 'subscription',
      userId
    });
    return transaction;
  }

  // Subscrições ativas (válidas) do utilizador. Por regra só deve existir uma.
  async _findActiveSubscriptions(userId, now) {
    return Subscription.findAll({
      where: { userId, status: 'active', expiresAt: { [Op.gt]: now } },
      order: [['expiresAt', 'DESC']]
    });
  }

  // Garante uma única subscrição ativa: cancela todas as outras do utilizador.
  async _cancelOtherActive(userId, keepId, now) {
    await Subscription.update(
      { status: 'cancelled', expiresAt: now },
      {
        where: {
          userId,
          status: 'active',
          expiresAt: { [Op.gt]: now },
          id: { [Op.ne]: keepId }
        }
      }
    );
  }

  // Cobra e prolonga uma subscrição existente. Se ainda estiver válida, os meses
  // somam-se à data de expiração atual; caso contrário começa um novo período agora.
  async _extendSubscription({ subscription, pack, months, paymentMethod, paymentNumber, userId }) {
    const now = new Date();
    const price = Math.round(monthlyPrice(pack, now) * months * 100) / 100;

    const stillValid = subscription.status === 'active'
      && subscription.expiresAt
      && new Date(subscription.expiresAt) > now;
    const expiresAt = stillValid ? new Date(subscription.expiresAt) : new Date(now);
    expiresAt.setDate(expiresAt.getDate() + DAYS_PER_MONTH * months);

    const reference = generateReference('SUBRENEW');
    const transaction = pack.isFree
      ? null
      : await this._processSubscriptionPayment({
        price,
        paymentMethod,
        paymentNumber,
        reference,
        userId
      });

    const updates = {
      status: 'active',
      pricePaid: parseFloat(subscription.pricePaid || 0) + price,
      expiresAt,
      paymentReference: transaction?.id || subscription.paymentReference
    };
    if (!stillValid) updates.startedAt = now;

    await subscription.update(updates);
    await this._cancelOtherActive(userId, subscription.id, now);
    return subscription;
  }

  async subscribe(req, res) {
    try {
      const userId = req.user.userId;
      const { packageId, paymentMethod, paymentNumber } = req.body;
      const months = parseMonths(req.body.months);
      const pack = await Package.findByPk(packageId);
      if (!pack || !pack.active) {
        return res.status(404).json({ error: 'Package not found or inactive' });
      }

      const now = new Date();

      // Já tem este pacote ativo: em vez de criar outra subscrição, estende a atual.
      const active = await this._findActiveSubscriptions(userId, now);
      const samePackage = active.find((sub) => Number(sub.packageId) === Number(pack.id));
      if (samePackage) {
        const extended = await this._extendSubscription({
          subscription: samePackage, pack, months, paymentMethod, paymentNumber, userId
        });
        return res.json(extended);
      }

      const price = Math.round(monthlyPrice(pack, now) * months * 100) / 100;

      const expiresAt = new Date(now);
      expiresAt.setDate(expiresAt.getDate() + DAYS_PER_MONTH * months);

      const reference = generateReference('SUB');
      const transaction = pack.isFree
        ? null
        : await this._processSubscriptionPayment({
          price,
          paymentMethod,
          paymentNumber,
          reference,
          userId
        });

      const subscription = await Subscription.create({
        userId,
        packageId,
        status: 'active',
        pricePaid: price,
        startedAt: now,
        expiresAt,
        paymentReference: transaction?.id || null
      });

      // Mudança de pacote: a subscrição anterior deixa de estar ativa.
      await this._cancelOtherActive(userId, subscription.id, now);

      return res.json(subscription);
    } catch (error) {
      return res.status(error.statusCode || 500).json({ error: error.message });
    }
  }

  async renew(req, res) {
    try {
      const userId = req.user.userId;
      const { id, paymentMethod, paymentNumber } = req.body;
      const months = parseMonths(req.body.months);
      const subscription = await Subscription.findOne({ where: { id, userId } });
      if (!subscription) {
        return res.status(404).json({ error: 'Subscription not found' });
      }
      const pack = await Package.findByPk(subscription.packageId);
      if (!pack || !pack.active) {
        return res.status(404).json({ error: 'Package not found or inactive' });
      }

      const extended = await this._extendSubscription({
        subscription, pack, months, paymentMethod, paymentNumber, userId
      });
      return res.json(extended);
    } catch (error) {
      return res.status(error.statusCode || 500).json({ error: error.message });
    }
  }
}

module.exports = new SubscriptionController();
