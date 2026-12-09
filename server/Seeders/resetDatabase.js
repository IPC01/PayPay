// Apaga TODAS as tabelas da base de dados configurada no .env, recria a estrutura
// a partir dos modelos e volta a correr os seeders.
//
//   npm run db:reset          → pede confirmação (escrever o nome da base de dados)
//   npm run db:reset -- --yes → sem confirmação (útil em scripts)
//
// Recusa-se a correr com NODE_ENV=production.
const path = require('path');
const readline = require('readline');

require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const sequelize = require('../config/database');
require('../models');
const { ensureSchema } = require('../index');
const runAllSeeds = require('./runSeeds');
const { USERS } = require('./usersSeeder');

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => rl.question(question, (answer) => {
    rl.close();
    resolve(answer.trim());
  }));
}

async function confirmReset(dbName) {
  if (process.argv.includes('--yes') || process.argv.includes('-y')) return true;
  if (!process.stdin.isTTY) {
    console.error('Sem terminal interativo: use "npm run db:reset -- --yes" para confirmar.');
    return false;
  }
  const answer = await ask(`Escreva o nome da base de dados ("${dbName}") para confirmar: `);
  return answer === dbName;
}

async function dropAllTables() {
  const tables = await sequelize.getQueryInterface().showAllTables();
  // Uma única ligação (transação) para que FOREIGN_KEY_CHECKS=0 valha para todos os DROP
  await sequelize.transaction(async (transaction) => {
    await sequelize.query('SET FOREIGN_KEY_CHECKS = 0', { transaction });
    for (const table of tables) {
      const name = typeof table === 'string' ? table : table.tableName;
      await sequelize.query(`DROP TABLE IF EXISTS \`${name.replace(/`/g, '``')}\``, { transaction });
    }
    await sequelize.query('SET FOREIGN_KEY_CHECKS = 1', { transaction });
  });
  return tables.length;
}

async function resetDatabase() {
  const dbName = process.env.DB_NAME;
  const dbHost = process.env.DB_HOST;

  if (String(process.env.NODE_ENV).toLowerCase() === 'production') {
    throw new Error('NODE_ENV=production: o reset da base de dados está bloqueado neste ambiente.');
  }
  if (!dbName) throw new Error('DB_NAME não está definido no .env.');

  console.log('⚠️  RESET DA BASE DE DADOS');
  console.log(`   Base de dados: ${dbName} @ ${dbHost}`);
  console.log('   Todas as tabelas e dados vão ser apagados (utilizadores, carteiras, transações, ...).');

  if (!(await confirmReset(dbName))) {
    console.log('Cancelado. Nada foi alterado.');
    return false;
  }

  await sequelize.authenticate();
  const dropped = await dropAllTables();
  console.log(`🗑️  ${dropped} tabelas apagadas`);

  await sequelize.sync();
  await ensureSchema();
  console.log('📦 Estrutura recriada');

  await runAllSeeds();

  console.log('\nContas disponíveis:');
  for (const user of USERS) {
    console.log(`   ${user.role === 'admin' ? 'Admin  ' : 'Cliente'}  ${user.email}  /  ${user.password}${user.kyc ? '  (KYC aprovado)' : ''}`);
  }
  console.log('\nTermine a sessão no browser e entre de novo: as sessões antigas apontam para contas que já não existem.');
  return true;
}

resetDatabase()
  .then(async () => {
    await sequelize.close();
    process.exit(0);
  })
  .catch(async (error) => {
    console.error('❌ Reset falhou:', error.message);
    await sequelize.close().catch(() => {});
    process.exit(1);
  });
