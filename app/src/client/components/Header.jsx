import { useCallback, useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useSettings } from '../../contexts/SettingsContext';
import { useUi } from '../../contexts/UiContext';
import { useAutoRefresh } from '../../helpers/useAutoRefresh';

const PAGE_TITLES = [
  { path: '/client/c2b', label: 'Receber (C2B)' },
  { path: '/client/transactions', label: 'Transações' },
  { path: '/client/wallets', label: 'Carteiras' },
  { path: '/client/withdrawals', label: 'Levantar (B2C)' },
  { path: '/client/tokens', label: 'Chaves API' },
  { path: '/client/tickets', label: 'Suporte' },
  { path: '/client/packages', label: 'Pacotes' },
  { path: '/client/kyc', label: 'Verificação (KYC)' },
  { path: '/client/legal', label: 'Termos e políticas' },
  { path: '/client/profile', label: 'Meu Perfil' },
  { path: '/client/notifications', label: 'Notificações' },
  { path: '/client', label: 'Painel' }
];

function getPageTitle(pathname) {
  const match = PAGE_TITLES.find(
    (page) => pathname === page.path || pathname.startsWith(`${page.path}/`)
  );
  return match?.label || 'Área do Cliente';
}

function Header({ onToggleMobileSidebar, mobileSidebarOpen }) {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [notificationDropdownOpen, setNotificationDropdownOpen] = useState(false);
  const [unreadNotifications, setUnreadNotifications] = useState([]);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [kycStatus, setKycStatus] = useState('DRAFT');
  const [kycAlertLoading, setKycAlertLoading] = useState(false);
  const dropdownRef = useRef(null);
  const notificationDropdownRef = useRef(null);
  const { user, logout, authRequest } = useAuth();
  const { settings } = useSettings();
  const { theme, language, toggleTheme, toggleLanguage } = useUi();
  const navigate = useNavigate();
  const location = useLocation();

  const pageTitle = getPageTitle(location.pathname);

  const getNotificationPath = useCallback((notification) => {
    const text = `${notification.title || ''} ${notification.message || ''}`.toLowerCase();

    if (text.includes('kyc')) {
      return '/client/kyc';
    }
    if (text.includes('ticket')) {
      return '/client/tickets';
    }
    if (text.includes('saque') || text.includes('withdrawal') || text.includes('retirada')) {
      return '/client/withdrawals';
    }
    if (text.includes('carteira') || text.includes('wallet')) {
      return '/client/wallets';
    }

    return '/client';
  }, []);

  const loadUnreadNotifications = useCallback(async (silent = false) => {
    if (!user) {
      setUnreadNotifications([]);
      return;
    }

    try {
      if (!silent) setNotificationsLoading(true);
      const notifications = await authRequest('/api/notifications');
      setUnreadNotifications(notifications.filter((notification) => !notification.read));
    } catch (error) {
      console.error('Failed to load notifications:', error);
    } finally {
      if (!silent) setNotificationsLoading(false);
    }
  }, [authRequest, user]);

  const loadKycStatus = useCallback(async (silent = false) => {
    if (!user) {
      setKycStatus('DRAFT');
      return;
    }

    try {
      if (!silent) setKycAlertLoading(true);
      const response = await authRequest('/api/kyc');
      setKycStatus(response?.kyc?.status || 'DRAFT');
    } catch (error) {
      console.error('Failed to load KYC status:', error);
      if (!silent) setKycStatus('DRAFT');
    } finally {
      if (!silent) setKycAlertLoading(false);
    }
  }, [authRequest, user]);

  // Sincronização automática do badge de notificações e do estado KYC
  // a cada 20 segundos, sem recarregar a página nem mostrar spinner.
  useAutoRefresh(() => {
    loadUnreadNotifications(true);
    loadKycStatus(true);
  });

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setDropdownOpen(false);
      }
      if (notificationDropdownRef.current && !notificationDropdownRef.current.contains(event.target)) {
        setNotificationDropdownOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    loadUnreadNotifications();
  }, [loadUnreadNotifications, location.pathname]);

  useEffect(() => {
    loadKycStatus();
  }, [loadKycStatus, location.pathname]);

  const handleNotificationClick = async (notification) => {
    try {
      await authRequest(`/api/notifications/${notification.id}/read`, {
        method: 'PATCH'
      });
      setUnreadNotifications((prev) => prev.filter((item) => item.id !== notification.id));
      setNotificationDropdownOpen(false);
      navigate(getNotificationPath(notification));
    } catch (error) {
      console.error('Failed to mark notification as read:', error);
    }
  };

  const getUserInitials = () => {
    if (!user?.name) return 'U';
    return user.name
      .split(' ')
      .map((word) => word[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);
  };

  return (
    <header className="sticky top-0 z-30 border-b border-gray-200 bg-white dark:border-slate-700 dark:bg-slate-800">
      <div className="mx-auto grid h-14 min-w-0 max-w-none grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 px-3 md:flex md:pl-6 md:pr-4">
        <button
          type="button"
          onClick={onToggleMobileSidebar}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center justify-self-start rounded-lg border border-brand-100 bg-brand-50 text-brand-700 transition-colors hover:border-brand-300 hover:bg-brand-100 dark:border-slate-600 dark:bg-slate-700 dark:text-brand-300 dark:hover:border-brand-500 dark:hover:bg-slate-600 md:hidden"
          aria-label="Abrir menu"
          aria-expanded={mobileSidebarOpen}
          aria-controls="dashboard-sidebar"
        >
          <svg aria-hidden="true" className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path strokeLinecap="round" strokeLinejoin="round" d="m3 10 9-7 9 7M5 9v11h5v-6h4v6h5V9" />
          </svg>
        </button>

        <NavLink to="/client" aria-label="Página inicial" className="flex h-14 w-[clamp(7rem,calc(100vw-13rem),12rem)] min-w-0 items-center justify-center md:hidden">
          <img src={settings?.logoImg || '/logo.png'} alt={settings?.platformName || 'Logo'} className="h-14 w-full object-contain" />
        </NavLink>

        <h1 className="sr-only min-w-0 truncate text-base font-semibold text-gray-900 dark:text-white md:not-sr-only">{pageTitle}</h1>

        <div className="ml-auto flex min-w-0 shrink-0 items-center justify-end justify-self-end gap-1 md:flex-1 md:gap-2">
          {kycStatus !== 'APPROVED' && (
            <button
              type="button"
              onClick={() => navigate('/client/kyc')}
              className="hidden min-w-0 items-center gap-2 rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-red-700 transition-colors hover:bg-red-100 dark:border-red-900 dark:bg-red-900/20 dark:text-red-300 dark:hover:bg-red-900/40 lg:inline-flex"
              aria-label="Ir para o KYC"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-600 dark:bg-red-900/40 dark:text-red-300">
                <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M12 9v4m0 4h.01M10.29 3.86l-8.1 14A2 2 0 003.92 21h16.16a2 2 0 001.73-3.14l-8.1-14a2 2 0 00-3.42 0z" />
                </svg>
              </span>
              <div className="min-w-0 max-w-[18rem]">
                <p className="truncate text-xs font-semibold">A sua conta ainda não foi verificada</p>
                <p className="hidden truncate text-xs xl:block">
                  Complete o KYC para desbloquear carteiras, levantamentos, transferências e integrações API.
                </p>
              </div>
              {kycAlertLoading && <span className="shrink-0 text-[10px] font-semibold uppercase tracking-[0.18em]">Atualizando</span>}
            </button>
          )}

          <div className="relative shrink-0" ref={notificationDropdownRef}>
            <button
              type="button"
              onClick={() => {
                const nextState = !notificationDropdownOpen;
                setNotificationDropdownOpen(nextState);
                if (nextState) {
                  loadUnreadNotifications();
                }
              }}
              className="relative inline-flex h-10 w-10 items-center justify-center rounded-xl border border-gray-300 bg-white text-gray-500 transition-all duration-200 hover:border-gray-600 hover:bg-gray-50 hover:text-gray-800 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-slate-500 dark:hover:bg-slate-700 dark:hover:text-white"
              aria-label="Notificações"
            >
              {unreadNotifications.length > 0 && (
                <span className="absolute right-0 top-0 inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-red-600 px-1.5 text-[10px] font-semibold text-white">
                  {unreadNotifications.length}
                </span>
              )}
              <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6 6 0 10-12 0v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1" />
              </svg>
            </button>

            {notificationDropdownOpen && (
              <div className="fixed inset-x-3 top-14 mt-2 max-w-[calc(100vw-1.5rem)] rounded-xl border border-gray-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-800 sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:w-80">
                <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3 dark:border-slate-700">
                  <p className="text-sm font-semibold text-gray-900 dark:text-white">Notificações do sistema</p>
                  <button
                    type="button"
                    onClick={() => {
                      setNotificationDropdownOpen(false);
                      navigate('/client/notifications');
                    }}
                    className="text-xs font-medium text-gray-700 hover:text-gray-900 transition-colors dark:text-slate-300 dark:hover:text-white"
                  >
                    Ver todas
                  </button>
                </div>
                <div className="max-h-96 overflow-y-auto p-2">
                  {notificationsLoading ? (
                    <p className="px-2 py-3 text-sm text-gray-500 dark:text-slate-400">Carregando notificações do sistema...</p>
                  ) : unreadNotifications.length === 0 ? (
                    <p className="px-2 py-3 text-sm text-gray-500 dark:text-slate-400">Sem novas notificações do sistema.</p>
                  ) : (
                    unreadNotifications.map((notification) => (
                      <button
                        key={notification.id}
                        type="button"
                        onClick={() => handleNotificationClick(notification)}
                        className="w-full rounded-lg px-3 py-2 text-left transition-all duration-200 hover:bg-gray-50 dark:hover:bg-slate-700"
                      >
                        <p className="text-sm font-semibold text-gray-900 dark:text-white">{notification.title}</p>
                        <p className="mt-1 text-xs text-gray-600 dark:text-slate-300">{notification.message}</p>
                        <p className="mt-1 text-[11px] text-gray-400">{new Date(notification.createdAt).toLocaleString('pt-PT')}</p>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="relative shrink-0" ref={dropdownRef}>
            <button
              type="button"
              onClick={() => setDropdownOpen((prev) => !prev)}
              aria-label="Menu do utilizador"
              className="flex items-center gap-2 rounded-xl p-1 transition-all duration-200 hover:bg-gray-50 dark:hover:bg-slate-700 md:p-1.5"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-gray-700 to-gray-900 text-white shadow-md md:h-9 md:w-9">
                {getUserInitials()}
              </span>
              <span className="hidden min-w-0 max-w-40 text-left md:block">
                <span className="block truncate text-sm font-medium text-gray-900 dark:text-white">{user?.name?.split(' ')[0] || 'Usuário'}</span>
                <span className="block truncate text-xs text-gray-500 dark:text-slate-400">{user?.email}</span>
              </span>
              <svg className={`hidden h-4 w-4 text-gray-400 transition-transform duration-200 md:block ${dropdownOpen ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </button>

            {dropdownOpen && (
              <div className="absolute right-0 mt-2 w-64 max-w-[calc(100vw-1.5rem)] break-words rounded-xl border border-gray-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-800">
                <div className="border-b border-gray-200 p-3 dark:border-slate-700">
                  <p className="text-sm font-semibold text-gray-900 dark:text-white">{user?.name}</p>
                  <p className="mt-0.5 text-xs text-gray-500 dark:text-slate-400">{user?.email}</p>
                </div>
                <div className="p-2">
                  <NavLink
                    to="/client/profile"
                    onClick={() => setDropdownOpen(false)}
                    className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-gray-700 transition-all duration-200 hover:bg-gray-50 hover:text-gray-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                  >
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                    </svg>
                    <span>Meu Perfil</span>
                  </NavLink>
                  <button
                    type="button"
                    onClick={() => {
                      toggleTheme();
                      setDropdownOpen(false);
                    }}
                    className="mt-2 flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-sm text-gray-700 transition-all duration-200 hover:bg-gray-50 hover:text-gray-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                  >
                    <span className="flex items-center gap-3">
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
                      </svg>
                      <span>{theme === 'light' ? 'Modo Escuro' : 'Modo Claro'}</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      toggleLanguage();
                      setDropdownOpen(false);
                    }}
                    className="mt-2 flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-sm text-gray-700 transition-all duration-200 hover:bg-gray-50 hover:text-gray-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                  >
                    <span className="flex items-center gap-3">
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5h12M9 3v2m1.048 9.5A18.022 18.022 0 016.412 9m6.088 9h7M11 21l5-10 5 10M12.751 5C11.783 10.77 8.07 15.61 3 18.129" />
                      </svg>
                      <span>Idioma</span>
                    </span>
                    <span className="text-xs font-medium text-gray-400">{language.toUpperCase()}</span>
                  </button>
                  <div className="my-2 border-t border-gray-200 dark:border-slate-700" />
                  <button
                    type="button"
                    onClick={() => {
                      logout();
                      setDropdownOpen(false);
                    }}
                    className="mt-2 flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-red-600 transition-all duration-200 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/20"
                  >
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
                    </svg>
                    <span>Sair</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}

export default Header;