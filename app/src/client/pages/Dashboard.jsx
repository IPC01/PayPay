import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer
} from 'recharts';
import { useAuth } from '../../contexts/AuthContext';
import { getWalletTypeLogo } from '../../helpers/walletTypeLogos';
import { useAutoRefresh } from '../../helpers/useAutoRefresh';
import { formatDateTime, timeAgo } from '../../helpers/activity';
import AccountActivity from '../components/AccountActivity';

const card = 'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-800';

const TX_STATUS = {
  success: { label: 'Concluída', className: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' },
  pending: { label: 'Pendente', className: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300' },
  failed: { label: 'Falhada', className: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300' },
  reversed: { label: 'Estornada', className: 'bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300' }
};

const KYC_INFO = {
  APPROVED: { label: 'Conta verificada', tone: 'emerald' },
  PENDING: { label: 'Verificação em análise', tone: 'amber', hint: 'A equipa está a rever os seus documentos.' },
  REJECTED: { label: 'Verificação rejeitada', tone: 'red', hint: 'Corrija os dados indicados e volte a submeter.' },
  DRAFT: { label: 'Verificação incompleta', tone: 'amber', hint: 'Termine de preencher e submeta os documentos.' }
};

const PERIODS = [
  { value: 7, label: '7 dias' },
  { value: 30, label: '30 dias' },
  { value: 90, label: '90 dias' }
];

const formatCurrency = (amount) =>
  Number(amount || 0).toLocaleString('pt-PT', { style: 'currency', currency: 'MZN', minimumFractionDigits: 2 });

const isIncoming = (tx) => tx.paymentMode === 'C2B';
const isOutgoing = (tx) => tx.paymentMode === 'B2C';
const isSuccess = (tx) => String(tx.status).toLowerCase() === 'success';

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Bom dia';
  if (hour < 19) return 'Boa tarde';
  return 'Boa noite';
}

function WalletLogo({ wallet, size = 'h-10 w-10' }) {
  const logo = getWalletTypeLogo({ imageUrl: wallet.WalletType?.imageUrl, code: wallet.WalletType?.code });
  if (logo) return <img src={logo} alt="" className={`${size} flex-none rounded-xl object-contain`} />;
  return (
    <span className={`${size} flex flex-none items-center justify-center rounded-xl bg-slate-100 text-xs font-bold text-slate-600 dark:bg-slate-900 dark:text-slate-300`}>
      {(wallet.WalletType?.provider || 'CT').slice(0, 2).toUpperCase()}
    </span>
  );
}

function Dashboard() {
  const { user, authRequest } = useAuth();
  const [wallets, setWallets] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [subscriptions, setSubscriptions] = useState([]);
  const [apiKeys, setApiKeys] = useState([]);
  const [loading, setLoading] = useState(true);
  // undefined = ainda não sabemos; null = sem KYC; string = estado devolvido pela API
  const [kycStatus, setKycStatus] = useState(undefined);
  const [period, setPeriod] = useState(7);

  const loadData = useCallback(async (silent = false) => {
    // Cada pedido é isolado: uma falha (ex.: KYC) não impede o resto do painel de carregar
    const safe = (promise, fallback) => promise.catch((err) => {
      console.warn(err?.message || err);
      return fallback;
    });
    try {
      if (!silent) setLoading(true);
      const [walletsData, transactionsData, kycResult, subscriptionData, keysData] = await Promise.all([
        safe(authRequest('/api/wallets'), null),
        safe(authRequest('/api/transactions'), null),
        safe(authRequest('/api/kyc'), { __error: true }),
        safe(authRequest('/api/subscriptions'), null),
        safe(authRequest('/api/keys'), null)
      ]);

      if (Array.isArray(walletsData)) setWallets(walletsData);
      if (Array.isArray(transactionsData)) setTransactions(transactionsData);
      if (Array.isArray(subscriptionData)) setSubscriptions(subscriptionData);
      if (keysData) setApiKeys(Array.isArray(keysData) ? keysData : keysData.keys || keysData.items || []);

      if (!kycResult?.__error) {
        const rawStatus = kycResult?.kyc?.status ?? kycResult?.status ?? kycResult?.data?.kyc?.status ?? null;
        setKycStatus(typeof rawStatus === 'string' && rawStatus.trim() ? rawStatus.trim() : null);
      } else {
        setKycStatus((current) => (current === undefined ? null : current));
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [authRequest]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useAutoRefresh(() => loadData(true));

  const metrics = useMemo(() => {
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);
    const thisMonth = transactions.filter((tx) => new Date(tx.createdAt) >= monthStart && tx.type !== 'reversal');
    const finished = transactions.filter((tx) => ['success', 'failed'].includes(String(tx.status).toLowerCase()));
    return {
      totalBalance: wallets.reduce((sum, wallet) => sum + Number(wallet.balance || 0), 0),
      activeWallets: wallets.filter((wallet) => wallet.status === 'ACTIVE').length,
      receivedMonth: thisMonth.filter((tx) => isIncoming(tx) && isSuccess(tx)).reduce((sum, tx) => sum + Number(tx.amount || 0), 0),
      receivedCount: thisMonth.filter((tx) => isIncoming(tx) && isSuccess(tx)).length,
      withdrawnMonth: thisMonth.filter((tx) => isOutgoing(tx) && isSuccess(tx)).reduce((sum, tx) => sum + Number(tx.amount || 0), 0),
      withdrawnCount: thisMonth.filter((tx) => isOutgoing(tx) && isSuccess(tx)).length,
      feesMonth: thisMonth.filter(isSuccess).reduce((sum, tx) => sum + Number(tx.fee || 0), 0),
      pendingCount: transactions.filter((tx) => String(tx.status).toLowerCase() === 'pending').length,
      successRate: finished.length ? Math.round((finished.filter(isSuccess).length / finished.length) * 100) : null
    };
  }, [wallets, transactions]);

  // Entradas e saídas concluídas por dia no período escolhido
  const chartData = useMemo(() => {
    const days = [];
    const now = new Date();
    for (let i = period - 1; i >= 0; i -= 1) {
      const date = new Date(now);
      date.setDate(now.getDate() - i);
      days.push({ key: date.toDateString(), date: date.toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit' }), entradas: 0, saidas: 0 });
    }
    const index = Object.fromEntries(days.map((day) => [day.key, day]));
    transactions.forEach((tx) => {
      if (!isSuccess(tx) || tx.type === 'reversal') return;
      const day = index[new Date(tx.createdAt).toDateString()];
      if (!day) return;
      if (isIncoming(tx)) day.entradas += Number(tx.amount || 0);
      if (isOutgoing(tx)) day.saidas += Number(tx.amount || 0);
    });
    return days;
  }, [transactions, period]);

  const hasChartData = chartData.some((day) => day.entradas || day.saidas);

  const activeSubscription = useMemo(() => {
    const now = Date.now();
    return subscriptions.find((sub) => sub.status === 'active' && (!sub.expiresAt || new Date(sub.expiresAt).getTime() > now)) || null;
  }, [subscriptions]);

  const daysLeft = activeSubscription?.expiresAt
    ? Math.max(0, Math.ceil((new Date(activeSubscription.expiresAt).getTime() - Date.now()) / 86400000))
    : null;

  // Passos para começar a usar a plataforma
  const steps = [
    { done: true, title: 'Conta criada e aprovada', to: '/client/profile', cta: 'Ver perfil' },
    { done: kycStatus === 'APPROVED', title: 'Verificar identidade (KYC)', to: '/client/kyc', cta: kycStatus === 'PENDING' ? 'Em análise' : 'Verificar', waiting: kycStatus === 'PENDING' },
    { done: Boolean(activeSubscription), title: 'Escolher um pacote', to: '/client/packages', cta: 'Ver pacotes' },
    { done: wallets.length > 0, title: 'Criar a primeira carteira', to: '/client/wallets', cta: 'Criar carteira' },
    { done: apiKeys.length > 0, title: 'Gerar uma chave API para integrar', to: '/client/tokens', cta: 'Gerar chave' }
  ];
  const doneSteps = steps.filter((step) => step.done).length;
  const showSteps = !loading && kycStatus !== undefined && doneSteps < steps.length;

  const quickActions = [
    { to: '/client/c2b', label: 'Receber pagamento', hint: 'Cobrar um cliente (C2B)', icon: 'M12 4v16m0 0l-6-6m6 6l6-6', color: 'bg-emerald-500' },
    { to: '/client/withdrawals', label: 'Levantar dinheiro', hint: 'Transferir para M-Pesa (B2C)', icon: 'M12 20V4m0 0l-6 6m6-6l6 6', color: 'bg-amber-500' },
    { to: '/client/transactions', label: 'Ver transações', hint: 'Histórico e estados', icon: 'M8 7h12M8 12h12M8 17h12M4 7h.01M4 12h.01M4 17h.01', color: 'bg-sky-500' },
    { to: '/client/tickets', label: 'Pedir ajuda', hint: 'Falar com o suporte', icon: 'M8 10h8M8 14h5m-9 6l3-3h10a2 2 0 002-2V6a2 2 0 00-2-2H5a2 2 0 00-2 2v9', color: 'bg-violet-500' }
  ];

  const kyc = kycStatus ? KYC_INFO[kycStatus] : null;
  const recentTransactions = transactions.slice(0, 6);

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white sm:text-3xl">
            {greeting()}, {user?.name?.split(' ')[0] || 'bem-vindo'}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Resumo da sua conta
            {metrics.pendingCount > 0 && ` · ${metrics.pendingCount} ${metrics.pendingCount === 1 ? 'transação pendente' : 'transações pendentes'}`}
          </p>
        </div>
        {kyc && (
          <Link
            to="/client/kyc"
            className={`inline-flex items-center gap-2 self-start rounded-full px-3 py-1.5 text-xs font-semibold sm:self-auto ${
              kyc.tone === 'emerald'
                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                : kyc.tone === 'red'
                  ? 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300'
                  : 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
            }`}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
            {kyc.label}
          </Link>
        )}
      </div>

      {/* Aviso de verificação */}
      {kycStatus !== undefined && kycStatus !== 'APPROVED' && (
        <div className={`flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between ${
          kycStatus === 'REJECTED'
            ? 'border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/30'
            : 'border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/30'
        }`}>
          <div>
            <p className={`text-sm font-semibold ${kycStatus === 'REJECTED' ? 'text-red-800 dark:text-red-200' : 'text-amber-900 dark:text-amber-100'}`}>
              {kycStatus === 'PENDING' ? 'A sua verificação está em análise' : 'Verifique a sua identidade para usar todas as funcionalidades'}
            </p>
            <p className={`mt-0.5 text-xs ${kycStatus === 'REJECTED' ? 'text-red-700 dark:text-red-300' : 'text-amber-800 dark:text-amber-200'}`}>
              {kyc?.hint || 'Carteiras, levantamentos e integrações API ficam disponíveis depois da verificação (KYC).'}
            </p>
          </div>
          {kycStatus !== 'PENDING' && (
            <Link
              to="/client/kyc"
              className={`flex-none rounded-xl px-4 py-2 text-center text-sm font-semibold text-white ${
                kycStatus === 'REJECTED' ? 'bg-red-600 hover:bg-red-700' : 'bg-amber-600 hover:bg-amber-700'
              }`}
            >
              {kycStatus === 'REJECTED' ? 'Corrigir dados' : 'Verificar agora'}
            </Link>
          )}
        </div>
      )}

      {/* Indicadores */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl bg-gradient-to-br from-slate-800 to-slate-900 p-5 text-white shadow-sm">
          <p className="text-sm font-medium text-slate-300">Saldo total</p>
          <p className="mt-2 text-3xl font-bold">{loading ? '…' : formatCurrency(metrics.totalBalance)}</p>
          <p className="mt-1 text-sm text-slate-300">
            {metrics.activeWallets} {metrics.activeWallets === 1 ? 'carteira ativa' : 'carteiras ativas'}
          </p>
        </div>
        <div className={card}>
          <p className="text-sm font-medium text-slate-500 dark:text-slate-400">Recebido este mês</p>
          <p className="mt-2 text-2xl font-bold text-emerald-600">{loading ? '…' : formatCurrency(metrics.receivedMonth)}</p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{metrics.receivedCount} pagamentos C2B</p>
        </div>
        <div className={card}>
          <p className="text-sm font-medium text-slate-500 dark:text-slate-400">Levantado este mês</p>
          <p className="mt-2 text-2xl font-bold text-amber-600">{loading ? '…' : formatCurrency(metrics.withdrawnMonth)}</p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{metrics.withdrawnCount} levantamentos B2C</p>
        </div>
        <div className={card}>
          <p className="text-sm font-medium text-slate-500 dark:text-slate-400">Taxa de sucesso</p>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
            {loading ? '…' : metrics.successRate === null ? '—' : `${metrics.successRate}%`}
          </p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Taxas pagas este mês: {formatCurrency(metrics.feesMonth)}</p>
        </div>
      </div>

      {/* Ações rápidas */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {quickActions.map((action) => (
          <Link
            key={action.to}
            to={action.to}
            className="group flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 transition hover:-translate-y-0.5 hover:shadow-md dark:border-slate-700 dark:bg-slate-800"
          >
            <span className={`flex h-10 w-10 flex-none items-center justify-center rounded-xl text-white ${action.color}`}>
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d={action.icon} />
              </svg>
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold text-slate-900 dark:text-white">{action.label}</span>
              <span className="hidden truncate text-xs text-slate-500 dark:text-slate-400 sm:block">{action.hint}</span>
            </span>
          </Link>
        ))}
      </div>

      {/* Primeiros passos */}
      {showSteps && (
        <div className={card}>
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">Primeiros passos</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">{doneSteps} de {steps.length} concluídos</p>
            </div>
            <div className="h-2 w-32 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={doneSteps}>
              <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${(doneSteps / steps.length) * 100}%` }} />
            </div>
          </div>
          <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {steps.map((step, index) => (
              <li
                key={step.title}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 ${
                  step.done ? 'border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/30' : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className={`flex h-6 w-6 flex-none items-center justify-center rounded-full text-xs font-bold ${
                    step.done ? 'bg-emerald-500 text-white' : step.waiting ? 'bg-amber-400 text-white' : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                  }`}>
                    {step.done ? '✓' : index + 1}
                  </span>
                  <span className={`text-xs font-medium ${step.done ? 'text-emerald-800 dark:text-emerald-200' : 'text-slate-700 dark:text-slate-200'}`}>{step.title}</span>
                </span>
                {!step.done && !step.waiting && (
                  <Link to={step.to} className="flex-none text-xs font-semibold text-brand-600 hover:underline">{step.cta}</Link>
                )}
                {step.waiting && <span className="flex-none text-xs font-semibold text-amber-600">{step.cta}</span>}
              </li>
            ))}
          </ol>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-3">
        {/* Movimentos */}
        <div className={`${card} xl:col-span-2`}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">Entradas e saídas</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">Valores de transações concluídas</p>
            </div>
            <div className="inline-flex rounded-xl bg-slate-100 p-1 dark:bg-slate-900" role="group" aria-label="Período">
              {PERIODS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={period === option.value}
                  onClick={() => setPeriod(option.value)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    period === option.value ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white' : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
          {hasChartData ? (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} stroke="#94a3b8" interval="preserveStartEnd" />
                  <YAxis tick={{ fontSize: 11 }} stroke="#94a3b8" width={50} />
                  <Tooltip formatter={(value) => formatCurrency(value)} contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0' }} />
                  <Legend />
                  <Bar dataKey="entradas" name="Entradas (C2B)" fill="#10b981" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="saidas" name="Saídas (B2C)" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="flex h-72 flex-col items-center justify-center rounded-xl bg-slate-50 text-center dark:bg-slate-900/50">
              <p className="text-sm font-medium text-slate-600 dark:text-slate-300">Sem movimentos neste período</p>
              <p className="mt-1 text-xs text-slate-500">Os pagamentos recebidos e os levantamentos aparecem aqui.</p>
              <Link to="/client/c2b" className="mt-3 text-sm font-semibold text-brand-600 hover:underline">Receber o primeiro pagamento →</Link>
            </div>
          )}
        </div>

        {/* Pacote */}
        <div className={card}>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">O seu pacote</h2>
          {activeSubscription ? (
            <div className="mt-3 space-y-3">
              <div>
                <p className="text-xl font-bold text-slate-900 dark:text-white">{activeSubscription.Package?.name || 'Pacote ativo'}</p>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {activeSubscription.expiresAt ? `Válido até ${new Date(activeSubscription.expiresAt).toLocaleDateString('pt-PT')}` : 'Sem data de fim'}
                </p>
              </div>
              {daysLeft !== null && (
                <div>
                  <div className="mb-1 flex justify-between text-xs text-slate-500">
                    <span>Dias restantes</span>
                    <span className={`font-semibold ${daysLeft <= 5 ? 'text-red-600' : 'text-slate-700 dark:text-slate-200'}`}>{daysLeft}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
                    <div className={`h-full rounded-full ${daysLeft <= 5 ? 'bg-red-500' : 'bg-emerald-500'}`} style={{ width: `${Math.min(100, (daysLeft / 30) * 100)}%` }} />
                  </div>
                </div>
              )}
              {daysLeft !== null && daysLeft <= 5 && (
                <Link to="/client/packages" className="block rounded-xl bg-slate-900 px-4 py-2 text-center text-sm font-semibold text-white hover:bg-slate-800">
                  Renovar pacote
                </Link>
              )}
            </div>
          ) : (
            <div className="mt-3">
              <p className="text-sm text-slate-500 dark:text-slate-400">Não tem um pacote ativo. Escolha um para começar a receber pagamentos.</p>
              <Link to="/client/packages" className="mt-3 block rounded-xl bg-slate-900 px-4 py-2 text-center text-sm font-semibold text-white hover:bg-slate-800">
                Ver pacotes
              </Link>
            </div>
          )}

          <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-700">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Integração API</h3>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              {apiKeys.length
                ? `${apiKeys.filter((key) => key.isActive !== false).length} ${apiKeys.length === 1 ? 'chave ativa' : 'chaves ativas'}`
                : 'Ainda não criou chaves de acesso.'}
            </p>
            <Link to="/client/tokens" className="mt-2 inline-block text-sm font-semibold text-brand-600 hover:underline">Gerir chaves →</Link>
          </div>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        {/* Últimas transações */}
        <div className={`${card} xl:col-span-2`}>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Últimas transações</h2>
            <Link to="/client/transactions" className="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white">Ver todas →</Link>
          </div>
          {loading ? (
            <p className="py-8 text-center text-sm text-slate-500">A carregar...</p>
          ) : recentTransactions.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">Ainda não fez transações.</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-700">
              {recentTransactions.map((tx) => {
                const status = TX_STATUS[String(tx.status).toLowerCase()];
                const incoming = isIncoming(tx);
                return (
                  <li key={tx.id} className="flex items-center gap-3 py-3">
                    <span className={`flex h-9 w-9 flex-none items-center justify-center rounded-full text-sm font-bold ${
                      incoming ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' : 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
                    }`} aria-hidden="true">
                      {incoming ? '↓' : '↑'}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-slate-900 dark:text-white">
                        {tx.type === 'reversal' ? 'Estorno' : incoming ? 'Pagamento recebido' : 'Levantamento'}
                        {tx.phone && <span className="font-normal text-slate-500"> · {tx.phone}</span>}
                      </p>
                      <p className="truncate text-xs text-slate-500 dark:text-slate-400" title={formatDateTime(tx.createdAt)}>
                        {tx.reference || tx.walletCode} · {timeAgo(tx.createdAt)}
                      </p>
                    </div>
                    <div className="flex-none text-right">
                      <p className={`text-sm font-semibold ${incoming ? 'text-emerald-600' : 'text-slate-900 dark:text-white'}`}>
                        {incoming ? '+' : '−'}{formatCurrency(tx.amount)}
                      </p>
                      <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${status?.className || 'bg-slate-100 text-slate-600'}`}>
                        {status?.label || tx.status}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <AccountActivity compact />
      </div>

      {/* Carteiras */}
      <div className={card}>
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">As suas carteiras</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">Saldos por carteira</p>
          </div>
          <Link to="/client/wallets" className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-700">
            + Nova carteira
          </Link>
        </div>

        {loading ? (
          <p className="py-8 text-center text-sm text-slate-500">A carregar carteiras...</p>
        ) : wallets.length === 0 ? (
          <div className="rounded-xl bg-slate-50 py-10 text-center dark:bg-slate-900">
            <p className="text-sm text-slate-500 dark:text-slate-400">Ainda não tem carteiras.</p>
            <Link to="/client/wallets" className="mt-3 inline-block rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">
              Criar primeira carteira
            </Link>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {wallets.map((wallet) => (
              <Link
                key={wallet.id}
                to="/client/wallets"
                className="rounded-xl border border-slate-200 p-4 transition hover:border-slate-300 hover:shadow-md dark:border-slate-700"
              >
                <div className="flex items-center gap-3">
                  <WalletLogo wallet={wallet} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{wallet.walletName || wallet.WalletType?.name}</p>
                    <p className="truncate text-xs text-slate-500 dark:text-slate-400">{wallet.WalletType?.name} · {wallet.walletCode}</p>
                  </div>
                  <span className={`flex-none rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    wallet.status === 'ACTIVE'
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                  }`}>
                    {wallet.status === 'ACTIVE' ? 'Ativa' : wallet.status === 'FROZEN' ? 'Congelada' : 'Fechada'}
                  </span>
                </div>
                <p className="mt-3 text-xl font-bold text-slate-900 dark:text-white">{formatCurrency(wallet.balance)}</p>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default Dashboard;
