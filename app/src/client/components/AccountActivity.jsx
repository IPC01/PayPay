import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { TONE_DOTS, describeActivity, deviceLabel, formatDateTime, timeAgo } from '../../helpers/activity';

// Histórico da própria conta: sessões, tentativas de acesso falhadas e operações feitas.
// compact: versão curta para o dashboard, com ligação para o perfil.
function AccountActivity({ compact = false, limit = compact ? 5 : 15 }) {
  const { authRequest } = useAuth();
  const [items, setItems] = useState([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [failedLogins, setFailedLogins] = useState(0);
  const [onlySecurity, setOnlySecurity] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async (nextPage = 1) => {
    try {
      setLoading(true);
      setError('');
      const query = new URLSearchParams({ page: String(nextPage), limit: String(limit) });
      if (onlySecurity) query.set('category', 'security');
      const data = await authRequest(`/api/auth/activity?${query}`);
      setItems((current) => (nextPage === 1 ? data.items : [...current, ...data.items]));
      setPage(data.page);
      setPages(data.pages);
      setFailedLogins(data.failedLogins30d || 0);
    } catch (err) {
      setError(err.message || 'Não foi possível carregar a atividade.');
    } finally {
      setLoading(false);
    }
  }, [authRequest, limit, onlySecurity]);

  useEffect(() => {
    load(1);
  }, [load]);

  // Vindo do dashboard (#atividade), desloca a página até esta secção
  useEffect(() => {
    if (compact || window.location.hash !== '#atividade') return;
    const timer = window.setTimeout(() => {
      document.getElementById('atividade')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 150);
    return () => window.clearTimeout(timer);
  }, [compact]);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-800" aria-labelledby="account-activity-title">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="account-activity-title" className="text-base font-semibold text-slate-900 dark:text-white">
            {compact ? 'Atividade recente' : 'Atividade e segurança da conta'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {compact ? 'As últimas ações na sua conta' : 'Inícios de sessão, tentativas falhadas e operações feitas com a sua conta.'}
          </p>
        </div>
        {compact ? (
          <Link to="/client/profile#atividade" className="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white">
            Ver tudo →
          </Link>
        ) : (
          <div className="inline-flex rounded-xl bg-slate-100 p-1 dark:bg-slate-900" role="group" aria-label="Filtrar atividade">
            {[[false, 'Tudo'], [true, 'Só sessões']].map(([value, label]) => (
              <button
                key={label}
                type="button"
                aria-pressed={onlySecurity === value}
                onClick={() => setOnlySecurity(value)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  onlySecurity === value ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white' : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {failedLogins > 0 && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
          <strong>{failedLogins} {failedLogins === 1 ? 'tentativa de acesso falhada' : 'tentativas de acesso falhadas'}</strong> nos últimos 30 dias.
          {' '}Se não foi você, altere a sua senha e contacte o suporte.
        </div>
      )}

      {error ? (
        <p className="py-6 text-center text-sm text-red-600">{error}</p>
      ) : loading && items.length === 0 ? (
        <p className="py-6 text-center text-sm text-slate-500">A carregar...</p>
      ) : items.length === 0 ? (
        <p className="py-6 text-center text-sm text-slate-500">Ainda não há atividade registada.</p>
      ) : (
        <ol>
          {items.map((entry, index) => {
            const info = describeActivity(entry);
            const device = deviceLabel(entry.userAgent);
            return (
              <li key={entry.id} className="relative flex gap-3 pb-3.5">
                {index < items.length - 1 && (
                  <span className="absolute left-[4px] top-3 h-full w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />
                )}
                <span className={`relative mt-1.5 h-2.5 w-2.5 flex-none rounded-full ${TONE_DOTS[info.tone] || TONE_DOTS.slate}`} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className={`text-sm ${info.failed ? 'font-medium text-red-700 dark:text-red-400' : 'text-slate-800 dark:text-slate-200'}`}>
                    {info.title}
                    {info.detail && !String(info.detail).startsWith('/') && (
                      <span className="font-normal text-slate-500"> · {info.detail}</span>
                    )}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    <time dateTime={entry.createdAt} title={formatDateTime(entry.createdAt)}>{timeAgo(entry.createdAt)}</time>
                    {!compact && [entry.ip && ` · IP ${entry.ip}`, device && ` · ${device}`].filter(Boolean).join('')}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {!compact && page < pages && (
        <button
          type="button"
          disabled={loading}
          onClick={() => load(page + 1)}
          className="mt-1 w-full rounded-xl border border-slate-200 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-700"
        >
          {loading ? 'A carregar...' : 'Mostrar mais'}
        </button>
      )}
    </section>
  );
}

export default AccountActivity;
