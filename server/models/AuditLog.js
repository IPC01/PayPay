const { DataTypes, Model } = require('sequelize');
const sequelize = require('../config/database');

class AuditLog extends Model {}

AuditLog.init(
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true
    },

    userId: {
      type: DataTypes.INTEGER,
      allowNull: false
    },

    action: {
      type: DataTypes.STRING,
      allowNull: false
    },

    entity: {
      type: DataTypes.STRING
    },

    entityId: {
      type: DataTypes.STRING
    },

    ip: {
      type: DataTypes.STRING
    },

    userAgent: {
      type: DataTypes.STRING
    },

    // Contexto adicional em JSON (método, rota, código de resposta, alvo de uma ação de gestão, ...)
    details: {
      type: DataTypes.TEXT,
      allowNull: true
    }
  },
  {
    sequelize,
    modelName: 'AuditLog',
    tableName: 'audit_logs'
  }
);

module.exports = AuditLog;