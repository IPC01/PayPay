const bcrypt = require('bcryptjs');
const { User, Role, Kyc } = require('../models');

// Dados de desenvolvimento: as contas entram já aprovadas e o cliente com KYC aprovado,
// para poder usar carteiras, recebimentos e levantamentos sem passar pela revisão.
const USERS = [
  {
    name: 'Stelio Mondlane',
    email: 'stelioacaciomondlane@gmail.com',
    password: '123456',
    role: 'admin'
  },
  {
    name: 'Stelio Involution',
    email: 'stelioinvolution@gmail.com',
    password: '123456',
    role: 'user',
    kyc: {
      type: 'INDIVIDUAL',
      firstName: 'Stelio',
      lastName: 'Involution',
      gender: 'M',
      dateOfBirth: '1995-01-01',
      nationality: 'Moçambicana',
      documentType: 'BI',
      documentNumber: '110100000000A',
      documentIssuedAt: '2020-01-01',
      documentExpiresAt: '2030-01-01',
      documentIssuer: 'Arquivo de Identificação Civil de Maputo',
      nuit: '400000000',
      occupation: 'Empresário',
      phonePrimary: '841234567',
      contactEmail: 'stelioinvolution@gmail.com',
      country: 'Moçambique',
      province: 'Maputo Cidade',
      district: 'KaMpfumo',
      city: 'Maputo',
      neighborhood: 'Polana Cimento',
      street: 'Av. Julius Nyerere',
      houseNumber: '100',
      address: 'Av. Julius Nyerere, 100, Maputo',
      sourceOfFunds: 'Atividade comercial',
      accountPurpose: 'Receber pagamentos de clientes',
      termsAccepted: true,
      selfieValidated: true,
      documentValidated: true,
      addressValidated: true
    }
  }
];

async function seedUsers() {
  const roles = await Role.findAll();
  const roleId = (name) => {
    const role = roles.find((item) => item.name === name);
    if (!role) throw new Error(`Perfil "${name}" não existe. Corra primeiro o seeder de perfis.`);
    return role.id;
  };

  for (const data of USERS) {
    let user = await User.findOne({ where: { email: data.email } });

    if (!user) {
      user = await User.create({
        name: data.name,
        email: data.email,
        passwordHash: await bcrypt.hash(data.password, 10),
        roleId: roleId(data.role),
        isActive: true,
        approvalStatus: 'approved',
        approvalReviewedAt: new Date(),
        approvalNote: 'Conta criada pelo seeder'
      });
      console.log(`User created: ${data.email} (${data.role})`);
    } else {
      console.log(`User already exists: ${data.email}`);
    }

    if (data.kyc) {
      const existing = await Kyc.findOne({ where: { userId: user.id } });
      const now = new Date();
      const values = {
        ...data.kyc,
        userId: user.id,
        status: 'APPROVED',
        submittedAt: existing?.submittedAt || now,
        approvedAt: existing?.approvedAt || now,
        reviewer: 'seeder',
        rejectionReason: null
      };
      if (existing) {
        await existing.update(values);
        console.log(`KYC approved for: ${data.email}`);
      } else {
        await Kyc.create(values);
        console.log(`KYC created (APPROVED) for: ${data.email}`);
      }
    }
  }
}

module.exports = seedUsers;
module.exports.USERS = USERS;
