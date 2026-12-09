import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useNotification } from '../../contexts/NotificationContext';
import { assetUrl } from '../../services/api';
import { isAdmin, isOperator, managementPath, roleLabel } from '../../helpers/roles';
import { useAutoRefresh } from '../../helpers/useAutoRefresh';
import {
  APPROVAL_STATUS,
  TONE_DOTS,
  describeActivity,
  deviceLabel,
  formatDateTime,
  timeAgo
} from '../../helpers/activity';

function formatCurrency(value) {
  return Number(value || 0).toLocaleString('pt-PT', {
    style: 'currency',
    currency: 'MZN'
  });
}

const EMPTY_FORM = { name: '', email: '', password: '', roleName: 'user' };

const KYC_STATUS = {
  APPROVED: { label: 'KYC aprovado', className: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  PENDING: { label: 'KYC em revisão', className: 'bg-amber-50 text-amber-700 ring-amber-200' },
  REJECTED: { label: 'KYC rejeitado', className: 'bg-red-50 text-red-700 ring-red-200' },
  DRAFT: { label: 'KYC incompleto', className: 'bg-gray-50 text-gray-600 ring-gray-200' }
};

const TX_STATUS = {
  success: 'bg-emerald-100 text-emerald-700',
  pending: 'bg-amber-100 text-amber-700',
  failed: 'bg-red-100 text-red-700',
  reversed: 'bg-violet-100 text-violet-700'
};

const inputClass =
  'w-full rounded-xl border border-gray-300 bg-white px-4 py-3 text-sm text-gray-900 outline-none transition-all duration-200 focus:border-gray-700 focus:ring-2 focus:ring-gray-700/20';

function approvalOf(user) {
  return user?.approvalStatus || 'approved';
}

function kycOf(user) {
  const list = user?.Kycs || [];
  if (!list.length) return null;
  return list.find((kyc) => kyc.status === 'APPROVED') || list.find((kyc) => kyc.status === 'PENDING') || list[0];
}

function initials(name) {
  return String(name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');
}

function Avatar({ user, size = 'h-9 w-9 text-xs' }) {
  if (user?.profilePhotoUrl) {
    return <img src={assetUrl(user.profilePhotoUrl)} alt="" className={`${size} flex-none rounded-full object-cover`} />;
  }
  return (
    <span className={`${size} flex flex-none items-center justify-center rounded-full bg-gray-800 font-bold text-white`} aria-hidden="true">
      {initials(user?.name)}
    </span>
  );
}

function StatusPills({ user }) {
  const approval = APPROVAL_STATUS[approvalOf(user)];
  return (
    <div className="flex flex-wrap gap-1.5">
      {approvalOf(user) !== 'approved' && (
        <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${approval.className}`}>{approval.label}</span>
      )}
      <span
        className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${
          user.isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'
        }`}
      >
        {user.isActive ? 'Ativo' : 'Bloqueado'}
      </span>
    </div>
  );
}

// Janela para indicar o motivo da rejeição (enviado ao cliente por email)
function RejectDialog({ user, onCancel, onConfirm, loading }) {
  const dialogRef = useRef(null);
  const [note, setNote] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      onCancel={(event) => { event.preventDefault(); onCancel(); }}
      className="w-[min(92vw,28rem)] rounded-2xl p-0 shadow-2xl backdrop:bg-gray-900/50"
      aria-labelledby="reject-title"
    >
      <form
        onSubmit={(event) => { event.preventDefault(); if (note.trim()) onConfirm(note.trim()); }}
        className="space-y-4 p-6"
      >
        <div>
          <h2 id="reject-title" className="text-lg font-bold text-gray-900">Rejeitar o registo de {user.name}</h2>
          <p className="mt-1 text-sm text-gray-500">
            O cliente não poderá aceder à plataforma. O motivo é enviado por email para {user.email}.
          </p>
        </div>
        <div>
          <label htmlFor="reject-note" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-gray-500">Motivo</label>
          <textarea
            id="reject-note"
            required
            rows={4}
            maxLength={1000}
            autoFocus
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Ex.: os dados indicados não correspondem aos documentos."
            className={inputClass}
          />
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onCancel} className="rounded-xl border border-gray-300 px-5 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50">
            Cancelar
          </button>
          <button
            type="submit"
            disabled={loading || !note.trim()}
            className="rounded-xl bg-red-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? 'A rejeitar...' : 'Rejeitar registo'}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function AdminUsers() {
  const { authRequest, user: currentUser } = useAuth();
  const { notify } = useNotification();
  const canCreate = isAdmin(currentUser);
  const operator = isOperator(currentUser);
  const [searchParams, setSearchParams] = useSearchParams();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(null);
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortOrder, setSortOrder] = useState('desc');
  const [detailLoading, setDetailLoading] = useState(false);
  const [selectedUserDetail, setSelectedUserDetail] = useState(null);
  const [showDetail, setShowDetail] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [createForm, setCreateForm] = useState(EMPTY_FORM);
  const [createLoading, setCreateLoading] = useState(false);
  const [createError, setCreateError] = useState('');
  const [rejecting, setRejecting] = useState(null);

  const statusFilter = searchParams.get('status') || (searchParams.get('pending') ? 'pending' : 'all');
  const setStatusFilter = (value) => {
    const next = new URLSearchParams(searchParams);
    if (value === 'all') next.delete('status');
    else next.set('status', value);
    next.delete('pending');
    setSearchParams(next, { replace: true });
  };

  const counts = useMemo(() => ({
    all: users.length,
    pending: users.filter((user) => approvalOf(user) === 'pending').length,
    approved: users.filter((user) => approvalOf(user) === 'approved' && user.isActive).length,
    rejected: users.filter((user) => approvalOf(user) === 'rejected').length,
    blocked: users.filter((user) => !user.isActive).length
  }), [users]);

  const filteredUsers = useMemo(() => {
    const query = search.trim().toLowerCase();
    return users
      .filter((user) => {
        if (statusFilter === 'pending') return approvalOf(user) === 'pending';
        if (statusFilter === 'approved') return approvalOf(user) === 'approved' && user.isActive;
        if (statusFilter === 'rejected') return approvalOf(user) === 'rejected';
        if (statusFilter === 'blocked') return !user.isActive;
        return true;
      })
      .filter((user) => {
        const fields = [
          user.name || '',
          user.email || '',
          user.Role?.name || '',
          roleLabel(user),
          user.isActive ? 'ativo' : 'bloqueado',
          APPROVAL_STATUS[approvalOf(user)].label
        ];
        return !query || fields.join(' ').toLowerCase().includes(query);
      })
      .sort((a, b) => {
        const left = String(a[sortBy] ?? '').toLowerCase();
        const right = String(b[sortBy] ?? '').toLowerCase();

        if (left < right) return sortOrder === 'asc' ? -1 : 1;
        if (left > right) return sortOrder === 'asc' ? 1 : -1;
        return 0;
      });
  }, [users, search, sortBy, sortOrder, statusFilter]);

  const setSortField = (field) => {
    if (sortBy === field) {
      setSortOrder((current) => (current === 'asc' ? 'desc' : 'asc'));
      return;
    }
    setSortBy(field);
    setSortOrder(field === 'name' || field === 'email' ? 'asc' : 'desc');
  };

  const loadUsers = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const data = await authRequest('/api/users');
      setUsers(data);
    } catch (err) {
      console.error(err);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [authRequest]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  // Sincronização automática a cada 20 segundos, sem recarregar a página.
  // Pesquisa/ordenação e formulários não são alterados.
  useAutoRefresh(() => loadUsers(true));

  const openCreateForm = () => {
    setCreateForm(EMPTY_FORM);
    setCreateError('');
    setShowDetail(false);
    setShowCreateForm(true);
  };

  const closeCreateForm = () => {
    setShowCreateForm(false);
    setCreateError('');
  };

  const handleCreateUser = async (event) => {
    event.preventDefault();

    try {
      setCreateLoading(true);
      setCreateError('');
      await authRequest('/api/users', {
        method: 'POST',
        body: createForm
      });
      notify({ type: 'success', title: 'Utilizador criado', message: `${createForm.name} já pode iniciar sessão.` });
      setShowCreateForm(false);
      loadUsers();
    } catch (err) {
      console.error(err);
      setCreateError(err.message || 'Não foi possível criar o utilizador.');
    } finally {
      setCreateLoading(false);
    }
  };

  const patchUser = (id, changes) => {
    setUsers((current) => current.map((item) => (item.id === id ? { ...item, ...changes } : item)));
    setSelectedUserDetail((current) => (
      current?.user?.id === id ? { ...current, user: { ...current.user, ...changes } } : current
    ));
  };

  const toggleUserStatus = async (event, user) => {
    if (event) event.stopPropagation();
    if (user.id === currentUser?.id && user.isActive) {
      notify({ type: 'warning', title: 'Ação não permitida', message: 'Não é possível bloquear a sua própria conta.' });
      return;
    }

    const nextStatus = !user.isActive;

    try {
      setActionLoading(user.id);
      const response = await authRequest(`/api/users/${user.id}`, {
        method: 'PUT',
        body: { isActive: nextStatus }
      });

      patchUser(user.id, { isActive: response.user.isActive });
      notify({
        type: 'success',
        title: response.user.isActive ? 'Conta ativada' : 'Conta bloqueada',
        message: `${response.user.name} foi ${response.user.isActive ? 'ativado' : 'bloqueado'}.`
      });
    } catch (err) {
      console.error(err);
      notify({ type: 'error', title: 'Erro', message: err.message || 'Não foi possível atualizar o estado do utilizador.' });
    } finally {
      setActionLoading(null);
    }
  };

  const reviewUser = async (user, approved, note) => {
    try {
      setActionLoading(user.id);
      const response = await authRequest(`/api/admin/users/${user.id}/${approved ? 'approve' : 'reject'}`, {
        method: 'POST',
        body: note ? { note } : {}
      });
      patchUser(user.id, {
        approvalStatus: response.user.approvalStatus,
        approvalReviewedAt: response.user.approvalReviewedAt,
        approvalNote: response.user.approvalNote
      });
      setRejecting(null);
      notify({
        type: approved ? 'success' : 'warning',
        title: approved ? 'Conta aprovada' : 'Registo rejeitado',
        message: `${user.name} ${approved ? 'já pode aceder à plataforma' : 'não terá acesso à plataforma'}.${
          response.emailSent ? ' O cliente foi avisado por email.' : ' Não foi possível enviar o email ao cliente.'
        }`
      });
      if (showDetail && selectedUserDetail?.user?.id === user.id) openUserDetails(user, true);
    } catch (err) {
      console.error(err);
      notify({ type: 'error', title: 'Erro', message: err.message || 'Não foi possível concluir a revisão.' });
    } finally {
      setActionLoading(null);
    }
  };

  const openUserDetails = async (user, silent = false) => {
    try {
      setShowCreateForm(false);
      if (!silent) {
        setDetailLoading(true);
        setSelectedUserDetail(null);
      }
      setShowDetail(true);
      const [overview, walletData, transactionData] = await Promise.all([
        authRequest(`/api/admin/users/${user.id}/overview`),
        authRequest(`/api/admin/users/${user.id}/wallets`),
        authRequest(`/api/admin/users/${user.id}/transactions`)
      ]);

      setSelectedUserDetail({
        user: overview.user,
        kyc: overview.kyc,
        summary: overview.summary,
        recentActivity: overview.recentActivity,
        wallets: walletData,
        transactions: transactionData
      });
    } catch (err) {
      console.error(err);
      notify({ type: 'error', title: 'Erro', message: 'Não foi possível carregar os detalhes do utilizador.' });
      setShowDetail(false);
    } finally {
      setDetailLoading(false);
    }
  };

  const closeUserDetails = () => {
    setShowDetail(false);
    setSelectedUserDetail(null);
  };

  const handleRowKeyDown = (event, user) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openUserDetails(user);
    }
  };

  const activityLink = (user) =>
    `${managementPath(currentUser, '/admin/activity')}?userId=${user.id}&userName=${encodeURIComponent(user.name || '')}${
      user.Role?.name && user.Role.name !== 'user' ? '&scope=all' : ''
    }`;

  // Botões de ação de uma linha (tabela e cartões)
  const renderRowActions = (user, compact = false) => {
    const size = compact ? 'px-3 py-1.5 rounded-lg' : 'px-3 py-2 rounded-xl';
    const busy = actionLoading === user.id;
    if (approvalOf(user) === 'pending') {
      return (
        <>
          <button
            type="button"
            disabled={busy}
            onClick={(event) => { event.stopPropagation(); reviewUser(user, true); }}
            className={`${size} bg-emerald-600 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50`}
          >
            {busy ? 'A processar...' : 'Aprovar'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={(event) => { event.stopPropagation(); setRejecting(user); }}
            className={`${size} border border-red-200 bg-white text-xs font-semibold text-red-600 transition hover:bg-red-50 disabled:opacity-50`}
          >
            Rejeitar
          </button>
        </>
      );
    }
    return (
      <>
        <button
          type="button"
          onClick={(event) => { event.stopPropagation(); openUserDetails(user); }}
          className={`${size} border border-gray-300 bg-white text-xs font-semibold text-gray-700 transition hover:border-gray-600 hover:bg-gray-50`}
        >
          Ver
        </button>
        {approvalOf(user) === 'rejected' ? (
          <button
            type="button"
            disabled={busy}
            onClick={(event) => { event.stopPropagation(); reviewUser(user, true); }}
            className={`${size} border border-emerald-200 bg-white text-xs font-semibold text-emerald-700 transition hover:bg-emerald-50 disabled:opacity-50`}
          >
            {busy ? 'A processar...' : 'Aprovar'}
          </button>
        ) : (
          <button
            type="button"
            onClick={(event) => toggleUserStatus(event, user)}
            disabled={busy || (user.id === currentUser?.id && user.isActive)}
            title={user.id === currentUser?.id && user.isActive ? 'Não é possível bloquear a sua própria conta' : undefined}
            className={`${size} text-xs font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-50 ${
              user.isActive ? 'bg-red-600 hover:bg-red-700' : 'bg-emerald-600 hover:bg-emerald-700'
            }`}
          >
            {busy ? 'A processar...' : user.isActive ? 'Bloquear' : 'Ativar'}
          </button>
        )}
      </>
    );
  };

  // Formulário de criação
  const renderCreateForm = () => (
    <div className="rounded-2xl sm:rounded-3xl border border-gray-200 bg-gray-50 p-4 sm:p-6 shadow-sm">
      <div className="mb-5 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-lg sm:text-xl font-bold text-gray-900">Adicionar Utilizador</h2>
          <p className="mt-1 text-sm text-gray-500">Contas criadas aqui ficam aprovadas e podem entrar de imediato.</p>
        </div>
        <button
          type="button"
          onClick={closeCreateForm}
          className="shrink-0 rounded-full border border-gray-300 p-2 text-gray-500 transition-all duration-200 hover:bg-gray-100 hover:text-gray-700"
          aria-label="Fechar formulário"
        >
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      <form onSubmit={handleCreateUser} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="create-name" className="mb-1 block text-xs font-semibold uppercase tracking-[0.2em] text-gray-500">Nome</label>
            <input
              id="create-name"
              type="text"
              required
              value={createForm.name}
              onChange={(event) => setCreateForm((prev) => ({ ...prev, name: event.target.value }))}
              className={inputClass}
              placeholder="Nome completo"
            />
          </div>
          <div>
            <label htmlFor="create-email" className="mb-1 block text-xs font-semibold uppercase tracking-[0.2em] text-gray-500">Email</label>
            <input
              id="create-email"
              type="email"
              required
              value={createForm.email}
              onChange={(event) => setCreateForm((prev) => ({ ...prev, email: event.target.value }))}
              className={inputClass}
              placeholder="email@exemplo.com"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="create-password" className="mb-1 block text-xs font-semibold uppercase tracking-[0.2em] text-gray-500">Password</label>
            <input
              id="create-password"
              type="password"
              required
              minLength={6}
              value={createForm.password}
              onChange={(event) => setCreateForm((prev) => ({ ...prev, password: event.target.value }))}
              className={inputClass}
              placeholder="Mínimo 6 caracteres"
            />
          </div>
          <div>
            <label htmlFor="create-role" className="mb-1 block text-xs font-semibold uppercase tracking-[0.2em] text-gray-500">Perfil</label>
            <select
              id="create-role"
              value={createForm.roleName}
              onChange={(event) => setCreateForm((prev) => ({ ...prev, roleName: event.target.value }))}
              className={inputClass}
            >
              <option value="user">Cliente</option>
              <option value="admin">Administrador</option>
              <option value="operator">Operador</option>
            </select>
          </div>
        </div>

        {createError && (
          <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3">
            <p className="text-sm text-red-700">{createError}</p>
          </div>
        )}

        <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={closeCreateForm}
            className="rounded-xl border border-gray-300 px-6 py-2.5 text-sm font-semibold text-gray-700 transition-all duration-200 hover:bg-gray-50 hover:border-gray-400"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={createLoading}
            className="rounded-xl bg-gray-800 px-6 py-2.5 text-sm font-semibold text-white shadow-md shadow-gray-800/20 transition-all duration-200 hover:bg-gray-900 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {createLoading ? 'A criar...' : 'Criar Utilizador'}
          </button>
        </div>
      </form>
    </div>
  );

  // Detalhes do utilizador
  const renderUserDetails = () => {
    const detail = selectedUserDetail;
    const detailUser = detail?.user;
    const summary = detail?.summary || {};
    const approval = approvalOf(detailUser);
    const kycInfo = detail?.kyc ? KYC_STATUS[detail.kyc.status] : null;

    return (
      <div className="rounded-2xl sm:rounded-3xl border border-gray-200 bg-gray-50 p-4 sm:p-6 shadow-sm">
        <div className="mb-5 flex items-start justify-between gap-4 border-b border-gray-200 pb-4">
          <div className="flex min-w-0 items-center gap-3">
            <Avatar user={detailUser} size="h-12 w-12 text-sm" />
            <div className="min-w-0">
              <h2 className="truncate text-xl sm:text-2xl font-bold text-gray-900">
                {detailUser?.name || 'Utilizador'}
              </h2>
              <p className="truncate text-sm text-gray-500">{detailUser?.email}</p>
              {detailUser && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <span className="inline-flex rounded-full bg-gray-200 px-2.5 py-1 text-xs font-semibold text-gray-700">{roleLabel(detailUser)}</span>
                  <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${APPROVAL_STATUS[approval].className}`}>{APPROVAL_STATUS[approval].label}</span>
                  <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${detailUser.isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                    {detailUser.isActive ? 'Ativo' : 'Bloqueado'}
                  </span>
                  {kycInfo && (
                    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${kycInfo.className}`}>{kycInfo.label}</span>
                  )}
                </div>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={closeUserDetails}
            className="shrink-0 rounded-full border border-gray-300 p-2 text-gray-500 transition-all duration-200 hover:bg-gray-100 hover:text-gray-700"
            aria-label="Fechar detalhes"
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {detailLoading ? (
          <div className="py-10 text-center text-gray-500">A carregar detalhes do utilizador...</div>
        ) : detail ? (
          <div className="space-y-5">
            {/* Decisão de aprovação */}
            {approval !== 'approved' && (
              <div className={`flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between ${
                approval === 'pending' ? 'border-amber-200 bg-amber-50' : 'border-red-200 bg-red-50'
              }`}>
                <div>
                  <p className={`text-sm font-semibold ${approval === 'pending' ? 'text-amber-800' : 'text-red-800'}`}>
                    {approval === 'pending' ? 'Este registo aguarda a sua aprovação' : 'Registo rejeitado'}
                  </p>
                  <p className={`mt-0.5 text-xs ${approval === 'pending' ? 'text-amber-700' : 'text-red-700'}`}>
                    {approval === 'pending'
                      ? `Registou-se ${timeAgo(detailUser.createdAt)}. Verifique os dados antes de dar acesso à plataforma.`
                      : detailUser.approvalNote || 'Sem motivo indicado.'}
                  </p>
                </div>
                <div className="flex flex-none gap-2">
                  <button
                    type="button"
                    disabled={actionLoading === detailUser.id}
                    onClick={() => reviewUser(detailUser, true)}
                    className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    Aprovar
                  </button>
                  {approval === 'pending' && (
                    <button
                      type="button"
                      disabled={actionLoading === detailUser.id}
                      onClick={() => setRejecting(detailUser)}
                      className="rounded-xl border border-red-200 bg-white px-4 py-2 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                    >
                      Rejeitar
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Indicadores do cliente */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[
                ['Saldo total', formatCurrency(summary.totalBalance), `${summary.walletCount || 0} carteiras · ${summary.activeWalletCount || 0} ativas`],
                ['Volume movimentado', formatCurrency(summary.successVolume), `${summary.transactionCount || 0} transações`],
                ['Transações falhadas', summary.failedTransactionCount || 0, `${summary.ticketCount || 0} tickets de suporte`],
                ['Acessos falhados (30d)', summary.failedLogins30d || 0, `${summary.activityCount || 0} eventos registados`]
              ].map(([label, value, hint]) => (
                <div key={label} className="rounded-2xl border border-gray-200 bg-white p-4">
                  <p className="text-xs font-medium text-gray-500">{label}</p>
                  <p className={`mt-1 text-lg font-bold ${label.startsWith('Acessos') && summary.failedLogins30d > 4 ? 'text-red-600' : 'text-gray-900'}`}>{value}</p>
                  <p className="mt-0.5 text-xs text-gray-500">{hint}</p>
                </div>
              ))}
            </div>

            {/* Dados da conta */}
            <div className="rounded-2xl border border-gray-200 bg-white p-4">
              <h3 className="text-sm font-semibold text-gray-900">Dados da conta</h3>
              <dl className="mt-3 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                {[
                  ['Registado em', formatDateTime(detailUser.createdAt)],
                  ['Último acesso', detailUser.lastLoginAt ? `${formatDateTime(detailUser.lastLoginAt)}${detailUser.lastLoginIp ? ` · IP ${detailUser.lastLoginIp}` : ''}` : 'Nunca entrou'],
                  ['Última atividade', summary.lastActivityAt ? timeAgo(summary.lastActivityAt) : '—'],
                  ['Revisão do registo', detailUser.approvalReviewedAt
                    ? `${formatDateTime(detailUser.approvalReviewedAt)}${detailUser.reviewer ? ` por ${detailUser.reviewer.name}` : ''}`
                    : approval === 'pending' ? 'Por rever' : 'Conta anterior à aprovação'],
                  ['KYC', detail.kyc
                    ? `${kycInfo?.label || detail.kyc.status}${detail.kyc.type ? ` · ${detail.kyc.type === 'BUSINESS' ? 'Empresa' : 'Individual'}` : ''}`
                    : 'Não iniciado'],
                  ['Nota da revisão', detailUser.approvalNote || '—']
                ].map(([label, value]) => (
                  <div key={label} className="min-w-0">
                    <dt className="text-xs font-medium uppercase tracking-wider text-gray-500">{label}</dt>
                    <dd className="mt-0.5 break-words text-gray-900">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="grid gap-5 xl:grid-cols-2">
              {/* Carteiras */}
              <div className="rounded-2xl border border-gray-200 bg-white p-4">
                <h3 className="text-sm font-semibold text-gray-900">Carteiras</h3>
                {detail.wallets.length === 0 ? (
                  <p className="mt-3 text-sm text-gray-500">Sem carteiras para este utilizador.</p>
                ) : (
                  <ul className="mt-3 space-y-2">
                    {detail.wallets.slice(0, 6).map((wallet) => (
                      <li key={wallet.id} className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-gray-900">{wallet.WalletType?.name || wallet.name || 'Carteira'}</p>
                          <p className="truncate text-xs text-gray-500">{wallet.walletCode || wallet.code}</p>
                        </div>
                        <div className="flex-none text-right">
                          <p className="text-sm font-semibold text-gray-900">{formatCurrency(wallet.balance)}</p>
                          <p className={`text-xs ${wallet.status === 'ACTIVE' ? 'text-emerald-600' : 'text-gray-500'}`}>{wallet.status === 'ACTIVE' ? 'Ativa' : wallet.status || '—'}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Transações */}
              <div className="rounded-2xl border border-gray-200 bg-white p-4">
                <h3 className="text-sm font-semibold text-gray-900">Últimas transações</h3>
                {detail.transactions.length === 0 ? (
                  <p className="mt-3 text-sm text-gray-500">Sem transações registadas.</p>
                ) : (
                  <ul className="mt-3 space-y-2">
                    {detail.transactions.slice(0, 6).map((transaction) => (
                      <li key={transaction.id} className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm">
                        <div className="min-w-0">
                          <p className="truncate text-gray-700">{transaction.reference || transaction.walletCode || `TX-${transaction.id}`}</p>
                          <p className="text-xs text-gray-500">{transaction.paymentMode || transaction.type} · {formatDateTime(transaction.createdAt)}</p>
                        </div>
                        <div className="flex-none text-right">
                          <p className="font-semibold text-gray-900">{formatCurrency(transaction.amount)}</p>
                          <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${TX_STATUS[String(transaction.status).toLowerCase()] || 'bg-gray-100 text-gray-600'}`}>
                            {transaction.status}
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            {/* Atividade recente */}
            <div className="rounded-2xl border border-gray-200 bg-white p-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-gray-900">Atividade recente</h3>
                <Link to={activityLink(detailUser)} className="text-xs font-semibold text-gray-600 underline-offset-2 hover:text-gray-900 hover:underline">
                  Ver toda a atividade →
                </Link>
              </div>
              {detail.recentActivity.length === 0 ? (
                <p className="mt-3 text-sm text-gray-500">Ainda não há atividade registada.</p>
              ) : (
                <ol className="mt-3 space-y-0">
                  {detail.recentActivity.map((entry, index) => {
                    const info = describeActivity(entry);
                    const device = deviceLabel(entry.userAgent);
                    return (
                      <li key={entry.id} className="relative flex gap-3 pb-3">
                        {index < detail.recentActivity.length - 1 && (
                          <span className="absolute left-[4px] top-3 h-full w-px bg-gray-200" aria-hidden="true" />
                        )}
                        <span className={`relative mt-1.5 h-2.5 w-2.5 flex-none rounded-full ${TONE_DOTS[info.tone] || TONE_DOTS.slate}`} aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                          <p className={`text-sm ${info.failed ? 'font-medium text-red-700' : 'text-gray-800'}`}>{info.title}</p>
                          <p className="text-xs text-gray-500">
                            {[timeAgo(entry.createdAt), info.detail, entry.ip && `IP ${entry.ip}`, device].filter(Boolean).join(' · ')}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          </div>
        ) : null}
      </div>
    );
  };

  const tabs = [
    ['all', 'Todos', counts.all],
    ['pending', 'Por aprovar', counts.pending],
    ['approved', 'Ativos', counts.approved],
    ['rejected', 'Rejeitados', counts.rejected],
    ['blocked', 'Bloqueados', counts.blocked]
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">
            {operator ? 'Clientes' : 'Gestão de Utilizadores'}
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            Aprove novos registos, bloqueie contas e acompanhe o que cada cliente faz na plataforma.
          </p>
        </div>
        {canCreate && (
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex items-center justify-center rounded-xl bg-gray-800 px-5 py-3 text-sm font-semibold text-white shadow-md shadow-gray-800/20 transition-all duration-200 hover:bg-gray-900"
          >
            <svg className="mr-2 h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
            Adicionar Utilizador
          </button>
        )}
      </div>

      {counts.pending > 0 && statusFilter !== 'pending' && !showDetail && !showCreateForm && (
        <button
          type="button"
          onClick={() => setStatusFilter('pending')}
          className="flex w-full items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-left transition hover:bg-amber-100"
        >
          <span className="flex items-center gap-3">
            <span className="flex h-9 w-9 flex-none items-center justify-center rounded-full bg-amber-500 text-sm font-bold text-white">{counts.pending}</span>
            <span>
              <span className="block text-sm font-semibold text-amber-900">
                {counts.pending === 1 ? '1 registo aguarda aprovação' : `${counts.pending} registos aguardam aprovação`}
              </span>
              <span className="block text-xs text-amber-700">Estes clientes ainda não conseguem entrar na plataforma.</span>
            </span>
          </span>
          <span className="text-sm font-semibold text-amber-800">Rever →</span>
        </button>
      )}

      {canCreate && showCreateForm && renderCreateForm()}

      {showDetail && renderUserDetails()}

      {!showCreateForm && !showDetail && (
        <div className="rounded-2xl sm:rounded-3xl border border-gray-200 bg-white p-4 sm:p-6 shadow-sm">
          {/* Separadores por estado */}
          <div className="-mx-1 mb-4 flex gap-1 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Filtrar por estado">
            {tabs.map(([value, label, count]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={statusFilter === value}
                onClick={() => setStatusFilter(value)}
                className={`inline-flex flex-none items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition ${
                  statusFilter === value ? 'bg-gray-800 text-white' : 'text-gray-600 hover:bg-gray-100'
                }`}
              >
                {label}
                <span className={`rounded-full px-2 py-0.5 text-xs ${
                  statusFilter === value
                    ? 'bg-white/20 text-white'
                    : value === 'pending' && count > 0 ? 'bg-amber-500 text-white' : 'bg-gray-100 text-gray-600'
                }`}>
                  {count}
                </span>
              </button>
            ))}
          </div>

          <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Pesquisar por nome, email, perfil ou estado"
              aria-label="Pesquisar utilizadores"
              className="w-full rounded-xl border border-gray-300 bg-gray-50 px-4 py-3 text-sm text-gray-900 outline-none transition-all duration-200 focus:border-gray-700 focus:ring-2 focus:ring-gray-700/20 focus:bg-white"
            />
            <div className="flex flex-wrap items-center gap-2 text-sm text-gray-500">
              <span className="hidden sm:inline">Ordenar:</span>
              {[
                { key: 'createdAt', label: 'Registo' },
                { key: 'lastLoginAt', label: 'Último acesso' },
                { key: 'name', label: 'Nome' }
              ].map(({ key, label }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSortField(key)}
                  className={`whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium transition-all duration-200 ${
                    sortBy === key ? 'bg-gray-800 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                >
                  {label}{sortBy === key ? (sortOrder === 'asc' ? ' ↑' : ' ↓') : ''}
                </button>
              ))}
            </div>
          </div>

          {/* Tabela em desktop / Cards em mobile */}
          {loading ? (
            <div className="py-10 text-center text-gray-500">A carregar utilizadores...</div>
          ) : filteredUsers.length === 0 ? (
            <div className="py-10 text-center text-gray-500">
              {statusFilter === 'pending' ? 'Não há registos por aprovar. Está tudo em dia.' : 'Nenhum utilizador encontrado.'}
            </div>
          ) : (
            <>
              {/* Vista de tabela (md+) */}
              <div className="hidden md:block overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200">
                  <thead className="bg-gray-50 text-left text-xs uppercase tracking-[0.15em] text-gray-500">
                    <tr>
                      <th className="px-4 py-3">Utilizador</th>
                      <th className="px-4 py-3">Perfil</th>
                      <th className="px-4 py-3">Estado</th>
                      <th className="px-4 py-3">KYC</th>
                      <th className="px-4 py-3">Último acesso</th>
                      <th className="px-4 py-3">Registo</th>
                      <th className="px-4 py-3 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 bg-white text-sm">
                    {filteredUsers.map((user) => {
                      const kyc = kycOf(user);
                      return (
                        <tr
                          key={user.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => openUserDetails(user)}
                          onKeyDown={(event) => handleRowKeyDown(event, user)}
                          className={`cursor-pointer transition-colors duration-150 hover:bg-gray-50 focus:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-gray-700/20 ${
                            approvalOf(user) === 'pending' ? 'bg-amber-50/40' : ''
                          }`}
                        >
                          <td className="px-4 py-3">
                            <div className="flex min-w-0 items-center gap-3">
                              <Avatar user={user} />
                              <div className="min-w-0">
                                <p className="truncate font-medium text-gray-900">{user.name}</p>
                                <p className="truncate text-xs text-gray-500">{user.email}</p>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-gray-600">{roleLabel(user)}</td>
                          <td className="px-4 py-3"><StatusPills user={user} /></td>
                          <td className="px-4 py-3">
                            {kyc ? (
                              <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${KYC_STATUS[kyc.status]?.className || ''}`}>
                                {KYC_STATUS[kyc.status]?.label.replace('KYC ', '') || kyc.status}
                              </span>
                            ) : (
                              <span className="text-xs text-gray-400">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-gray-500" title={user.lastLoginAt ? formatDateTime(user.lastLoginAt) : undefined}>
                            {user.lastLoginAt ? timeAgo(user.lastLoginAt) : <span className="text-gray-400">Nunca</span>}
                          </td>
                          <td className="px-4 py-3 text-gray-500">
                            {new Date(user.createdAt).toLocaleDateString('pt-PT')}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="flex flex-nowrap items-center justify-end gap-2">
                              {renderRowActions(user)}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Vista de cards (mobile) */}
              <div className="md:hidden space-y-3">
                {filteredUsers.map((user) => (
                  <div
                    key={user.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => openUserDetails(user)}
                    onKeyDown={(event) => handleRowKeyDown(event, user)}
                    className={`cursor-pointer rounded-2xl border p-4 transition-all duration-150 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-gray-700/20 ${
                      approvalOf(user) === 'pending' ? 'border-amber-200 bg-amber-50/40' : 'border-gray-200 bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <Avatar user={user} />
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-gray-900">{user.name}</p>
                          <p className="truncate text-sm text-gray-600">{user.email}</p>
                        </div>
                      </div>
                      <StatusPills user={user} />
                    </div>

                    <div className="mt-3 grid grid-cols-3 gap-2 text-xs text-gray-500">
                      <div>
                        <span className="block uppercase tracking-wider">Perfil</span>
                        <span className="text-gray-700">{roleLabel(user)}</span>
                      </div>
                      <div>
                        <span className="block uppercase tracking-wider">Acesso</span>
                        <span className="text-gray-700">{user.lastLoginAt ? timeAgo(user.lastLoginAt) : 'Nunca'}</span>
                      </div>
                      <div>
                        <span className="block uppercase tracking-wider">Registo</span>
                        <span className="text-gray-700">{new Date(user.createdAt).toLocaleDateString('pt-PT')}</span>
                      </div>
                    </div>

                    <div className="mt-3 flex items-center justify-end gap-2 border-t border-gray-100 pt-3">
                      {renderRowActions(user, true)}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {rejecting && (
        <RejectDialog
          user={rejecting}
          loading={actionLoading === rejecting.id}
          onCancel={() => setRejecting(null)}
          onConfirm={(note) => reviewUser(rejecting, false, note)}
        />
      )}
    </div>
  );
}

export default AdminUsers;
