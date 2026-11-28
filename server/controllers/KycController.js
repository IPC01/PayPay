const fs = require('fs');
const path = require('path');
const { Kyc, KycDocument, User, Notification } = require('../models');
const { Op } = require('sequelize');
const { Role } = require('../models');
const { getUploadsDir } = require('../config/uploadStorage');
const {
  KYC_MAX_FILE_BYTES,
  KYC_MIME_EXTENSIONS,
  shortenKycFileName,
  createKycInternalName
} = require('../helpers/kycFiles');

class KycFileError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

async function saveKycFile(base64, filename) {
  const matches = typeof base64 === 'string'
    ? base64.match(/^data:([a-zA-Z0-9/+.-]+);base64,(.+)$/)
    : null;
  if (!matches) throw new KycFileError('Arquivo inválido');

  const mimeType = matches[1].toLowerCase();
  const extension = KYC_MIME_EXTENSIONS[mimeType];
  if (!extension) throw new KycFileError('Formato de arquivo não suportado.');

  // Rejeita antes de descodificar (base64 ocupa ~4/3 do tamanho real)
  if (Math.floor(matches[2].length * 3 / 4) > KYC_MAX_FILE_BYTES + 2) {
    throw new KycFileError('O arquivo excede o limite de 10 MB.', 413);
  }
  const buffer = Buffer.from(matches[2], 'base64');
  if (buffer.length === 0) throw new KycFileError('Arquivo vazio.');
  if (buffer.length > KYC_MAX_FILE_BYTES) {
    throw new KycFileError('O arquivo excede o limite de 10 MB.', 413);
  }

  const uploadsDir = path.join(getUploadsDir(), 'kyc');
  await fs.promises.mkdir(uploadsDir, { recursive: true });

  const internalName = createKycInternalName(extension);
  await fs.promises.writeFile(path.join(uploadsDir, internalName), buffer);
  return {
    url: `/api/uploads/kyc/${internalName}`,
    internalName,
    originalName: shortenKycFileName(filename, extension),
    extension,
    mimeType,
    size: buffer.length
  };
}

const KYC_TYPES = ['INDIVIDUAL', 'BUSINESS'];

const KYC_FIELDS_BY_TYPE = {
  INDIVIDUAL: ['firstName', 'lastName', 'otherNames', 'phonePrimary', 'phoneSecondary'],
  BUSINESS: ['tradeName', 'website', 'economicSector']
};

const KYC_REQUIRED_BY_TYPE = {
  INDIVIDUAL: { firstName: 'Nome próprio', lastName: 'Apelido', phonePrimary: 'Telefone principal' },
  BUSINESS: { tradeName: 'Nome comercial', website: 'Website', economicSector: 'Setor económico' }
};

function missingKycFields(kyc) {
  const required = KYC_REQUIRED_BY_TYPE[kyc.type] || KYC_REQUIRED_BY_TYPE.INDIVIDUAL;
  return Object.entries(required)
    .filter(([field]) => !kyc[field] || !String(kyc[field]).trim())
    .map(([, label]) => label);
}

class KycController {
  async streamDocument(req, res, isAdmin) {
    try {
      const document = await KycDocument.findByPk(req.params.id);
      if (!document) return res.status(404).json({ error: 'Documento não encontrado' });

      const kyc = await Kyc.findByPk(document.kycId);
      if (!kyc) return res.status(404).json({ error: 'KYC não encontrado' });
      if (!isAdmin && kyc.userId !== req.user.userId) {
        return res.status(403).json({ error: 'Não autorizado' });
      }

      const internalName = document.internalName;
      if (
        !internalName ||
        !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(internalName) ||
        path.basename(internalName) !== internalName
      ) {
        return res.status(404).json({ error: 'Arquivo não encontrado' });
      }

      const filepath = path.join(getUploadsDir(), 'kyc', internalName);
      let stat;
      try {
        stat = await fs.promises.stat(filepath);
      } catch (error) {
        if (error.code === 'ENOENT') return res.status(404).json({ error: 'Arquivo não encontrado' });
        throw error;
      }
      if (!stat.isFile()) return res.status(404).json({ error: 'Arquivo não encontrado' });

      const allowedMimeTypes = new Set([
        'application/pdf',
        'image/avif',
        'image/jpeg',
        'image/png',
        'image/webp'
      ]);
      const mimeType = allowedMimeTypes.has(document.mimeType) ? document.mimeType : 'application/octet-stream';

      res.set({
        'Cache-Control': 'private, no-store',
        'Content-Disposition': 'inline; filename="kyc-document"',
        'Content-Length': stat.size,
        'Content-Type': mimeType,
        'X-Content-Type-Options': 'nosniff'
      });

      const stream = fs.createReadStream(filepath);
      stream.on('error', (error) => {
        console.error('KYC document read failed:', error.message);
        if (!res.headersSent) res.status(500).json({ error: 'Não foi possível abrir o documento.' });
        else res.destroy(error);
      });
      return stream.pipe(res);
    } catch (error) {
      console.error('KYC document access failed:', error.message);
      return res.status(500).json({ error: 'Não foi possível abrir o documento.' });
    }
  }

  async getMyDocument(req, res) {
    return this.streamDocument(req, res, false);
  }

  async getAdminDocument(req, res) {
    return this.streamDocument(req, res, true);
  }

  async getMyKyc(req, res) {
    try {
      const userId = req.user.userId;
      const kyc = await Kyc.findOne({
        where: { userId },
        include: [{ model: KycDocument }]
      });
      return res.json({ kyc });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }

  async upsertKyc(req, res) {
    try {
      const userId = req.user.userId;
      const payload = req.body;
      const type = KYC_TYPES.includes(payload.type) ? payload.type : 'INDIVIDUAL';
      // KYC reduzido: só se recolhem os dados básicos; o resto (sexo, data de
      // nascimento, nacionalidade, endereço, dados da empresa...) é confirmado
      // pelo administrador a partir dos documentos PDF.
      const safeFields = { type, termsAccepted: Boolean(payload.termsAccepted) };
      for (const field of KYC_FIELDS_BY_TYPE[type]) {
        const value = payload[field];
        safeFields[field] = value === undefined || value === null ? null : String(value).trim() || null;
      }
      let kyc = await Kyc.findOne({ where: { userId } });

      if (kyc) {
        await kyc.update(safeFields);
      } else {
        kyc = await Kyc.create({
          userId,
          ...safeFields
        });
      }

      return res.json({ message: 'KYC updated', kyc });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }

  async submitKyc(req, res) {
    try {
      const userId = req.user.userId;
      const kyc = await Kyc.findOne({ where: { userId } });

      if (!kyc) {
        return res.status(404).json({ error: 'KYC não encontrado' });
      }

      if (!kyc.termsAccepted) {
        return res.status(400).json({ error: 'É necessário aceitar os termos KYC para submeter.' });
      }

      const missing = missingKycFields(kyc);
      if (missing.length) {
        return res.status(400).json({ error: `Preencha os campos obrigatórios: ${missing.join(', ')}.` });
      }

      const documentCount = await KycDocument.count({ where: { kycId: kyc.id } });
      if (!documentCount) {
        return res.status(400).json({ error: 'Envie pelo menos um documento em PDF antes de submeter.' });
      }

      await kyc.update({
        status: 'PENDING',
        submittedAt: new Date(),
        rejectionReason: null
      });

      const admins = await User.findAll({ include: [{ model: Role, where: { name: { [Op.in]: ['admin', 'operator', 'support'] } } }] });
      await Promise.all(admins.map((admin) =>
        Notification.create({
          userId: admin.id,
          title: 'Novo pedido KYC',
          message: `O utilizador ${req.user.email || 'sem email'} submeteu um pedido KYC para revisão.`,
          type: 'info'
        })
      ));

      return res.json({ message: 'KYC submetido para aprovação', kyc });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }

  async uploadDocument(req, res) {
    try {
      const userId = req.user.userId;
      const { kycId, type, file, fileName } = req.body;
      if (!type || !file || !fileName) {
        return res.status(400).json({ error: 'type, file and fileName are required' });
      }

      const kyc = await Kyc.findOne({ where: { userId, id: kycId } });
      if (!kyc) {
        return res.status(404).json({ error: 'KYC não encontrado' });
      }

      const fileData = await saveKycFile(file, fileName);

      const document = await KycDocument.create({
        kycId,
        type,
        originalName: fileData.originalName,
        internalName: fileData.internalName,
        url: fileData.url,
        extension: fileData.extension,
        mimeType: fileData.mimeType,
        size: fileData.size,
        status: 'pending'
      });

      return res.status(201).json({ document });
    } catch (error) {
      return res.status(error instanceof KycFileError ? error.status : 500).json({ error: error.message });
    }
  }

  async listDocuments(req, res) {
    try {
      const userId = req.user.userId;
      const kyc = await Kyc.findOne({ where: { userId } });
      if (!kyc) return res.json({ documents: [] });

      const documents = await KycDocument.findAll({ where: { kycId: kyc.id } });
      return res.json({ documents });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }

  async deleteDocument(req, res) {
    try {
      const userId = req.user.userId;
      const { id } = req.params;
      const document = await KycDocument.findByPk(id);
      if (!document) return res.status(404).json({ error: 'Documento não encontrado' });

      const kyc = await Kyc.findByPk(document.kycId);
      if (!kyc || kyc.userId !== userId) {
        return res.status(403).json({ error: 'Não autorizado' });
      }

      await document.destroy();
      return res.json({ success: true });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }

  async getAdminKycs(req, res) {
    try {
      const kycs = await Kyc.findAll({
        order: [['updatedAt', 'DESC']],
        include: [{ model: User, attributes: ['id', 'name', 'email'] }, { model: KycDocument }]
      });
      return res.json({ kycs });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }

  async getAdminKycById(req, res) {
    try {
      const { id } = req.params;
      const kyc = await Kyc.findByPk(id, {
        include: [{ model: User, attributes: ['id', 'name', 'email'] }, { model: KycDocument }]
      });
      if (!kyc) return res.status(404).json({ error: 'KYC não encontrado' });
      return res.json({ kyc });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }

  async reviewKyc(req, res) {
    try {
      const { id } = req.params;
      const { status, rejectionReason } = req.body;
      const kyc = await Kyc.findByPk(id);
      if (!kyc) return res.status(404).json({ error: 'KYC não encontrado' });

      if (!['APPROVED', 'REJECTED', 'PENDING'].includes(status)) {
        return res.status(400).json({ error: 'Status inválido' });
      }

      await kyc.update({
        status,
        approvedAt: status === 'APPROVED' ? new Date() : null,
        reviewer: req.user.name || `${req.user.roleName}-${req.user.userId}`,
        rejectionReason: status === 'REJECTED' ? rejectionReason || null : null
      });

      const user = await User.findByPk(kyc.userId);
      if (user) {
        const title = status === 'APPROVED' ? 'KYC aprovado' : status === 'REJECTED' ? 'KYC rejeitado' : 'KYC atualizado';
        const message = status === 'APPROVED'
          ? 'Seu pedido KYC foi aprovado. Obrigado por enviar os documentos.'
          : status === 'REJECTED'
            ? `Seu pedido KYC foi rejeitado. Motivo: ${rejectionReason || 'não informado'}.`
            : 'O status do seu KYC foi atualizado.';

        await Notification.create({
          userId: user.id,
          title,
          message,
          type: status === 'APPROVED' ? 'success' : status === 'REJECTED' ? 'error' : 'info'
        });
      }

      return res.json({ kyc });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }
}

module.exports = new KycController();
module.exports.missingKycFields = missingKycFields;
