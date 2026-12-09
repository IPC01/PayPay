// Tradução das ações registadas no histórico de atividade para texto legível.

const NAMED_ACTIONS = {
  login: { label: 'Iniciou sessão', tone: 'emerald', category: 'auth' },
  logout: { label: 'Terminou sessão', tone: 'slate', category: 'auth' },
  login_failed: { label: 'Tentativa de acesso falhada', tone: 'red', category: 'security' },
  register: { label: 'Criou conta', tone: 'sky', category: 'auth' },
  account_approved: { label: 'Aprovou o registo de', tone: 'emerald', category: 'review' },
  account_rejected: { label: 'Rejeitou o registo de', tone: 'red', category: 'review' },
  page_view: { label: 'Visitou', tone: 'slate', category: 'navigation' },
  view_wallets_page: { label: 'Abriu as carteiras', tone: 'slate', category: 'navigation' }
};

const PAGE_LABELS = [
  [/^\/client\/?$/, 'o painel'],
  [/^\/client\/wallets/, 'as carteiras'],
  [/^\/client\/withdrawals/, 'os levantamentos'],
  [/^\/client\/tokens/, 'as chaves API'],
  [/^\/client\/tickets/, 'o suporte'],
  [/^\/client\/kyc/, 'a verificação KYC'],
  [/^\/client\/profile/, 'o perfil'],
  [/^\/client\/notifications/, 'as notificações'],
  [/^\/client\/transactions/, 'as transações'],
  [/^\/client\/c2b/, 'os pagamentos C2B'],
  [/^\/client\/packages/, 'os pacotes'],
  [/^\/client\/legal/, 'as páginas legais']
];

// Rotas da API que alteram dados → descrição da operação
const REQUEST_LABELS = [
  [/^POST \/api\/wallets\/?$/, 'Criou uma carteira', 'sky'],
  [/^PUT \/api\/wallets\/:id\/status/, 'Alterou o estado de uma carteira', 'amber'],
  [/^(PUT|PATCH) \/api\/wallets\//, 'Alterou uma carteira', 'amber'],
  [/^DELETE \/api\/wallets\//, 'Eliminou uma carteira', 'red'],
  [/^POST \/api\/withdrawals/, 'Pediu um levantamento', 'amber'],
  [/^POST \/api\/admin\/withdrawals\/[^/]+\/approve/, 'Aprovou um levantamento', 'emerald'],
  [/^POST \/api\/admin\/withdrawals\/[^/]+\/reject/, 'Rejeitou um levantamento', 'red'],
  [/^POST \/api\/(admin\/)?transactions\/[^/]+\/reverse/, 'Estornou uma transação', 'red'],
  [/^POST \/api\/payments\/c2b/, 'Recebeu um pagamento (C2B)', 'emerald'],
  [/^POST \/api\/payments\/b2c/, 'Fez um levantamento (B2C)', 'amber'],
  [/^POST \/api\/payments\/direct/, 'Fez um pagamento direto', 'emerald'],
  [/^POST \/api\/v1\/mpesa/, 'Operação M-Pesa', 'emerald'],
  [/^POST \/api\/keys\/:id\/reveal/, 'Revelou uma chave API', 'amber'],
  [/^POST \/api\/keys/, 'Criou uma chave API', 'sky'],
  [/^(PUT|PATCH) \/api\/keys/, 'Alterou uma chave API', 'amber'],
  [/^DELETE \/api\/keys/, 'Revogou uma chave API', 'red'],
  [/^POST \/api\/kyc\/admin\/:id\/review/, 'Reviu um KYC', 'emerald'],
  [/^POST \/api\/kyc\/submit/, 'Submeteu o KYC para revisão', 'sky'],
  [/^POST \/api\/kyc\/documents/, 'Carregou um documento KYC', 'sky'],
  [/^DELETE \/api\/kyc\/documents/, 'Removeu um documento KYC', 'amber'],
  [/^POST \/api\/kyc/, 'Guardou dados KYC', 'sky'],
  [/^POST \/api\/tickets\/:id\/messages/, 'Respondeu a um ticket', 'sky'],
  [/^POST \/api\/tickets/, 'Abriu um ticket de suporte', 'sky'],
  [/^PATCH \/api\/tickets/, 'Alterou o estado de um ticket', 'amber'],
  [/^DELETE \/api\/tickets/, 'Eliminou um ticket', 'red'],
  [/^POST \/api\/subscriptions\/renew/, 'Renovou o pacote', 'emerald'],
  [/^POST \/api\/subscriptions/, 'Subscreveu um pacote', 'emerald'],
  [/^(PUT|PATCH|DELETE) \/api\/subscriptions/, 'Alterou uma subscrição', 'amber'],
  [/^PUT \/api\/users\//, 'Atualizou um perfil', 'amber'],
  [/^POST \/api\/users\/?$/, 'Criou um utilizador', 'sky'],
  [/^DELETE \/api\/users\//, 'Eliminou um utilizador', 'red'],
  [/^POST \/api\/admin\/settings/, 'Alterou as configurações', 'amber'],
  [/^POST \/api\/admin\/packages/, 'Guardou um pacote', 'amber'],
  [/^POST \/api\/admin\/legal-pages/, 'Guardou uma página legal', 'amber'],
  [/^POST \/api\/auth\/change-password/, 'Alterou a senha', 'amber']
];

const METHOD_FALLBACK = {
  POST: 'Criou/enviou dados',
  PUT: 'Atualizou dados',
  PATCH: 'Atualizou dados',
  DELETE: 'Eliminou dados'
};

export const ACTIVITY_CATEGORIES = [
  { value: '', label: 'Toda a atividade' },
  { value: 'auth', label: 'Sessões e registos' },
  { value: 'operations', label: 'Operações' },
  { value: 'navigation', label: 'Navegação' },
  { value: 'security', label: 'Segurança' },
  { value: 'review', label: 'Aprovações' }
];

export const TONE_CLASSES = {
  emerald: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
  red: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
  amber: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  sky: 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300',
  slate: 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
};

export const TONE_DOTS = {
  emerald: 'bg-emerald-500',
  red: 'bg-red-500',
  amber: 'bg-amber-500',
  sky: 'bg-sky-500',
  slate: 'bg-slate-400'
};

function pageLabel(path) {
  const match = PAGE_LABELS.find(([pattern]) => pattern.test(path || ''));
  return match ? match[1] : path || 'uma página';
}

const LOGIN_FAILURE_REASONS = {
  INVALID_PASSWORD: 'senha errada',
  INVALID_CODE: 'código inválido',
  ACCOUNT_PENDING: 'conta por aprovar',
  ACCOUNT_REJECTED: 'conta rejeitada',
  ACCOUNT_BLOCKED: 'conta bloqueada'
};

// Devolve { title, detail, tone, failed } para uma entrada do histórico
export function describeActivity(entry) {
  const action = entry?.action || '';
  const details = entry?.details || {};
  const named = NAMED_ACTIONS[action];

  if (named) {
    if (action === 'page_view') {
      return { title: `${named.label} ${pageLabel(details.path || entry.entityId)}`, tone: named.tone, detail: null };
    }
    if (action === 'account_approved' || action === 'account_rejected') {
      return {
        title: `${named.label} ${details.targetName || 'um cliente'}`,
        detail: details.note || details.targetEmail || null,
        tone: named.tone
      };
    }
    if (action === 'login_failed') {
      return { title: named.label, detail: LOGIN_FAILURE_REASONS[details.reason] || null, tone: named.tone, failed: true };
    }
    return { title: named.label, detail: null, tone: named.tone };
  }

  const requestMatch = REQUEST_LABELS.find(([pattern]) => pattern.test(action));
  const method = action.split(' ')[0];
  const status = Number(details.status) || null;
  const failed = status !== null && status >= 400;
  const title = requestMatch ? requestMatch[1] : METHOD_FALLBACK[method] || action;
  const tone = failed ? 'red' : requestMatch ? requestMatch[2] : 'slate';

  return {
    title,
    detail: failed ? `Falhou (código ${status})` : details.path || null,
    tone,
    failed
  };
}

export function formatDateTime(value) {
  if (!value) return '—';
  return new Date(value).toLocaleString('pt-PT', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
  });
}

export function timeAgo(value) {
  if (!value) return '—';
  const seconds = Math.round((Date.now() - new Date(value).getTime()) / 1000);
  if (seconds < 60) return 'agora mesmo';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.round(hours / 24);
  if (days < 30) return `há ${days} ${days === 1 ? 'dia' : 'dias'}`;
  return formatDateTime(value);
}

export function deviceLabel(userAgent) {
  if (!userAgent) return null;
  const ua = userAgent.toLowerCase();
  const os = /android/.test(ua) ? 'Android' : /iphone|ipad/.test(ua) ? 'iOS' : /windows/.test(ua) ? 'Windows' : /mac os/.test(ua) ? 'macOS' : /linux/.test(ua) ? 'Linux' : null;
  const browser = /edg\//.test(ua) ? 'Edge' : /chrome\//.test(ua) ? 'Chrome' : /firefox\//.test(ua) ? 'Firefox' : /safari\//.test(ua) ? 'Safari' : /postman|curl|axios|node/.test(ua) ? 'API' : null;
  return [browser, os].filter(Boolean).join(' · ') || null;
}

export const APPROVAL_STATUS = {
  pending: { label: 'Por aprovar', className: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300' },
  approved: { label: 'Aprovado', className: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' },
  rejected: { label: 'Rejeitado', className: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300' }
};
