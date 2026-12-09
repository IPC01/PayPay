// Componentes partilhados pelas páginas Receber (C2B) e Levantar (B2C).
import { Link } from 'react-router-dom';
import { getWalletTypeLogo } from '../../helpers/walletTypeLogos';
import { formatDateTime, timeAgo } from '../../helpers/activity';

export function formatCurrency(value, currency = 'MZN') {
  return Number(value || 0).toLocaleString('pt-PT', { style: 'currency', currency, minimumFractionDigits: 2 });
}

// Número local de 9 dígitos (sem 258 / 0 inicial)
export function localPhone(phone) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (digits.startsWith('258') && digits.length > 9) digits = digits.slice(3);
  else if (digits.startsWith('0')) digits = digits.slice(1);
  return digits;
}

export function formatPhone(phone) {
  const digits = localPhone(phone);
  if (digits.length !== 9) return phone || '';
  return `${digits.slice(0, 2)} ${digits.slice(2, 5)} ${digits.slice(5)}`;
}

// O M-Pesa só aceita números Vodacom (84/85) com 9 dígitos
export function mpesaPhoneError(phone) {
  if (!phone) return '';
  const digits = localPhone(phone);
  if (digits.length < 9) return 'O número deve ter 9 dígitos (ex.: 84 123 4567).';
  if (!/^(84|85)\d{7}$/.test(digits)) return 'Use um número M-Pesa: começa por 84 ou 85 e tem 9 dígitos.';
  return '';
}

export const inputClass =
  'w-full rounded-xl border bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:ring-2 dark:bg-slate-900 dark:text-white';
export const inputOk = 'border-slate-300 focus:border-brand-500 focus:ring-brand-500/20 dark:border-slate-700';
export const inputBad = 'border-rose-400 focus:border-rose-500 focus:ring-rose-200 dark:border-rose-500/40';

export function PageIntro({ eyebrow, title, description, steps }) {
  return (
    <div className="space-y-4">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.25em] text-brand-600">{eyebrow}</p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900 dark:text-white sm:text-3xl">{title}</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500 dark:text-slate-400">{description}</p>
      </div>
      <ol className="grid gap-2 sm:grid-cols-3">
        {steps.map((step, index) => (
          <li key={step} className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
            <span className="flex h-5 w-5 flex-none items-center justify-center rounded-full bg-slate-900 text-[10px] font-bold text-white dark:bg-slate-600">{index + 1}</span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function WalletLogo({ wallet }) {
  const logo = getWalletTypeLogo({ imageUrl: wallet.WalletType?.imageUrl, code: wallet.WalletType?.code });
  if (logo) return <img src={logo} alt="" className="h-9 w-9 flex-none rounded-lg object-contain" />;
  return (
    <span className="flex h-9 w-9 flex-none items-center justify-center rounded-lg bg-slate-100 text-[10px] font-bold text-slate-600 dark:bg-slate-900 dark:text-slate-300">
      {(wallet.WalletType?.provider || 'CT').slice(0, 2).toUpperCase()}
    </span>
  );
}

// Lista de carteiras como grupo de opções (acessível por teclado)
export function WalletPicker({ wallets, selectedId, idKey = 'id', onSelect, loading, emptyMessage, label }) {
  if (loading) {
    return <div className="py-6 text-center text-sm text-slate-500">A carregar carteiras...</div>;
  }
  if (!wallets.length) {
    return (
      <div className="rounded-xl border border-dashed border-amber-300 bg-amber-50 px-4 py-5 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
        <p className="font-semibold">Nenhuma carteira disponível</p>
        <p className="mt-1 text-xs">{emptyMessage}</p>
        <div className="mt-3 flex flex-wrap gap-3 text-xs font-semibold">
          <Link to="/client/wallets" className="underline">Ver carteiras</Link>
          <Link to="/client/kyc" className="underline">Estado da verificação</Link>
        </div>
      </div>
    );
  }
  return (
    <div role="radiogroup" aria-label={label} className="space-y-2">
      {wallets.map((wallet) => {
        const value = wallet[idKey];
        const selected = value === selectedId;
        return (
          <div
            key={wallet.id}
            role="radio"
            aria-checked={selected}
            tabIndex={selected || (!selectedId && wallet === wallets[0]) ? 0 : -1}
            onClick={() => onSelect(value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onSelect(value);
              }
            }}
            className={`cursor-pointer rounded-xl border p-3 transition focus:outline-none focus:ring-2 focus:ring-brand-500/30 ${
              selected
                ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500/30 dark:bg-brand-900/20'
                : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900'
            }`}
          >
            <div className="flex items-center gap-3">
              <WalletLogo wallet={wallet} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{wallet.walletName || wallet.walletCode}</p>
                <p className="truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">{wallet.walletCode}</p>
              </div>
              <div className="flex-none text-right">
                <p className="text-sm font-semibold text-slate-900 dark:text-white">{formatCurrency(wallet.balance, wallet.currency || 'MZN')}</p>
                <span className={`mt-0.5 inline-block h-4 w-4 rounded-full border-2 ${selected ? 'border-brand-600 bg-brand-600 shadow-[inset_0_0_0_2px_white]' : 'border-slate-300 dark:border-slate-600'}`} aria-hidden="true" />
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// Botões de valores rápidos
export function QuickAmounts({ amounts, onPick, current, extra }) {
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {amounts.map((value) => (
        <button
          key={value}
          type="button"
          onClick={() => onPick(String(value))}
          className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
            Number(current) === value
              ? 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-900/30 dark:text-brand-200'
              : 'border-slate-200 text-slate-600 hover:border-slate-400 dark:border-slate-700 dark:text-slate-300'
          }`}
        >
          {value.toLocaleString('pt-PT')} MT
        </button>
      ))}
      {extra}
    </div>
  );
}

// Números usados recentemente (preenchimento com um clique)
export function RecentPhones({ phones, onPick, label }) {
  if (!phones.length) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <span className="text-[11px] text-slate-500">{label}:</span>
      {phones.map((phone) => (
        <button
          key={phone}
          type="button"
          onClick={() => onPick(phone)}
          className="rounded-full bg-slate-100 px-2.5 py-1 font-mono text-[11px] font-semibold text-slate-700 transition hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-200"
        >
          {formatPhone(phone)}
        </button>
      ))}
    </div>
  );
}

// Resultado da última operação, fica visível até o utilizador fechar
export function ResultPanel({ result, onClose, successTitle, pendingTitle, successText, pendingText }) {
  if (!result) return null;
  const pending = result.pending;
  return (
    <div
      role="status"
      className={`rounded-2xl border p-4 ${
        pending ? 'border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/30' : 'border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/30'
      }`}
    >
      <div className="flex items-start gap-3">
        <span className={`flex h-9 w-9 flex-none items-center justify-center rounded-full text-white ${pending ? 'bg-amber-500' : 'bg-emerald-500'}`} aria-hidden="true">
          {pending ? '…' : '✓'}
        </span>
        <div className="min-w-0 flex-1">
          <p className={`text-sm font-semibold ${pending ? 'text-amber-900 dark:text-amber-100' : 'text-emerald-900 dark:text-emerald-100'}`}>
            {pending ? pendingTitle : successTitle}
          </p>
          <p className={`mt-0.5 text-sm ${pending ? 'text-amber-800 dark:text-amber-200' : 'text-emerald-800 dark:text-emerald-200'}`}>
            {pending ? result.message || pendingText : successText}
          </p>
          <dl className="mt-2 grid gap-x-6 gap-y-1 text-xs sm:grid-cols-3">
            <div><dt className="text-slate-500">Valor</dt><dd className="font-semibold text-slate-900 dark:text-white">{formatCurrency(result.amount)}</dd></div>
            <div><dt className="text-slate-500">Telefone</dt><dd className="font-semibold text-slate-900 dark:text-white">{formatPhone(result.phone)}</dd></div>
            <div><dt className="text-slate-500">Referência</dt><dd className="font-mono font-semibold text-slate-900 dark:text-white">{result.reference || '—'}</dd></div>
          </dl>
          <div className="mt-3 flex flex-wrap gap-3 text-xs font-semibold">
            <Link to="/client/transactions" className="text-slate-700 underline dark:text-slate-200">Ver nas transações</Link>
            <button type="button" onClick={onClose} className="text-slate-500 hover:text-slate-800 dark:hover:text-white">Fechar</button>
          </div>
        </div>
      </div>
    </div>
  );
}

const STATUS = {
  success: { label: 'Concluída', className: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' },
  pending: { label: 'Pendente', className: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300' },
  failed: { label: 'Falhada', className: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300' },
  reversed: { label: 'Estornada', className: 'bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300' }
};

// Últimas operações do mesmo tipo (C2B ou B2C)
export function RecentOperations({ title, transactions, loading, emptyText, onRepeat, repeatLabel }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800 sm:p-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">{title}</h2>
        <Link to="/client/transactions" className="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white">Ver todas →</Link>
      </div>
      {loading ? (
        <p className="py-6 text-center text-sm text-slate-500">A carregar...</p>
      ) : transactions.length === 0 ? (
        <p className="py-6 text-center text-sm text-slate-500">{emptyText}</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-700">
          {transactions.map((tx) => {
            const status = STATUS[String(tx.status).toLowerCase()];
            const failedReason = String(tx.status).toLowerCase() === 'failed' ? tx.providerResponseMessage || tx.systemErrorMessage : null;
            return (
              <li key={tx.id} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    {formatCurrency(tx.amount)}
                    <span className="ml-2 font-mono text-xs font-normal text-slate-500">{formatPhone(tx.phone)}</span>
                  </p>
                  <p className="truncate text-xs text-slate-500 dark:text-slate-400" title={formatDateTime(tx.createdAt)}>
                    {timeAgo(tx.createdAt)} · {tx.reference}
                    {failedReason && <span className="text-red-600"> · {failedReason}</span>}
                  </p>
                </div>
                <span className={`flex-none rounded-full px-2 py-0.5 text-[10px] font-semibold ${status?.className || 'bg-slate-100 text-slate-600'}`}>
                  {status?.label || tx.status}
                </span>
                {onRepeat && tx.phone && (
                  <button
                    type="button"
                    onClick={() => onRepeat(tx)}
                    className="flex-none rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-700"
                    title="Preencher o formulário com estes dados"
                  >
                    {repeatLabel}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// Transações do utilizador de um modo (C2B/B2C), mais recentes primeiro
export function pickRecent(transactions, mode, limit = 6) {
  return transactions
    .filter((tx) => tx.paymentMode === mode && tx.type !== 'reversal')
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, limit);
}

export function uniquePhones(transactions, limit = 4) {
  const seen = new Set();
  for (const tx of transactions) {
    const phone = localPhone(tx.phone);
    if (phone.length === 9) seen.add(phone);
    if (seen.size >= limit) break;
  }
  return [...seen];
}
