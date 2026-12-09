import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useNotification } from '../../contexts/NotificationContext';
import { useSettings } from '../../contexts/SettingsContext';
import { useAutoRefresh } from '../../helpers/useAutoRefresh';
import {
  PageIntro,
  QuickAmounts,
  RecentOperations,
  RecentPhones,
  ResultPanel,
  WalletPicker,
  formatCurrency,
  formatPhone,
  inputBad,
  inputClass,
  inputOk,
  localPhone,
  mpesaPhoneError,
  pickRecent,
  uniquePhones
} from '../components/MoneyFlow';

const QUICK_AMOUNTS = [500, 1000, 2500, 5000];

function feeFor(amount, percent) {
  return amount > 0 ? Number(((amount * percent) / 100).toFixed(2)) : 0;
}

// Maior valor que cabe no saldo depois de somar a taxa (respeitando o máximo configurado)
function maxWithdrawable(balance, percent, maxValue) {
  // Começa um pouco acima da estimativa: o arredondamento da taxa pode deixar caber mais um cêntimo
  let value = Number((Math.ceil((balance / (1 + percent / 100)) * 100) / 100 + 0.02).toFixed(2));
  while (value > 0 && Number((value + feeFor(value, percent)).toFixed(2)) > balance) {
    value = Number((value - 0.01).toFixed(2));
  }
  if (maxValue > 0) value = Math.min(value, maxValue);
  return Math.max(0, value);
}

function Withdrawals() {
  const { authRequest } = useAuth();
  const { notify } = useNotification();
  const { settings } = useSettings();
  const [searchParams] = useSearchParams();

  const [wallets, setWallets] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [form, setForm] = useState({ walletId: '', amount: '', phone: '', note: '' });
  const [result, setResult] = useState(null);

  const setField = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const loadData = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const [walletsData, transactionData] = await Promise.all([
        authRequest('/api/wallets'),
        authRequest('/api/transactions').catch(() => null)
      ]);

      const availableWallets = walletsData.filter(
        (wallet) =>
          wallet.status === 'ACTIVE' &&
          wallet.allowWithdraw !== false &&
          wallet.allowB2C !== false &&
          wallet.WalletType?.code?.toLowerCase() === 'mpesa'
      );
      setWallets(availableWallets);
      if (Array.isArray(transactionData)) setTransactions(transactionData);

      const queryWalletId = searchParams.get('walletId');
      const fromQuery = availableWallets.find((wallet) => wallet.id === queryWalletId);
      setForm((prev) => {
        // A carteira da URL só é aplicada no carregamento inicial, não na sincronização
        if (!silent && fromQuery) return { ...prev, walletId: fromQuery.id };
        if (!availableWallets.some((wallet) => wallet.id === prev.walletId)) {
          return { ...prev, walletId: availableWallets[0]?.id || '' };
        }
        return prev;
      });
    } catch (err) {
      console.error(err);
      if (!silent) {
        notify({
          type: 'error',
          title: 'Erro ao carregar carteiras',
          message: err.message || 'Não foi possível carregar as carteiras para levantamento.'
        });
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [authRequest, notify, searchParams]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Sincronização automática: o formulário (carteira, valor, telefone, nota) é preservado
  useAutoRefresh(() => loadData(true));

  const selectedWallet = wallets.find((wallet) => wallet.id === form.walletId);
  const currency = selectedWallet?.currency || 'MZN';
  const feePercent = Number(settings?.withdrawalFeePercent) || 0;
  const minValue = Number(settings?.withdrawalMinValue) || 0;
  const maxValue = Number(settings?.withdrawalMaxValue) || 0;
  const balance = Number(selectedWallet?.balance) || 0;
  const requested = Number(form.amount || 0);
  const fee = feeFor(requested, feePercent);
  const totalRequired = requested > 0 ? Number((requested + fee).toFixed(2)) : 0;
  const maxAmount = maxWithdrawable(balance, feePercent, maxValue);
  const balanceAfter = Number((balance - totalRequired).toFixed(2));

  const recent = useMemo(() => pickRecent(transactions, 'B2C'), [transactions]);
  const recentPhones = useMemo(() => uniquePhones(pickRecent(transactions, 'B2C', 30)), [transactions]);
  const pendingWithdrawals = useMemo(
    () => transactions.filter((tx) => tx.paymentMode === 'B2C' && tx.status === 'pending').length,
    [transactions]
  );

  const amountError = (() => {
    if (!form.amount) return '';
    if (requested <= 0) return 'O valor deve ser maior que zero.';
    if (minValue > 0 && requested < minValue) return `O valor mínimo é ${formatCurrency(minValue, currency)}.`;
    if (maxValue > 0 && requested > maxValue) return `O valor máximo por levantamento é ${formatCurrency(maxValue, currency)}.`;
    if (balance < totalRequired) {
      return `Saldo insuficiente: com a taxa são precisos ${formatCurrency(totalRequired, currency)}. Pode levantar até ${formatCurrency(maxAmount, currency)}.`;
    }
    return '';
  })();
  const phoneError = mpesaPhoneError(form.phone);
  const showPhoneError = phoneError && (phoneTouched || localPhone(form.phone).length >= 9);
  const ready = selectedWallet && requested > 0 && form.phone && !amountError && !phoneError;

  const handleSubmit = async (event) => {
    event.preventDefault();
    setPhoneTouched(true);
    if (submitting || !ready) return;
    if (!password) {
      notify({ type: 'error', title: 'Confirme a sua senha', message: 'Introduza a senha de acesso à plataforma para autorizar o levantamento.' });
      return;
    }

    try {
      setSubmitting(true);
      setResult(null);
      const response = await authRequest('/api/withdrawals', {
        method: 'POST',
        body: {
          walletId: form.walletId,
          amount: requested,
          phone: localPhone(form.phone),
          note: form.note,
          password
        }
      });

      setResult({ ...response, amount: requested, phone: localPhone(form.phone) });
      setForm((prev) => ({ walletId: prev.walletId, amount: '', phone: '', note: '' }));
      setPhoneTouched(false);
      await loadData(true);
    } catch (err) {
      console.error(err);
      notify({
        type: 'error',
        title: 'Levantamento não efetuado',
        message: err.message || 'Não foi possível enviar o pedido de levantamento.'
      });
      loadData(true);
    } finally {
      setPassword('');
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageIntro
        eyebrow="Levantar (B2C)"
        title="Levantar dinheiro"
        description="Transfira saldo de uma carteira para um número M-Pesa. A taxa da plataforma é descontada do saldo, não do valor enviado."
        steps={[
          'Escolha a carteira de onde sai o dinheiro.',
          'Indique o valor e o número M-Pesa que vai receber.',
          'Confirme com a sua senha. O M-Pesa envia o valor de imediato.'
        ]}
      />

      {pendingWithdrawals > 0 && !result && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          Tem {pendingWithdrawals} {pendingWithdrawals === 1 ? 'levantamento a aguardar' : 'levantamentos a aguardar'} confirmação do M-Pesa.
          O saldo correspondente está reservado. Não repita esses levantamentos.
        </div>
      )}

      <ResultPanel
        result={result}
        onClose={() => setResult(null)}
        successTitle="Levantamento concluído"
        successText="O M-Pesa confirmou a transferência para o número indicado."
        pendingTitle="Levantamento em confirmação"
        pendingText="O saldo está reservado. Aguarde a confirmação e não repita o levantamento."
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <form
          onSubmit={handleSubmit}
          noValidate
          className="order-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800 sm:p-6 lg:order-1"
        >
          <fieldset disabled={submitting} className="space-y-5">
            <div>
              <div className="flex items-end justify-between gap-3">
                <label htmlFor="b2c-amount" className="block text-sm font-semibold text-slate-800 dark:text-slate-200">
                  Valor a enviar
                </label>
                {selectedWallet && maxAmount > 0 && (
                  <button
                    type="button"
                    onClick={() => setField('amount', maxAmount.toFixed(2))}
                    className="text-xs font-semibold text-brand-600 hover:underline"
                  >
                    Levantar o máximo ({formatCurrency(maxAmount, currency)})
                  </button>
                )}
              </div>
              <div className="relative mt-1.5">
                <input
                  id="b2c-amount"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  value={form.amount}
                  onChange={(event) => setField('amount', event.target.value)}
                  placeholder="0,00"
                  aria-invalid={Boolean(amountError)}
                  aria-describedby="b2c-amount-help"
                  className={`${inputClass} ${amountError ? inputBad : inputOk} pr-14 text-lg font-semibold`}
                />
                <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-400">MZN</span>
              </div>
              <p id="b2c-amount-help" className={`mt-1 text-xs ${amountError ? 'text-rose-600' : 'text-slate-500 dark:text-slate-400'}`}>
                {amountError || [
                  minValue > 0 && `Mínimo ${formatCurrency(minValue, currency)}`,
                  maxValue > 0 && `máximo ${formatCurrency(maxValue, currency)} por levantamento`
                ].filter(Boolean).join(' · ') || 'Valor que chega ao número M-Pesa.'}
              </p>
              <QuickAmounts
                amounts={QUICK_AMOUNTS.filter((value) => value <= maxAmount && (!maxValue || value <= maxValue))}
                current={form.amount}
                onPick={(value) => setField('amount', value)}
              />
            </div>

            <div>
              <label htmlFor="b2c-phone" className="block text-sm font-semibold text-slate-800 dark:text-slate-200">
                Número M-Pesa que recebe
              </label>
              <div className="relative mt-1.5">
                <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm text-slate-400">+258</span>
                <input
                  id="b2c-phone"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel-national"
                  value={form.phone}
                  onChange={(event) => setField('phone', event.target.value)}
                  onBlur={() => setPhoneTouched(true)}
                  placeholder="84 123 4567"
                  aria-invalid={Boolean(showPhoneError)}
                  aria-describedby="b2c-phone-help"
                  className={`${inputClass} ${showPhoneError ? inputBad : inputOk} pl-16 font-mono`}
                />
              </div>
              <p id="b2c-phone-help" className={`mt-1 text-xs ${showPhoneError ? 'text-rose-600' : 'text-slate-500 dark:text-slate-400'}`}>
                {showPhoneError ? phoneError : 'Confirme o número: transferências enviadas não podem ser anuladas.'}
              </p>
              <RecentPhones phones={recentPhones} onPick={(value) => { setField('phone', value); setPhoneTouched(true); }} label="Usados antes" />
            </div>

            <div>
              <label htmlFor="b2c-note" className="block text-sm font-semibold text-slate-800 dark:text-slate-200">
                Observação <span className="font-normal text-slate-400">(opcional)</span>
              </label>
              <input
                id="b2c-note"
                type="text"
                maxLength={200}
                value={form.note}
                onChange={(event) => setField('note', event.target.value)}
                placeholder="Ex.: pagamento a fornecedor"
                className={`${inputClass} ${inputOk} mt-1.5`}
              />
            </div>

            {/* Resumo */}
            <div aria-live="polite" className="rounded-xl bg-slate-50 p-4 dark:bg-slate-900">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Resumo</p>
              <dl className="mt-2 space-y-1.5 text-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-600 dark:text-slate-300">Saldo disponível</dt>
                  <dd className="text-slate-900 dark:text-white">{selectedWallet ? formatCurrency(balance, currency) : '—'}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-600 dark:text-slate-300">
                    Enviado para {form.phone && !phoneError ? formatPhone(form.phone) : 'o M-Pesa'}
                  </dt>
                  <dd className="text-slate-900 dark:text-white">{formatCurrency(requested, currency)}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-600 dark:text-slate-300">Taxa da plataforma ({feePercent}%)</dt>
                  <dd className="text-slate-600 dark:text-slate-300">+ {formatCurrency(fee, currency)}</dd>
                </div>
                <div className="flex justify-between gap-3 border-t border-slate-200 pt-2 dark:border-slate-700">
                  <dt className="font-semibold text-slate-900 dark:text-white">Total debitado da carteira</dt>
                  <dd className="text-base font-bold text-slate-900 dark:text-white">{formatCurrency(totalRequired, currency)}</dd>
                </div>
                {selectedWallet && requested > 0 && (
                  <div className="flex justify-between gap-3 text-xs">
                    <dt className="text-slate-500">Saldo depois do levantamento</dt>
                    <dd className={balanceAfter < 0 ? 'font-semibold text-rose-600' : 'text-slate-600 dark:text-slate-300'}>{formatCurrency(balanceAfter, currency)}</dd>
                  </div>
                )}
              </dl>
            </div>

            {/* Autorização */}
            <div>
              <label htmlFor="withdrawal-password" className="block text-sm font-semibold text-slate-800 dark:text-slate-200">
                Senha de acesso à plataforma
              </label>
              <div className="relative mt-1.5">
                <input
                  id="withdrawal-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  aria-describedby="withdrawal-password-help"
                  placeholder="A senha com que entra na plataforma"
                  className={`${inputClass} ${inputOk} pr-20`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-white"
                >
                  {showPassword ? 'Ocultar' : 'Mostrar'}
                </button>
              </div>
              <p id="withdrawal-password-help" className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Não é o código enviado por email nem o PIN do M-Pesa.
              </p>
            </div>

            <button
              type="submit"
              disabled={submitting || !ready || !password}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-3.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-brand-600 dark:hover:bg-brand-700"
            >
              {submitting ? (
                <>
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" aria-hidden="true" />
                  A enviar para o M-Pesa...
                </>
              ) : ready ? (
                `Enviar ${formatCurrency(requested, currency)} para ${formatPhone(form.phone)}`
              ) : (
                'Levantar'
              )}
            </button>
            <p className="text-center text-xs text-slate-500 dark:text-slate-400">
              Se o M-Pesa recusar, o valor e a taxa voltam à carteira. Se a resposta demorar, aguarde a confirmação.
            </p>
          </fieldset>
        </form>

        <div className="order-1 space-y-4 lg:order-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800 sm:p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">Levantar da carteira</h2>
              <span className="text-xs text-slate-500">{wallets.length} disponíve{wallets.length === 1 ? 'l' : 'is'}</span>
            </div>
            <WalletPicker
              wallets={wallets}
              selectedId={form.walletId}
              onSelect={(id) => setField('walletId', id)}
              loading={loading}
              label="Carteira de onde sai o dinheiro"
              emptyMessage="Precisa de uma carteira M-Pesa ativa com levantamentos permitidos. A conta também tem de estar verificada (KYC)."
            />
          </div>
          {selectedWallet && (
            <div className="rounded-2xl bg-gradient-to-br from-slate-800 to-slate-900 p-4 text-white shadow-sm sm:p-5">
              <p className="text-xs font-medium text-slate-300">Pode levantar até</p>
              <p className="mt-1 text-2xl font-bold">{formatCurrency(maxAmount, currency)}</p>
              <p className="mt-1 text-xs text-slate-400">Saldo {formatCurrency(balance, currency)} menos a taxa de {feePercent}%</p>
            </div>
          )}
        </div>
      </div>

      <RecentOperations
        title="Últimos levantamentos"
        transactions={recent}
        loading={loading}
        emptyText="Ainda não fez levantamentos."
        repeatLabel="Repetir"
        onRepeat={(tx) => {
          setForm((prev) => ({ ...prev, amount: String(tx.amount), phone: localPhone(tx.phone) }));
          setPhoneTouched(true);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
      />
    </div>
  );
}

export default Withdrawals;
