import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { isOperator } from '../../helpers/roles';
import { useAutoRefresh } from '../../helpers/useAutoRefresh';
import {
  ACTIVITY_CATEGORIES,
  TONE_DOTS,
  describeActivity,
  deviceLabel,
  formatDateTime,
  timeAgo
} from '../../helpers/activity';

const PAGE_SIZE = 25;

const inputClass =
  'w-full rounded-xl border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-900 outline-none transition focus:border-gray-700 focus:ring-2 focus:ring-gray-700/20 dark:border-slate-600 dark:bg-slate-900 dark:text-white';

function roleChip(role) {
  if (role === 'admin') return { label: 'Admin', className: 'bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300' };
  if (role === 'operator' || role === 'support') return { label: 'Operador', className: 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300' };
  return { label: 'Cliente', className: 'bg-gray-100 text-gray-600 dark:bg-slate-700 dark:text-slate-300' };
}

function AdminActivity() {
  const { authRequest, user: currentUser } = useAuth();
  const operator = isOperator(currentUser);
  const [searchParams, setSearchParams] = useSearchParams();
  const [data, setData] = useState({ items: [], total: 0, page: 1, pages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchInput, setSearchInput] = useState(searchParams.get('search') || '');

  const filters = useMemo(() => ({
    userId: searchParams.get('userId') || '',
    userName: searchParams.get('userName') || '',
    search: searchParams.get('search') || '',
    category: searchParams.get('category') || '',
    scope: operator ? 'clients' : searchParams.get('scope') || 'clients',
    from: searchParams.get('from') || '',
    to: searchParams.get('to') || '',
    page: Number(searchParams.get('page')) || 1
  }), [searchParams, operator]);

  const updateFilters = (changes) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(changes).forEach(([key, value]) => {
      if (value === '' || value === null || value === undefined) next.delete(key);
      else next.set(key, String(value));
    });
    if (!('page' in changes)) next.delete('page');
    setSearchParams(next, { replace: true });
  };

  const load = useCallback(async (silent = false) => {
    const query = new URLSearchParams({ page: String(filters.page), limit: String(PAGE_SIZE) });
    ['userId', 'search', 'category', 'scope', 'from', 'to'].forEach((key) => {
      if (filters[key] && !(key === 'scope' && filters[key] === 'all')) query.set(key, filters[key]);
    });
    try {
      if (!silent) setLoading(true);
      setError('');
      setData(await authRequest(`/api/admin/activity?${query}`));
    } catch (err) {
      if (!silent) setError(err.message || 'Não foi possível carregar a atividade.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [authRequest, filters]);

  useEffect(() => {
    load();
  }, [load]);

  // Na primeira página a lista atualiza sozinha para acompanhar a atividade em tempo real
  useAutoRefresh(() => (filters.page === 1 ? load(true) : undefined), 15000);

  useEffect(() => {
    const handle = setTimeout(() => {
      if (searchInput !== filters.search) updateFilters({ search: searchInput.trim() });
    }, 400);
    return () => clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);

  const hasFilters = filters.userId || filters.search || filters.category || filters.from || filters.to;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white sm:text-3xl">Atividade na plataforma</h1>
          <p className="mt-1 text-sm text-gray-500 dark:text-slate-400">
            Tudo o que {operator ? 'os clientes fazem' : 'clientes e equipa fazem'}: sessões, operações, páginas visitadas e tentativas de acesso falhadas.
          </p>
        </div>
        <button
          type="button"
          onClick={() => load()}
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
          Atualizar
        </button>
      </div>

      {/* Filtros */}
      <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="lg:col-span-2">
            <label htmlFor="activity-search" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-gray-500">Utilizador</label>
            <input
              id="activity-search"
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Nome ou email"
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="activity-category" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-gray-500">Tipo</label>
            <select
              id="activity-category"
              value={filters.category}
              onChange={(event) => updateFilters({ category: event.target.value })}
              className={inputClass}
            >
              {ACTIVITY_CATEGORIES.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="activity-from" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-gray-500">De</label>
            <input id="activity-from" type="date" value={filters.from} onChange={(event) => updateFilters({ from: event.target.value })} className={inputClass} />
          </div>
          <div>
            <label htmlFor="activity-to" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-gray-500">Até</label>
            <input id="activity-to" type="date" value={filters.to} onChange={(event) => updateFilters({ to: event.target.value })} className={inputClass} />
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          {!operator && (
            <div className="inline-flex rounded-xl bg-gray-100 p-1 dark:bg-slate-900" role="group" aria-label="Quem">
              {[['clients', 'Clientes'], ['staff', 'Equipa'], ['all', 'Todos']].map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => updateFilters({ scope: value })}
                  aria-pressed={filters.scope === value}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    filters.scope === value ? 'bg-white text-gray-900 shadow-sm dark:bg-slate-700 dark:text-white' : 'text-gray-500 hover:text-gray-800 dark:text-slate-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          {filters.userId && (
            <span className="inline-flex items-center gap-2 rounded-full bg-gray-800 px-3 py-1.5 text-xs font-semibold text-white">
              {filters.userName || `Utilizador #${filters.userId}`}
              <button type="button" onClick={() => updateFilters({ userId: '', userName: '' })} aria-label="Remover filtro de utilizador" className="opacity-70 hover:opacity-100">✕</button>
            </span>
          )}
          {hasFilters && (
            <button
              type="button"
              onClick={() => { setSearchInput(''); setSearchParams(new URLSearchParams(filters.scope !== 'clients' ? { scope: filters.scope } : {}), { replace: true }); }}
              className="text-xs font-semibold text-gray-500 underline-offset-2 hover:text-gray-800 hover:underline dark:text-slate-400"
            >
              Limpar filtros
            </button>
          )}
          <span className="ml-auto text-xs text-gray-500 dark:text-slate-400">
            {data.total.toLocaleString('pt-PT')} {data.total === 1 ? 'registo' : 'registos'}
          </span>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      {/* Lista */}
      <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-800">
        {loading ? (
          <div className="py-16 text-center text-sm text-gray-500">A carregar atividade...</div>
        ) : data.items.length === 0 ? (
          <div className="py-16 text-center">
            <p className="text-sm font-semibold text-gray-700 dark:text-slate-200">Sem atividade para mostrar</p>
            <p className="mt-1 text-xs text-gray-500">Ajuste os filtros ou escolha outro período.</p>
          </div>
        ) : (
          <ul className="divide-y divide-gray-100 dark:divide-slate-700">
            {data.items.map((entry) => {
              const info = describeActivity(entry);
              const chip = roleChip(entry.user?.role);
              const device = deviceLabel(entry.userAgent);
              return (
                <li key={entry.id} className={`flex gap-3 px-4 py-3 sm:px-5 ${info.failed ? 'bg-red-50/50 dark:bg-red-950/20' : ''}`}>
                  <span className={`mt-1.5 h-2.5 w-2.5 flex-none rounded-full ${TONE_DOTS[info.tone] || TONE_DOTS.slate}`} aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      {entry.user ? (
                        <button
                          type="button"
                          onClick={() => updateFilters({ userId: entry.user.id, userName: entry.user.name })}
                          className="truncate text-sm font-semibold text-gray-900 hover:underline dark:text-white"
                          title="Ver só a atividade deste utilizador"
                        >
                          {entry.user.name}
                        </button>
                      ) : (
                        <span className="text-sm font-semibold text-gray-500">Utilizador #{entry.userId}</span>
                      )}
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${chip.className}`}>{chip.label}</span>
                      <span className="text-sm text-gray-700 dark:text-slate-300">{info.title}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-gray-500 dark:text-slate-400">
                      {info.detail && <span className={info.failed ? 'font-medium text-red-600' : ''}>{info.detail}</span>}
                      {entry.user?.email && <span className="hidden sm:inline">{entry.user.email}</span>}
                      {entry.ip && <span>IP {entry.ip}</span>}
                      {device && <span>{device}</span>}
                    </div>
                  </div>
                  <time
                    dateTime={entry.createdAt}
                    title={formatDateTime(entry.createdAt)}
                    className="flex-none whitespace-nowrap text-xs text-gray-500 dark:text-slate-400"
                  >
                    {timeAgo(entry.createdAt)}
                  </time>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {data.pages > 1 && (
        <nav className="flex items-center justify-between gap-3" aria-label="Paginação">
          <button
            type="button"
            disabled={filters.page <= 1}
            onClick={() => updateFilters({ page: filters.page - 1 })}
            className="rounded-xl border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
          >
            ← Anterior
          </button>
          <span className="text-sm text-gray-500">Página {data.page} de {data.pages}</span>
          <button
            type="button"
            disabled={filters.page >= data.pages}
            onClick={() => updateFilters({ page: filters.page + 1 })}
            className="rounded-xl border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
          >
            Seguinte →
          </button>
        </nav>
      )}
    </div>
  );
}

export default AdminActivity;
