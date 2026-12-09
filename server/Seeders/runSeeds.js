const seedRoles = require('./rolesSeeder');
const seedPermissions = require('./permissionsSeeder');
const seedRolePermissions = require('./rolePermissionsSeeder');
const seedUsers = require('./usersSeeder');
const seedWalletTypes = require('./walletTypesSeeder');
const seedPackages = require('./packagesSeeder');

// Todos os seeders, pela ordem em que dependem uns dos outros.
// São idempotentes: correr de novo não duplica dados.
async function runAllSeeds() {
  console.log('🌱 Running seeds...');
  await seedRoles();
  await seedPermissions();
  await seedRolePermissions();
  await seedUsers();
  await seedWalletTypes();
  await seedPackages();
  console.log('✅ Seeds completed');
}

module.exports = runAllSeeds;

if (require.main === module) {
  runAllSeeds()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error('❌ Seed error:', error);
      process.exit(1);
    });
}
