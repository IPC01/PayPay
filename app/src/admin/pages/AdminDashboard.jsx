import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell
} from 'recharts';
import { useAuth } from '../../contexts/AuthContext';
import { isOperator, managementPath } from '../../helpers/roles';
import { useAutoRefresh } from '../../helpers/useAutoRefresh';
import { TONE_DOTS, describeActivity, timeAgo } from '../../helpers/activity';

const TX_STATUS_META = {
  success: { label: 'Concluídas', color: '#10b981' },
  pending: { label: 'Pendentes', color: '#f59e0b' },
  failed: { label: 'Falhadas', color: '#ef4444' },
  reversed: { label: 'Estornadas', color: '#8b5cf6' }
};

const card = 'rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-800';

const formatMZN = (value) =>
  Number(value || 0).toLocaleString('pt-PT', { style: 'currency', currency: 'MZN' });

const formatNumber = (value) => Number(value || 0).toLocaleString('pt-PT');

function lastDays(series) {
  const now = new Date();
  return (series || []).map((value, index) => {
    const day = new Date(now);
    day.setDate(now.getDate() - (series.length - 1 - index));
    return { dia: day.toLocaleDateString('pt-PT', { weekday: 'short', day: '2-digit' }), value: Number(value || 0) };
  });
}

function ChartTooltip({ active, payload, label, formatter = formatNumber }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-lg dark:border-slate-700 dark:bg-slate-800">
      <p className="text-xs font-semibold text-slate-900 dark:text-white">{label || payload[0].name}</p>
      <p className="text-sm text-slate-600 dark:text-slate-300">{formatter(payload[0].value)}</p>
    </div>
  );
}

function Kpi({ label, value, hint, trend, loading }) {
  return (
    <div className={card}>
      <p className="text-sm font-medium text-slate-500 dark:text-slate-400">{label}</p>
      <p className="mt-2 text-3xl font-semibold text-slate-900 dark:text-white">{loading ? '…' : value}</p>
      <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
        {trend !== undefined && trend !== null && !loading && (
          <span className={`font-semibold ${trend > 0 ? 'text-emerald-600' : trend < 0 ? 'text-red-600' : 'text-slate-500'}`}>
            {trend > 0 ? '↑' : trend < 0 ? '↓' : '→'} {Math.abs(trend)}%
          </span>
        )}
        {hint && <span className="text-slate-500 dark:text-slate-400">{hint}</span>}
      </div>
    </div>
  );
}

function AdminDashboard() {
  const { authRequest, user } = useAuth();
  const operator = isOperator(user);
  const [stats, setStats] = useState(null);
  const [packageStats, setPackageStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [updatedAt, setUpdatedAt] = useState(null);

  const loadStats = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const [data, subscriptionData] = await Promise.all([
        authRequest('/api/admin/stats'),
        authRequest('/api/admin/subscription-stats')
      ]);
      setStats(data);
      setPackageStats(subscriptionData);
      setUpdatedAt(new Date());
    } catch (err) {
      console.error(err);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [authRequest]);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  // Sincronização automática a cada 20 segundos, sem recarregar a página.
  useAutoRefresh(() => loadStats(true));

  const path = (target) => managementPath(user, target);

  const clientGrowth = useMemo(() => {
    if (!stats) return null;
    const previous = stats.newClientsLastMonth || 0;
    if (!previous) return stats.newClientsThisMonth ? 100 : 0;
    return Math.round(((stats.newClientsThisMonth - previous) / previous) * 100);
  }, [stats]);

  const walletHealth = useMemo(() => {
    if (!stats?.walletCount) return 0;
    return Math.round(((stats.activeWalletCount || 0) / stats.walletCount) * 100);
  }, [stats]);

  const growthData = useMemo(() => lastDays(stats?.weeklyGrowth), [stats]);
  const transactionData = useMemo(() => lastDays(stats?.dailyTransactions), [stats]);
  const feeChartData = useMemo(() => lastDays(stats?.dailyFeeRevenue), [stats]);

  const statusData = useMemo(() => {
    const byStatus = stats?.transactionsByStatus || {};
    return Object.entries(byStatus)
      .filter(([, value]) => value > 0)
      .map(([status, value]) => ({
        name: TX_STATUS_META[status]?.label || status,
        value,
        color: TX_STATUS_META[status]?.color || '#94a3b8'
      }));
  }, [stats]);

  const successRate = useMemo(() => {
    const byStatus = stats?.transactionsByStatus || {};
    const finished = (byStatus.success || 0) + (byStatus.failed || 0);
    return finished ? Math.round(((byStatus.success || 0) / finished) * 100) : null;
  }, [stats]);

  // Filas de trabalho: o que precisa de ação da equipa
  const attention = [
    { label: 'Registos por aprovar', value: stats?.pendingApprovalCount, to: path('/admin/users?status=pending'), hint: 'Clientes sem acesso até serem aprovados' },
    { label: 'KYC por rever', value: stats?.pendingKycCount, to: path('/admin/kyc'), hint: 'Documentos à espera de verificação' },
    { label: 'Tickets abertos', value: stats?.openTicketCount, to: path('/admin/tickets'), hint: 'Pedidos de suporte por responder' },
    { label: 'Levantamentos pendentes', value: stats?.pendingWithdrawalCount, to: path('/admin/transactions'), hint: 'Pedidos de saque por decidir', adminOnly: true },
    { label: 'Acessos falhados (24h)', value: stats?.failedLogins24h, to: path('/admin/activity?category=security'), hint: 'Senhas ou códigos errados', danger: true }
  ].filter((item) => !(item.adminOnly && operator));

  const totalAttention = attention.reduce((sum, item) => sum + (item.danger ? 0 : Number(item.value || 0)), 0);

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white sm:text-3xl">Painel de Gestão</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {loading
              ? 'A carregar indicadores…'
              : totalAttention > 0
                ? `Há ${totalAttention} ${totalAttention === 1 ? 'item que precisa' : 'itens que precisam'} da sua atenção.`
                : 'Está tudo em dia. Nenhuma tarefa pendente.'}
            {updatedAt && <span className="ml-2 text-xs">· atualizado às {updatedAt.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}</span>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to={path('/admin/users')} className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800">
            {operator ? 'Clientes' : 'Utilizadores'}
          </Link>
          <Link to={path('/admin/activity')} className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-900 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700">
            Atividade
          </Link>
          <Link to={path('/admin/transactions')} className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-900 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700">
            Transações
          </Link>
        </div>
      </div>

      {/* Precisa de atenção */}
      <section aria-labelledby="attention-title">
        <h2 id="attention-title" className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Precisa de atenção</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {attention.map((item) => {
            const count = Number(item.value || 0);
            const highlighted = count > 0;
            const tone = item.danger ? 'border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/40' : 'border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/30';
            return (
              <Link
                key={item.label}
                to={item.to}
                className={`group rounded-2xl border p-4 transition hover:-translate-y-0.5 hover:shadow-md ${
                  highlighted ? tone : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-200">{item.label}</p>
                  <span className="text-slate-400 transition group-hover:translate-x-0.5" aria-hidden="true">→</span>
                </div>
                <p className={`mt-2 text-3xl font-bold ${
                  !highlighted ? 'text-slate-300 dark:text-slate-600' : item.danger ? 'text-red-600' : 'text-amber-600'
                }`}>
                  {loading ? '…' : formatNumber(count)}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{item.hint}</p>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Indicadores principais */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          loading={loading}
          label="Clientes"
          value={formatNumber(stats?.clientCount)}
          trend={clientGrowth}
          hint={`${formatNumber(stats?.newClientsThisMonth)} novos este mês`}
        />
        <Kpi
          loading={loading}
          label="Utilizadores ativos"
          value={formatNumber(stats?.activeUsers24h)}
          hint={`nas últimas 24h · ${formatNumber(stats?.activeUsers7d)} em 7 dias`}
        />
        <Kpi
          loading={loading}
          label="Volume movimentado"
          value={formatMZN((stats?.c2bVolume || 0) + (stats?.b2cVolume || 0))}
          hint={`${formatMZN(stats?.volume7d)} nos últimos 7 dias`}
        />
        <Kpi
          loading={loading}
          label="Taxa de sucesso"
          value={successRate === null ? '—' : `${successRate}%`}
          hint={`${formatNumber(stats?.transactionCount)} transações no total`}
        />
      </div>

      {/* Registos pendentes + atividade recente */}
      <div className="grid gap-4 xl:grid-cols-5">
        <div className={`${card} xl:col-span-2`}>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Registos por aprovar</h2>
            <Link to={path('/admin/users?status=pending')} className="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white">Ver todos →</Link>
          </div>
          {!stats?.pendingAccounts?.length ? (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-100 text-emerald-600" aria-hidden="true">✓</span>
              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Nenhum registo por aprovar.</p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-700">
              {stats.pendingAccounts.map((account) => (
                <li key={account.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900 dark:text-white">{account.name}</p>
                    <p className="truncate text-xs text-slate-500 dark:text-slate-400">{account.email} · {timeAgo(account.createdAt)}</p>
                  </div>
                  <Link
                    to={path('/admin/users?status=pending')}
                    className="flex-none rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-600"
                  >
                    Rever
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className={`${card} xl:col-span-3`}>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Atividade recente</h2>
            <Link to={path('/admin/activity')} className="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white">Ver histórico →</Link>
          </div>
          {!stats?.recentActivity?.length ? (
            <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">Ainda não há atividade registada.</p>
          ) : (
            <ul className="space-y-2.5">
              {stats.recentActivity.slice(0, 8).map((entry) => {
                const info = describeActivity(entry);
                return (
                  <li key={entry.id} className="flex items-start gap-3">
                    <span className={`mt-1.5 h-2 w-2 flex-none rounded-full ${TONE_DOTS[info.tone] || TONE_DOTS.slate}`} aria-hidden="true" />
                    <p className="min-w-0 flex-1 text-sm text-slate-700 dark:text-slate-300">
                      <span className="font-semibold text-slate-900 dark:text-white">{entry.user?.name || `Utilizador #${entry.userId}`}</span>{' '}
                      <span className={info.failed ? 'text-red-600' : ''}>{info.title.charAt(0).toLowerCase() + info.title.slice(1)}</span>
                    </p>
                    <time dateTime={entry.createdAt} className="flex-none text-xs text-slate-400">{timeAgo(entry.createdAt)}</time>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {/* Gráficos */}
      <div className="grid gap-4 xl:grid-cols-3">
        <div className={card}>
          <h2 className="mb-1 text-base font-semibold text-slate-900 dark:text-white">Novos registos</h2>
          <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">Últimos 7 dias</p>
          <ResponsiveContainer width="100%" height={220}>
            <AreaChart data={growthData}>
              <defs>
                <linearGradient id="colorUsuarios" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#10b981" stopOpacity={0.6} />
                  <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="dia" tick={{ fontSize: 11 }} stroke="#94a3b8" />
              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} stroke="#94a3b8" width={30} />
              <Tooltip content={<ChartTooltip />} />
              <Area type="monotone" dataKey="value" name="Registos" stroke="#10b981" fill="url(#colorUsuarios)" strokeWidth={2} />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        <div className={card}>
          <h2 className="mb-1 text-base font-semibold text-slate-900 dark:text-white">Transações por dia</h2>
          <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">Últimos 7 dias</p>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={transactionData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="dia" tick={{ fontSize: 11 }} stroke="#94a3b8" />
              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} stroke="#94a3b8" width={30} />
              <Tooltip content={<ChartTooltip />} />
              <Bar dataKey="value" name="Transações" fill="#3b82f6" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className={card}>
          <h2 className="mb-1 text-base font-semibold text-slate-900 dark:text-white">Estado das transações</h2>
          <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">Desde o início</p>
          {statusData.length === 0 ? (
            <p className="py-16 text-center text-sm text-slate-500">Sem transações.</p>
          ) : (
            <div className="flex items-center gap-4">
              <ResponsiveContainer width="55%" height={200}>
                <PieChart>
                  <Pie data={statusData} dataKey="value" nameKey="name" innerRadius={50} outerRadius={80} paddingAngle={2}>
                    {statusData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip content={<ChartTooltip />} />
                </PieChart>
              </ResponsiveContainer>
              <ul className="flex-1 space-y-2 text-sm">
                {statusData.map((entry) => (
                  <li key={entry.name} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: entry.color }} aria-hidden="true" />
                      {entry.name}
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-white">{formatNumber(entry.value)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>

      {/* Plataforma */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi loading={loading} label="Carteiras" value={formatNumber(stats?.walletCount)} hint={`${walletHealth}% ativas (${formatNumber(stats?.activeWalletCount)})`} />
        <Kpi loading={loading} label="Entradas (C2B)" value={formatMZN(stats?.c2bVolume)} hint="Pagamentos recebidos concluídos" />
        <Kpi loading={loading} label="Saídas (B2C)" value={formatMZN(stats?.b2cVolume)} hint="Levantamentos concluídos" />
        <Kpi
          loading={loading}
          label="Contas bloqueadas / rejeitadas"
          value={`${formatNumber(stats?.blockedUserCount)} / ${formatNumber(stats?.rejectedAccountCount)}`}
          hint="Sem acesso à plataforma"
        />
      </div>

      {/* Lucros da plataforma (taxas retidas em C2B/B2C) */}
      <section aria-labelledby="revenue-title">
        <h2 id="revenue-title" className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Receitas da plataforma
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi loading={loading} label="Taxas acumuladas" value={formatMZN(stats?.totalFeeRevenue)} hint={`${formatMZN(stats?.monthlyFeeRevenue)} este mês`} />
          <Kpi loading={loading} label="Taxas C2B / B2C" value={formatMZN(stats?.c2bFeeRevenue)} hint={`B2C: ${formatMZN(stats?.b2cFeeRevenue)}`} />
          <Kpi loading={loading} label="Receita de pacotes" value={formatMZN(packageStats?.totalRevenue)} hint={`${formatMZN(packageStats?.monthlyRevenue)} nos últimos 30 dias`} />
          <Kpi
            loading={loading}
            label="Clientes com pacote ativo"
            value={formatNumber(packageStats?.activeCustomers)}
            hint={`${formatNumber(packageStats?.expiredSubscriptions)} expiradas · ${formatNumber(packageStats?.cancelledSubscriptions)} canceladas`}
          />
        </div>

        <div className="mt-4 grid gap-4 xl:grid-cols-2">
          <div className={card}>
            <h3 className="mb-3 text-base font-semibold text-slate-900 dark:text-white">Taxas retidas nos últimos 7 dias</h3>
            <ResponsiveContainer width="100%" height={220}>
              <AreaChart data={feeChartData}>
                <defs>
                  <linearGradient id="colorTaxas" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.6} />
                    <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="dia" tick={{ fontSize: 11 }} stroke="#94a3b8" />
                <YAxis tick={{ fontSize: 11 }} stroke="#94a3b8" width={40} />
                <Tooltip content={<ChartTooltip formatter={formatMZN} />} />
                <Area type="monotone" dataKey="value" name="Taxas" stroke="#f59e0b" fill="url(#colorTaxas)" strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          <div className={card}>
            <h3 className="mb-3 text-base font-semibold text-slate-900 dark:text-white">Desempenho por pacote</h3>
            {!packageStats?.byPackage?.length ? (
              <p className="py-16 text-center text-sm text-slate-500">Sem pacotes configurados.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-slate-700">
                  <thead className="text-left text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="py-2 pr-4">Pacote</th>
                      <th className="py-2 pr-4">Tipo</th>
                      <th className="py-2 pr-4 text-right">Clientes ativos</th>
                      <th className="py-2 text-right">Receita</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                    {packageStats.byPackage.map((pack) => (
                      <tr key={pack.packageId}>
                        <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-white">{pack.name}</td>
                        <td className="py-2.5 pr-4">
                          <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${pack.isFree ? 'bg-sky-100 text-sky-700 dark:bg-sky-900/50 dark:text-sky-200' : 'bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-200'}`}>
                            {pack.isFree ? 'Gratuito' : 'Pago'}
                          </span>
                        </td>
                        <td className="py-2.5 pr-4 text-right text-slate-600 dark:text-slate-300">{formatNumber(pack.activeCount)}</td>
                        <td className="py-2.5 text-right text-slate-600 dark:text-slate-300">{formatMZN(pack.revenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

export default AdminDashboard;
