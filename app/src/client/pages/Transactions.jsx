import { useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { useNotification } from '../../contexts/NotificationContext';
import { getWalletTypeLogo } from '../../helpers/walletTypeLogos';
import { reversalConfirmMessage, reversalResultNotification } from '../../helpers/transactionReversal';
import { transactionStatusNotification } from '../../helpers/transactionStatus';
import TransactionDetails from '../../shared/components/TransactionDetails';
import ReversalConfirmation from '../../shared/components/ReversalConfirmation';
import { useConfirmation } from '../../contexts/ConfirmationContext';
import { useAutoRefresh } from '../../helpers/useAutoRefresh';

function Transactions({ adminView = false, wallet = null }) {
  const { authRequest } = useAuth();
  const { notify } = useNotification();
  const { confirm } = useConfirmation();
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [wallets, setWallets] = useState([]);
  const [selectedWalletId, setSelectedWalletId] = useState('');
  const [page, setPage] = useState(1);
  const [selectedTransaction, setSelectedTransaction] = useState(null);
  const [reversingId, setReversingId] = useState(null);
  const [queryingStatusId, setQueryingStatusId] = useState(null);
  const [queryResult, setQueryResult] = useState(null);
  const [queryError, setQueryError] = useState(null);
  const [loadError, setLoadError] = useState(null);

  useEffect(() => {
    loadTransactions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminView, wallet?.id, selectedWalletId]);

  // Carteiras do utilizador para o filtro (apenas na página de histórico geral)
  useEffect(() => {
    if (adminView || wallet) return;
    authRequest('/api/wallets')
      .then((data) => setWallets(data || []))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Repõe a primeira página ao mudar filtros, pesquisa ou carteira
  useEffect(() => {
    setPage(1);
  }, [filter, typeFilter, searchTerm, selectedWalletId]);

  const loadTransactions = async (silent = false) => {
    try {
      if (!silent) {
        setLoading(true);
        setLoadError(null);
      }
      const effectiveWalletId = wallet?.id || selectedWalletId;
      const endpoint = adminView
        ? '/api/admin/transactions'
        : effectiveWalletId
          ? `/api/transactions?walletId=${encodeURIComponent(effectiveWalletId)}`
          : '/api/transactions';
      const data = await authRequest(endpoint);
      setTransactions(data);
      setSelectedTransaction((current) =>
        current ? data.find((tx) => tx.id === current.id) || current : null
      );
    } catch (err) {
      console.error(err);
      if (!silent) {
        setLoadError(err.message || 'Não foi possível carregar o histórico de transações.');
        notify({
          type: 'error',
          title: 'Erro ao carregar transações',
          message: err.message || 'Não foi possível carregar o histórico de transações.'
        });
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  // Sincronização automática a cada 20 segundos, sem recarregar a página.
  // Filtro, pesquisa e transação selecionada são preservados.
  useAutoRefresh(() => loadTransactions(true));

  const reverseTransaction = async (tx) => {
    if (!(await confirm({
      title: 'Confirmar estorno',
      message: reversalConfirmMessage(tx),
      details: <ReversalConfirmation transaction={tx} />,
      confirmLabel: 'Confirmar estorno'
    }))) return;
    try {
      setReversingId(tx.id);
      const endpoint = adminView
        ? `/api/admin/transactions/${tx.id}/reverse`
        : `/api/transactions/${tx.id}/reverse`;
      const result = await authRequest(endpoint, { method: 'POST' });
      notify(reversalResultNotification(result));
      await loadTransactions();
    } catch (err) {
      notify({
        type: 'error',
        title: 'Estorno não realizado',
        message: err.message || 'Não foi possível estornar a transação.'
      });
      await loadTransactions();
    } finally {
      setReversingId(null);
    }
  };

  const queryTransactionStatus = async (tx) => {
    try {
      setQueryingStatusId(tx.id);
      setQueryError(null);
      setQueryResult(null);
      const endpoint = adminView
        ? `/api/admin/transactions/${tx.id}/status`
        : `/api/transactions/${tx.id}/status`;
      const result = await authRequest(endpoint);
      setQueryResult(result);
      setTransactions((current) =>
        current.map((transaction) =>
          transaction.id === tx.id ? { ...transaction, status: result.status } : transaction
        )
      );
      setSelectedTransaction((current) =>
        current?.id === tx.id ? { ...current, status: result.status } : current
      );
      notify(transactionStatusNotification(result));
      await loadTransactions();
    } catch (err) {
      setQueryError(
        err.message || 'Não foi possível consultar o estado. Tente novamente mais tarde.'
      );
      notify({
        type: 'error',
        title: 'Não foi possível consultar o estado',
        message: err.message || 'Tente novamente mais tarde.'
      });
    } finally {
      setQueryingStatusId(null);
    }
  };

  const getStatusBadge = (status) => {
    const statusConfig = {
      reversed: {
        label: 'Estornada',
        className: 'bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-400',
        icon: (
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" />
          </svg>
        )
      },
      success: {
        label: 'Sucesso',
        className: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400',
        icon: (
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
          </svg>
        )
      },
      pending: {
        label: 'Pendente',
        className: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400',
        icon: (
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        )
      },
      failed: {
        label: 'Falhou',
        className: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400',
        icon: (
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        )
      },
      processing: {
        label: 'Processando',
        className: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400',
        icon: (
          <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
        )
      }
    };

    const config = statusConfig[status] || statusConfig.pending;
    return (
      <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${config.className}`}>
        {config.icon}
        {config.label}
      </span>
    );
  };

  // O servidor identifica entradas/levantamentos por paymentMode (C2B/B2C) e estornos por type
  const getTransactionKind = (tx) => {
    if (tx?.type === 'reversal') return 'reversal';
    if (tx?.paymentMode === 'C2B' || tx?.type === 'c2b') return 'c2b';
    if (tx?.paymentMode === 'B2C' || tx?.type === 'withdrawal') return 'withdrawal';
    return tx?.type;
  };

  const getTransactionType = (tx) => {
    const type = getTransactionKind(tx);
    const typeMap = {
      c2b: { label: 'C2B', icon: '⬅️', className: 'text-green-600 dark:text-green-400' },
      withdrawal: { label: 'Levantamento', icon: '➡️', className: 'text-red-600 dark:text-red-400' },
      reversal: { label: 'Estorno', icon: '↩️', className: 'text-purple-600 dark:text-purple-400' }
    };

    const config = typeMap[type] || {
      label: type?.toString().toUpperCase() || 'Desconhecido',
      className: 'text-slate-600'
    };
    return (
      <div className="flex items-center gap-2">
        {config.icon ? <span className="text-lg">{config.icon}</span> : null}
        <span className={`text-sm font-medium ${config.className}`}>{config.label}</span>
      </div>
    );
  };

  const filteredTransactions = transactions.filter((tx) => {
    const matchesStatus = filter === 'all' || tx.status === filter;
    const matchesType = typeFilter === 'all' || getTransactionKind(tx) === typeFilter;
    const matchesSearch =
      searchTerm === '' ||
      tx.id.toString().includes(searchTerm) ||
      tx.walletCode?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      tx.description?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      tx.reference?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      tx.phone?.toString().includes(searchTerm.trim());
    return matchesStatus && matchesType && matchesSearch;
  });

  // Ordena sempre por data (mais recente primeiro) e pagina 25 elementos por página
  const PAGE_SIZE = 25;
  const sortedTransactions = [...filteredTransactions].sort(
    (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
  );
  const totalPages = Math.max(1, Math.ceil(sortedTransactions.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paginatedTransactions = sortedTransactions.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  );
  const pageStart = sortedTransactions.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;
  const pageEnd = Math.min(currentPage * PAGE_SIZE, sortedTransactions.length);

  const sumAmount = (list) => list.reduce((sum, tx) => sum + Number(tx.amount || 0), 0);
  const ofKind = (kind) => transactions.filter((tx) => getTransactionKind(tx) === kind);
  // Uma transação estornada foi concluída com sucesso antes do estorno
  const isCompleted = (tx) => tx.status === 'success' || tx.status === 'reversed';
  const c2bTransactions = ofKind('c2b');
  const withdrawalTransactions = ofKind('withdrawal');
  const reversalTransactions = ofKind('reversal');

  const stats = {
    total: transactions.length,
    success: transactions.filter((tx) => tx.status === 'success').length,
    pending: transactions.filter((tx) => tx.status === 'pending').length,
    failed: transactions.filter((tx) => tx.status === 'failed').length,
    totalAmount: sumAmount(transactions.filter((tx) => tx.status === 'success')),
    c2b: c2bTransactions.length,
    c2bAmount: sumAmount(c2bTransactions.filter(isCompleted)),
    withdrawal: withdrawalTransactions.length,
    withdrawalAmount: sumAmount(withdrawalTransactions.filter(isCompleted)),
    reversal: reversalTransactions.length,
    reversalAmount: sumAmount(reversalTransactions.filter((tx) => tx.status === 'success'))
  };

  const formatCurrency = (amount) => {
    return Number(amount).toLocaleString('pt-PT', {
      style: 'currency',
      currency: 'MZN',
      minimumFractionDigits: 2
    });
  };

  const renderTypeLogo = (imageUrl, provider) => {
    if (imageUrl) {
      return (
        <img
          src={imageUrl}
          alt={provider || 'Tipo de carteira'}
          className="h-8 w-8 rounded-xl object-contain"
        />
      );
    }

    return (
      <div className="flex h-8 w-8 items-center justify-center rounded-2xl bg-slate-100 text-slate-600 dark:bg-slate-900 dark:text-slate-300">
        {provider?.slice(0, 2) || 'CT'}
      </div>
    );
  };

  const formatDate = (date) => {
    if (!date) return 'N/A';
    return new Date(date).toLocaleString('pt-PT', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  };

  const hasActiveFilters = filter !== 'all' || typeFilter !== 'all' || selectedWalletId;

  const clearFilters = () => {
    setFilter('all');
    setTypeFilter('all');
    setSelectedWalletId('');
  };

  if (selectedTransaction) {
    return (
      <TransactionDetails
        transaction={selectedTransaction}
        queryResult={queryResult}
        queryError={queryError}
        querying={queryingStatusId === selectedTransaction.id}
        reversing={reversingId === selectedTransaction.id}
        onQuery={queryTransactionStatus}
        onReverse={reverseTransaction}
        onBack={() => setSelectedTransaction(null)}
      />
    );
  }

  if (loadError) {
    return (
      <div
        role="alert"
        className="rounded-2xl border border-rose-200 p-4 text-sm text-rose-700 dark:text-rose-300"
      >
        <p>{loadError}</p>
        <button type="button" onClick={() => loadTransactions()} className="mt-2 underline">
          Tentar novamente
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-[10px] font-semibold uppercase tracking-[0.32em] text-brand-600">
          Historico de Transações
        </p>
      </div>

      {/* Cards de Estatísticas */}
      {/* Mini Dashboard */}
<div className="space-y-4">
  {/* Linha 1: Resumo geral */}
  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
    {/* Total de Transações */}
    <div className="group relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:shadow-md dark:border-slate-700 dark:bg-slate-800">
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Total Transações
          </p>
          <p className="mt-2 text-3xl font-bold text-slate-900 dark:text-white">
            {stats.total}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {formatCurrency(stats.totalAmount)} processado
          </p>
        </div>
        <div className="rounded-xl bg-indigo-100 p-2.5 dark:bg-indigo-900/30">
          <svg className="h-5 w-5 text-indigo-600 dark:text-indigo-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
          </svg>
        </div>
      </div>
      <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
        <div className="h-full w-full rounded-full bg-indigo-500" />
      </div>
    </div>

    {/* Sucesso */}
    <div className="group relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:shadow-md dark:border-slate-700 dark:bg-slate-800">
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Sucesso
          </p>
          <p className="mt-2 text-3xl font-bold text-green-600 dark:text-green-400">
            {stats.success}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {stats.total > 0 ? Math.round((stats.success / stats.total) * 100) : 0}% do total
          </p>
        </div>
        <div className="rounded-xl bg-green-100 p-2.5 dark:bg-green-900/30">
          <svg className="h-5 w-5 text-green-600 dark:text-green-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        </div>
      </div>
      <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
        <div
          className="h-full rounded-full bg-green-500 transition-all"
          style={{ width: `${stats.total > 0 ? (stats.success / stats.total) * 100 : 0}%` }}
        />
      </div>
    </div>

    {/* Falha */}
    <div className="group relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:shadow-md dark:border-slate-700 dark:bg-slate-800">
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Falha
          </p>
          <p className="mt-2 text-3xl font-bold text-red-600 dark:text-red-400">
            {stats.failed}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {stats.total > 0 ? Math.round((stats.failed / stats.total) * 100) : 0}% do total
          </p>
        </div>
        <div className="rounded-xl bg-red-100 p-2.5 dark:bg-red-900/30">
          <svg className="h-5 w-5 text-red-600 dark:text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </div>
      </div>
      <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
        <div
          className="h-full rounded-full bg-red-500 transition-all"
          style={{ width: `${stats.total > 0 ? (stats.failed / stats.total) * 100 : 0}%` }}
        />
      </div>
    </div>

    {/* Pendentes */}
    <div className="group relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:shadow-md dark:border-slate-700 dark:bg-slate-800">
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Pendentes
          </p>
          <p className="mt-2 text-3xl font-bold text-yellow-600 dark:text-yellow-400">
            {stats.pending}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {stats.total > 0 ? Math.round((stats.pending / stats.total) * 100) : 0}% do total
          </p>
        </div>
        <div className="rounded-xl bg-yellow-100 p-2.5 dark:bg-yellow-900/30">
          <svg className="h-5 w-5 text-yellow-600 dark:text-yellow-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        </div>
      </div>
      <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
        <div
          className="h-full rounded-full bg-yellow-500 transition-all"
          style={{ width: `${stats.total > 0 ? (stats.pending / stats.total) * 100 : 0}%` }}
        />
      </div>
    </div>
  </div>

  {/* Linha 2: Indicadores por tipo de transação */}
  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
    {/* C2B */}
    <div className="relative overflow-hidden rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white p-5 shadow-sm dark:border-emerald-900/50 dark:from-emerald-900/20 dark:to-slate-800">
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-lg">⬅️</span>
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              C2B (Entradas)
            </p>
          </div>
          <p className="mt-2 text-3xl font-bold text-emerald-700 dark:text-emerald-300">
            {stats.c2b}
          </p>
          <p className="mt-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
            {formatCurrency(stats.c2bAmount)}
          </p>
        </div>
        <div className="rounded-full bg-emerald-100 p-3 dark:bg-emerald-900/40">
          <svg className="h-6 w-6 text-emerald-600 dark:text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 11l5-5m0 0l5 5m-5-5v12" />
          </svg>
        </div>
      </div>
    </div>

    {/* Levantamentos */}
    <div className="relative overflow-hidden rounded-2xl border border-rose-200 bg-gradient-to-br from-rose-50 to-white p-5 shadow-sm dark:border-rose-900/50 dark:from-rose-900/20 dark:to-slate-800">
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-lg">➡️</span>
            <p className="text-xs font-semibold uppercase tracking-wider text-rose-700 dark:text-rose-400">
              Levantamentos
            </p>
          </div>
          <p className="mt-2 text-3xl font-bold text-rose-700 dark:text-rose-300">
            {stats.withdrawal}
          </p>
          <p className="mt-1 text-xs font-medium text-rose-600 dark:text-rose-400">
            {formatCurrency(stats.withdrawalAmount)}
          </p>
        </div>
        <div className="rounded-full bg-rose-100 p-3 dark:bg-rose-900/40">
          <svg className="h-6 w-6 text-rose-600 dark:text-rose-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 13l-5 5m0 0l-5-5m5 5V6" />
          </svg>
        </div>
      </div>
    </div>

    {/* Estornos */}
    <div className="relative overflow-hidden rounded-2xl border border-purple-200 bg-gradient-to-br from-purple-50 to-white p-5 shadow-sm dark:border-purple-900/50 dark:from-purple-900/20 dark:to-slate-800">
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-lg">↩️</span>
            <p className="text-xs font-semibold uppercase tracking-wider text-purple-700 dark:text-purple-400">
              Estornos
            </p>
          </div>
          <p className="mt-2 text-3xl font-bold text-purple-700 dark:text-purple-300">
            {stats.reversal}
          </p>
          <p className="mt-1 text-xs font-medium text-purple-600 dark:text-purple-400">
            {formatCurrency(stats.reversalAmount)}
          </p>
        </div>
        <div className="rounded-full bg-purple-100 p-3 dark:bg-purple-900/40">
          <svg className="h-6 w-6 text-purple-600 dark:text-purple-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" />
          </svg>
        </div>
      </div>
    </div>
  </div>
</div>

      {/* Filtros e Busca */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2">
          {/* Combobox: Status */}
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300"
            aria-label="Filtrar por estado"
          >
            <option value="all">Todos os estados</option>
            <option value="success">Sucesso</option>
            <option value="pending">Pendente</option>
            <option value="processing">Processando</option>
            <option value="failed">Falhou</option>
            <option value="reversed">Estornada</option>
          </select>

          {/* Combobox: Tipo de transação */}
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300"
            aria-label="Filtrar por tipo"
          >
            <option value="all">Todos os tipos</option>
            <option value="c2b">C2B</option>  
            <option value="withdrawal">Levantamento</option>
            <option value="reversal">Estorno</option>
          </select>

          {/* Combobox: Carteira (apenas no histórico geral do cliente) */}
          {!adminView && !wallet && (
            <select
              value={selectedWalletId}
              onChange={(e) => setSelectedWalletId(e.target.value)}
              className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300"
              aria-label="Filtrar por carteira"
            >
              <option value="">Todas as carteiras</option>
              {wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.walletName || w.walletCode} ({w.walletCode})
                </option>
              ))}
            </select>
          )}

          {/* Reset rápido dos filtros */}
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="rounded-full bg-slate-100 px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              Limpar filtros
            </button>
          )}
        </div>

        <div className="relative">
          <svg
            className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
          <input
            type="text"
            placeholder="Pesquisar por referência, telefone, carteira ou ID..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full rounded-xl border border-slate-300 py-2 pl-10 pr-4 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-slate-600 dark:bg-slate-800 dark:text-white sm:w-80"
          />
        </div>
      </div>

      {/* Tabela de Transações */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-800">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-700">
            <thead className="bg-slate-50 dark:bg-slate-900">
              <tr>
                <th scope="col" className="px-6 py-4 text-left text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  ID
                </th>
                <th scope="col" className="px-6 py-4 text-left text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Carteira
                </th>
                <th scope="col" className="px-6 py-4 text-left text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Tipo
                </th>
                <th scope="col" className="px-6 py-4 text-left text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Montante
                </th>
                <th scope="col" className="px-6 py-4 text-left text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Status
                </th>
                <th scope="col" className="px-6 py-4 text-left text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Data
                </th>
                <th scope="col" className="relative px-6 py-4">
                  <span className="sr-only">Detalhes</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white dark:divide-slate-700 dark:bg-slate-800">
              {loading ? (
                <tr>
                  <td colSpan="7" className="px-6 py-12 text-center">
                    <div className="flex justify-center">
                      <div className="h-8 w-8 animate-spin rounded-full border-4 border-brand-600 border-t-transparent"></div>
                    </div>
                    <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                      A carregar transações...
                    </p>
                  </td>
                </tr>
              ) : filteredTransactions.length === 0 ? (
                <tr>
                  <td colSpan="7" className="px-6 py-12 text-center">
                    <svg className="mx-auto h-12 w-12 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                    </svg>
                    <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                      Nenhuma transação encontrada
                    </p>
                    {(searchTerm || hasActiveFilters) && (
                      <button
                        onClick={() => {
                          setSearchTerm('');
                          clearFilters();
                        }}
                        className="mt-4 text-sm text-brand-600 hover:text-brand-700 dark:text-brand-400"
                      >
                        Limpar busca e filtros
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                paginatedTransactions.map((tx) => (
                  <tr
                    key={tx.id}
                    className="cursor-pointer transition hover:bg-slate-50 dark:hover:bg-slate-700/50"
                    onClick={() => {
                      setSelectedTransaction(tx);
                      setQueryResult(null);
                      setQueryError(null);
                    }}
                  >
                    <td className="whitespace-nowrap px-6 py-4">
                      <div className="text-sm font-medium text-slate-900 dark:text-white">
                        #{tx.id}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-6 py-4 text-sm text-slate-600 dark:text-slate-400">
                      <div className="flex items-center gap-2">
                        {renderTypeLogo(
                          getWalletTypeLogo({
                            imageUrl: tx.walletTypeImageUrl || tx.wallet?.WalletType?.imageUrl,
                            code: tx.walletTypeCode || tx.wallet?.WalletType?.code
                          }),
                          tx.walletTypeName || tx.wallet?.WalletType?.name
                        )}
                        <span>
                          {wallet?.walletCode || tx.walletCode || tx.wallet?.code || 'N/A'}
                        </span>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-6 py-4">
                      {getTransactionType(tx)}
                    </td>
                    <td className="whitespace-nowrap px-6 py-4">
                      <div className="text-sm font-semibold text-slate-900 dark:text-white">
                        {formatCurrency(tx.amount)}
                      </div>
                      {tx.fee > 0 && (
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          Taxa: {formatCurrency(tx.fee)}
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-6 py-4">
                      {getStatusBadge(tx.status)}
                    </td>
                    <td className="whitespace-nowrap px-6 py-4 text-sm text-slate-600 dark:text-slate-400">
                      {formatDate(tx.createdAt)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Paginação: 25 transações por página */}
        {sortedTransactions.length > 0 && (
          <div className="flex flex-col gap-2 border-t border-slate-200 px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-700">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              A mostrar {pageStart}–{pageEnd} de {sortedTransactions.length} transações
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Anterior
              </button>
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Página {currentPage} de {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Seguinte
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default Transactions;