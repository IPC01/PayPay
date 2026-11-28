const crypto = require('crypto');

// As chaves de API são guardadas como hash (para autenticação) e também
// cifradas com AES-256-GCM, para que o dono as possa voltar a ver depois de
// confirmar a palavra-passe. A chave de cifra vem de API_KEY_ENCRYPTION_KEY;
// se não estiver definida, é derivada do JWT_SECRET.
const VERSION = 'v1';

function getEncryptionKey() {
  const secret = process.env.API_KEY_ENCRYPTION_KEY || process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('API_KEY_ENCRYPTION_KEY or JWT_SECRET must be configured');
  }
  return crypto.createHash('sha256').update(`paypay-api-key:${secret}`).digest();
}

function encryptApiKey(rawKey) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(String(rawKey), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString('base64'), tag.toString('base64'), encrypted.toString('base64')].join(':');
}

function decryptApiKey(payload) {
  const [version, iv, tag, encrypted] = String(payload || '').split(':');
  if (version !== VERSION || !iv || !tag || !encrypted) {
    throw new Error('Invalid encrypted API key payload');
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', getEncryptionKey(), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(encrypted, 'base64')),
    decipher.final()
  ]).toString('utf8');
}

module.exports = { encryptApiKey, decryptApiKey };
