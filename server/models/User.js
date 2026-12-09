const { DataTypes, Model } = require('sequelize');
const sequelize = require('../config/database');

class User extends Model {}

User.init(
  {
   id: {
  type: DataTypes.INTEGER,
  autoIncrement: true,
  primaryKey: true
},
    name: {
      type: DataTypes.STRING,
      allowNull: false
    },

    email: {
      type: DataTypes.STRING,
      unique: true,
      allowNull: false
    },

    passwordHash: {
      type: DataTypes.STRING,
      allowNull: false
    },

    profilePhotoUrl: {
      type: DataTypes.STRING,
      allowNull: true
    },

    roleId: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    isActive: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true
    },
    // Novas contas de clientes ficam 'pending' até o administrador/operador aprovar.
    // O valor por omissão é 'approved' para que as contas já existentes não fiquem bloqueadas.
    approvalStatus: {
      type: DataTypes.ENUM('pending', 'approved', 'rejected'),
      allowNull: false,
      defaultValue: 'approved'
    },
    approvalReviewedBy: {
      type: DataTypes.INTEGER,
      allowNull: true
    },
    approvalReviewedAt: {
      type: DataTypes.DATE,
      allowNull: true
    },
    approvalNote: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    lastLoginAt: {
      type: DataTypes.DATE,
      allowNull: true
    },
    lastLoginIp: {
      type: DataTypes.STRING(64),
      allowNull: true
    }
  },
  {
    sequelize,
    modelName: 'User',
    tableName: 'users'
  }
);

module.exports = User;