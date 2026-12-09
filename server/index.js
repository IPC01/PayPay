const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const express = require('express');
const cors = require('cors');
const swaggerUi = require('swagger-ui-express');
const { DataTypes } = require('sequelize');

const sequelize = require('./config/database');
const { getUploadsDir } = require('./config/uploadStorage');
require('./models');
const swaggerSpec = require('./docs/swagger');

const authRoutes = require('./routes/authRoutes');
const userRoutes = require('./routes/userRoutes');
const walletRoutes = require('./routes/walletRoutes');
const walletTypeRoutes = require('./routes/walletTypeRoutes');
const transactionRoutes = require('./routes/transactionRoutes');
const PaymentRoutes = require('./routes/paymentRoutes');
const paymentsRoutes = require('./routes/paymentsRoutes');
const withdrawRoutes = require('./routes/withdrawRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const apiKeyRoutes = require('./routes/apiKeyRoutes');
const kycRoutes = require('./routes/kycRoutes');
const permissionRoutes = require('./routes/permissionRoutes');
const auditRoutes = require('./routes/auditRoutes');
const adminRoutes = require('./routes/adminRoutes');
const ticketRoutes = require('./routes/ticketRoutes');
const settingsRoutes = require('./routes/settingsRoutes');
const legalPageRoutes = require('./routes/legalPageRoutes');
const packageRoutes = require('./routes/packageRoutes');
const subscriptionRoutes = require('./routes/subscriptionRoutes');
const mpesaServiceTestRoutes = require('./routes/mpesaServiceTestRoutes');

const app = express();

const corsOptions = {
  origin: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'x-api-key'],
  credentials: true
};

app.use(cors(corsOptions));
app.options(/.*/, cors(corsOptions));

// 15 MB: um ficheiro KYC de 10 MB ocupa ~13,4 MB em base64
app.use(express.json({ limit: '15mb' }));
app.use((err, _req, res, next) => {
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'O pedido excede o tamanho máximo permitido (ficheiros até 10 MB).' });
  }
  return next(err);
});
app.use('/api/uploads/kyc', (_req, res) => res.status(404).json({ error: 'Not found' }));
for (const publicUploadFolder of ['settings', 'tickets', 'users', 'wallet-types']) {
  app.use(
    `/api/uploads/${publicUploadFolder}`,
    express.static(path.join(getUploadsDir(), publicUploadFolder))
  );
}

app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/wallets', walletRoutes);
app.use('/api/wallet-types', walletTypeRoutes);
app.use('/api/transactions', transactionRoutes);
app.use('/api/withdrawals', withdrawRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/keys', apiKeyRoutes);
app.use('/api/packages', packageRoutes);
app.use('/api/subscriptions', subscriptionRoutes);
app.use('/api/kyc', kycRoutes);
app.use('/api/permissions', permissionRoutes);
app.use('/api/audit', auditRoutes);
app.use('/api/tickets', ticketRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/legal-pages', legalPageRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/mpesa-service-test', mpesaServiceTestRoutes);

app.use('/api/v1/mpesa/', PaymentRoutes);
app.use('/api/payments', paymentsRoutes);

app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

app.get('/api', (req, res) => {
  res.json({ message: 'Welcome to the Mobile Money API' });
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'OK' });
});

async function ensureSettingsColumns() {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const table = await queryInterface.describeTable('settings').catch(() => null);
    if (!table) {
      return;
    }

    const columns = [
      {
        name: 'c2bFeePercent',
        attributes: {
          type: DataTypes.DECIMAL(5, 2),
          allowNull: false,
          defaultValue: 0.0
        }
      },
      {
        name: 'withdrawalFeePercent',
        attributes: {
          type: DataTypes.DECIMAL(5, 2),
          allowNull: false,
          defaultValue: 0.0
        }
      },
      {
        name: 'withdrawalFeeAmount',
        attributes: {
          type: DataTypes.DECIMAL(12, 2),
          allowNull: false,
          defaultValue: 0.0
        }
      },
      {
        name: 'withdrawalMinValue',
        attributes: {
          type: DataTypes.DECIMAL(12, 2),
          allowNull: false,
          defaultValue: 0.0
        }
      },
      {
        name: 'withdrawalMaxValue',
        attributes: {
          type: DataTypes.DECIMAL(12, 2),
          allowNull: false,
          defaultValue: 0.0
        }
      }
    ];

    for (const column of columns) {
      if (!table[column.name]) {
        console.log(`🔧 Adding missing settings column: ${column.name}`);
        await queryInterface.addColumn('settings', column.name, column.attributes);
      }
    }
  } catch (error) {
    console.warn('⚠️ Could not verify settings columns:', error.message);
  }
}

async function ensureWithdrawalReferenceColumns() {
  const queryInterface = sequelize.getQueryInterface();

  for (const [tableName, columnName, attributes] of [
    ['wallet_types', 'currency', { type: DataTypes.STRING(3), allowNull: false, defaultValue: 'MZN' }],
    ['wallets', 'reference', { type: DataTypes.STRING(8), allowNull: true }],
    ['withdrawal_requests', 'reference', { type: DataTypes.STRING, allowNull: true }],
    ['transactions', 'originalTransactionId', { type: DataTypes.UUID, allowNull: true }],
    ['api_keys', 'keyEncrypted', { type: DataTypes.TEXT, allowNull: true }]
  ]) {
    const table = await queryInterface.describeTable(tableName);
    if (!table[columnName]) {
      console.log(`🔧 Adding missing ${tableName} column: ${columnName}`);
      await queryInterface.addColumn(tableName, columnName, attributes);
    }
  }

  const indexes = await queryInterface.showIndex('transactions');
  const hasUniqueReferenceIndex = indexes.some((index) =>
    index.unique &&
    index.fields.length === 1 &&
    (index.fields[0].attribute || index.fields[0].name) === 'reference'
  );
  if (!hasUniqueReferenceIndex) {
    await queryInterface.addIndex('transactions', ['reference'], {
      unique: true,
      name: 'transactions_reference_unique'
    });
  }
}

// Colunas da aprovação de contas e do registo de atividade (o sync sem alter não altera tabelas existentes).
// As contas existentes ficam 'approved' pelo valor por omissão; só os novos registos entram como 'pending'.
async function ensureApprovalAndActivityColumns() {
  const queryInterface = sequelize.getQueryInterface();
  for (const [tableName, columnName, attributes] of [
    ['users', 'approvalStatus', { type: DataTypes.ENUM('pending', 'approved', 'rejected'), allowNull: false, defaultValue: 'approved' }],
    ['users', 'approvalReviewedBy', { type: DataTypes.INTEGER, allowNull: true }],
    ['users', 'approvalReviewedAt', { type: DataTypes.DATE, allowNull: true }],
    ['users', 'approvalNote', { type: DataTypes.TEXT, allowNull: true }],
    ['users', 'lastLoginAt', { type: DataTypes.DATE, allowNull: true }],
    ['users', 'lastLoginIp', { type: DataTypes.STRING(64), allowNull: true }],
    ['audit_logs', 'details', { type: DataTypes.TEXT, allowNull: true }]
  ]) {
    const table = await queryInterface.describeTable(tableName);
    if (!table[columnName]) {
      console.log(`🔧 Adding missing ${tableName} column: ${columnName}`);
      await queryInterface.addColumn(tableName, columnName, attributes);
    }
  }

  const indexes = await queryInterface.showIndex('audit_logs');
  const hasIndex = (name) => indexes.some((index) => index.name === name);
  if (!hasIndex('audit_logs_user_created')) {
    await queryInterface.addIndex('audit_logs', ['userId', 'createdAt'], { name: 'audit_logs_user_created' });
  }
  if (!hasIndex('audit_logs_created')) {
    await queryInterface.addIndex('audit_logs', ['createdAt'], { name: 'audit_logs_created' });
  }
}

// Colunas e índices que o sync sem alter não cria em tabelas já existentes
async function ensureSchema() {
  await ensureSettingsColumns();
  await ensureWithdrawalReferenceColumns();
  await ensureApprovalAndActivityColumns();
}

async function startServer() {
  const port = process.env.PORT || 3005;

  try {
    console.log('🔌 Connecting to database...');

    await sequelize.authenticate();
    console.log('✅ Database connected');

    const syncOptions = {};
    const enableAlter = String(process.env.DB_SYNC_ALTER).toLowerCase() === 'true';
    if (enableAlter) {
      syncOptions.alter = true;
      console.log('🔧 Sequelize sync alter enabled');
    } else {
      console.log('🔧 Sequelize sync alter disabled');
    }

    await sequelize.sync(syncOptions);
    await require('./Seeders/rolesSeeder')();
    await ensureSchema();

    console.log('📦 Models synced');

    app.listen(port, () => {
      console.log(`🚀 Server running on http://localhost:${port}`);
    });
  } catch (error) {
    console.error('❌ Server error:', error);
  }
}

if (require.main === module) {
  startServer();
}

module.exports = app;
module.exports.startServer = startServer;
module.exports.ensureSchema = ensureSchema;