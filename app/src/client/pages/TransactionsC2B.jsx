import { useCallback, useEffect, useMemo, useState } from 'react';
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

const QUICK_AMOUNTS = [100, 500, 1000, 2500, 5000];

function TransactionsC2B() {
  const { authRequest } = useAuth();
  const { notify } = useNotification();
  const { settings } = useSettings();
  const [wallets, setWallets] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [selectedWalletCode, setSelectedWalletCode] = useState('');
  const [amount, setAmount] = useState('');
  const [phone, setPhone] = useState('');
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);

  const loadData = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const [walletData, transactionData] = await Promise.all([
        authRequest('/api/wallets'),
        authRequest('/api/transactions').catch(() => null)
      ]);
      const filtered = walletData.filter(
        (wallet) =>
          wallet.allowC2B &&
          wallet.status === 'ACTIVE' &&
          wallet.WalletType?.code?.toLowerCase() === 'mpesa'
      );
      setWallets(filtered);
      setSelectedWalletCode((prev) =>
        filtered.some((w) => w.walletCode === prev) ? prev : filtered[0]?.walletCode || ''
      );
      if (Array.isArray(transactionData)) setTransactions(transactionData);
    } catch (err) {
      console.error(err);
      if (!silent) {
        notify({
          type: 'error',
          title: 'Erro ao carregar carteiras',
          message: err.message || 'Não foi possível carregar as suas carteiras para receber pagamentos.'
        });
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [authRequest, notify]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Sincronização automática: carteira escolhida e campos do formulário são preservados
  useAutoRefresh(() => loadData(true));

  const selectedWallet = useMemo(
    () => wallets.find((w) => w.walletCode === selectedWalletCode) || null,
    [wallets, selectedWalletCode]
  );
  const currency = selectedWallet?.currency || 'MZN';
  const recent = useMemo(() => pickRecent(transactions, 'C2B'), [transactions]);
  const recentPhones = useMemo(() => uniquePhones(pickRecent(transactions, 'C2B', 30)), [transactions]);

  const todayReceived = useMemo(() => {
    const today = new Date().toDateString();
    return transactions
      .filter((tx) => tx.paymentMode === 'C2B' && tx.status === 'success' && new Date(tx.createdAt).toDateString() === today)
      .reduce((sum, tx) => sum + Number(tx.amount || 0), 0);
  }, [transactions]);

  // Simulação da taxa da plataforma (percentagem retida no recebimento C2B)
  const c2bFeePercent = Number(settings?.c2bFeePercent) || 0;
  const depositAmount = Number(amount || 0);
  const c2bFeeAmount = depositAmount > 0 ? Number(((depositAmount * c2bFeePercent) / 100).toFixed(2)) : 0;
  const c2bNetAmount = Number((depositAmount - c2bFeeAmount).toFixed(2));

  const amountError = amount && depositAmount <= 0 ? 'O valor deve ser maior que zero.' : '';
  const phoneError = mpesaPhoneError(phone);
  const showPhoneError = phoneError && (phoneTouched || localPhone(phone).length >= 9);
  const canSubmit = selectedWalletCode && depositAmount > 0 && phone && !phoneError && !submitting;

  const handleSubmit = async (event) => {
    event.preventDefault();
    setPhoneTouched(true);
    if (!canSubmit) return;

    try {
      setSubmitting(true);
      setResult(null);
      const response = await authRequest('/api/payments/c2b', {
        method: 'POST',
        body: {
          walletCode: selectedWalletCode,
          amount: depositAmount,
          phone: localPhone(phone)
        }
      });

      const fee = response.transaction?.fee !== undefined ? Number(response.transaction.fee) : c2bFeeAmount;
      setResult({ ...response, amount: depositAmount, phone: localPhone(phone), net: Number((depositAmount - fee).toFixed(2)) });
      setAmount('');
      setPhone('');
      setPhoneTouched(false);
      await loadData(true);
    } catch (err) {
      notify({
        type: 'error',
        title: 'Pagamento não recebido',
        message: err.message || 'Não foi possível concluir o pagamento C2B.'
      });
      loadData(true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageIntro
        eyebrow="Receber (C2B)"
        title="Receber um pagamento"
        description="Cobre um cliente através do M-Pesa. O valor entra na sua carteira assim que o cliente confirmar."
        steps={[
          'Escolha a carteira e indique o valor a cobrar.',
          'Introduza o número M-Pesa do cliente (84 ou 85).',
          'O cliente recebe um pedido no telemóvel e confirma com o PIN.'
        ]}
      />

      <ResultPanel
        result={result}
        onClose={() => setResult(null)}
        successTitle="Pagamento recebido"
        successText={`O M-Pesa confirmou o pagamento. ${formatCurrency(result?.net, currency)} foram creditados na carteira (já sem a taxa).`}
        pendingTitle="A aguardar confirmação do cliente"
        pendingText="O pedido foi enviado. Não repita a cobrança: o estado atualiza nas transações."
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <form
          onSubmit={handleSubmit}
          className="order-2 space-y-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800 sm:p-6 lg:order-1"
          noValidate
        >
          <fieldset disabled={submitting} className="space-y-5">
            <div>
              <label htmlFor="c2b-amount" className="block text-sm font-semibold text-slate-800 dark:text-slate-200">
                Valor a cobrar
              </label>
              <div className="relative mt-1.5">
                <input
                  id="c2b-amount"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  placeholder="0,00"
                  aria-invalid={Boolean(amountError)}
                  className={`${inputClass} ${amountError ? inputBad : inputOk} pr-14 text-lg font-semibold`}
                />
                <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-400">MZN</span>
              </div>
              {amountError && <p className="mt-1 text-xs text-rose-600">{amountError}</p>}
              <QuickAmounts amounts={QUICK_AMOUNTS} current={amount} onPick={setAmount} />
            </div>

            <div>
              <label htmlFor="c2b-phone" className="block text-sm font-semibold text-slate-800 dark:text-slate-200">
                Número M-Pesa do cliente
              </label>
              <div className="relative mt-1.5">
                <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm text-slate-400">+258</span>
                <input
                  id="c2b-phone"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="off"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  onBlur={() => setPhoneTouched(true)}
                  placeholder="84 123 4567"
                  aria-invalid={Boolean(showPhoneError)}
                  aria-describedby="c2b-phone-help"
                  className={`${inputClass} ${showPhoneError ? inputBad : inputOk} pl-16 font-mono`}
                />
              </div>
              <p id="c2b-phone-help" className={`mt-1 text-xs ${showPhoneError ? 'text-rose-600' : 'text-slate-500 dark:text-slate-400'}`}>
                {showPhoneError ? phoneError : 'É neste número que o cliente confirma o pagamento.'}
              </p>
              <RecentPhones phones={recentPhones} onPick={(value) => { setPhone(value); setPhoneTouched(true); }} label="Clientes recentes" />
            </div>

            {/* Resumo */}
            <div aria-live="polite" className="rounded-xl bg-slate-50 p-4 dark:bg-slate-900">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Resumo</p>
              <dl className="mt-2 space-y-1.5 text-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-600 dark:text-slate-300">O cliente paga</dt>
                  <dd className="font-medium text-slate-900 dark:text-white">{formatCurrency(depositAmount, currency)}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-600 dark:text-slate-300">Taxa da plataforma ({c2bFeePercent}%)</dt>
                  <dd className="text-slate-600 dark:text-slate-300">− {formatCurrency(c2bFeeAmount, currency)}</dd>
                </div>
                <div className="flex justify-between gap-3 border-t border-slate-200 pt-2 dark:border-slate-700">
                  <dt className="font-semibold text-slate-900 dark:text-white">Entra na sua carteira</dt>
                  <dd className="text-base font-bold text-emerald-600">{formatCurrency(Math.max(0, c2bNetAmount), currency)}</dd>
                </div>
                {selectedWallet && depositAmount > 0 && (
                  <p className="pt-1 text-xs text-slate-500">
                    Novo saldo previsto em {selectedWallet.walletName || selectedWallet.walletCode}:{' '}
                    <strong className="text-slate-700 dark:text-slate-200">{formatCurrency(Number(selectedWallet.balance || 0) + Math.max(0, c2bNetAmount), currency)}</strong>
                  </p>
                )}
              </dl>
            </div>

            <button
              type="submit"
              disabled={!canSubmit}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" aria-hidden="true" />
                  A aguardar confirmação do cliente...
                </>
              ) : depositAmount > 0 && !phoneError && phone ? (
                `Cobrar ${formatCurrency(depositAmount, currency)} a ${formatPhone(phone)}`
              ) : (
                'Cobrar pagamento'
              )}
            </button>
            {submitting && (
              <p className="text-center text-xs text-slate-500">
                Peça ao cliente para abrir a notificação M-Pesa e introduzir o PIN. Não feche esta página.
              </p>
            )}
          </fieldset>
        </form>

        <div className="order-1 space-y-4 lg:order-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800 sm:p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">Receber na carteira</h2>
              <span className="text-xs text-slate-500">{wallets.length} disponíve{wallets.length === 1 ? 'l' : 'is'}</span>
            </div>
            <WalletPicker
              wallets={wallets}
              selectedId={selectedWalletCode}
              idKey="walletCode"
              onSelect={setSelectedWalletCode}
              loading={loading}
              label="Carteira onde o pagamento entra"
              emptyMessage="Precisa de uma carteira M-Pesa ativa com recebimentos (C2B) permitidos. A conta também tem de estar verificada (KYC)."
            />
          </div>
          <div className="rounded-2xl bg-gradient-to-br from-emerald-600 to-emerald-700 p-4 text-white shadow-sm sm:p-5">
            <p className="text-xs font-medium text-emerald-100">Recebido hoje</p>
            <p className="mt-1 text-2xl font-bold">{formatCurrency(todayReceived)}</p>
          </div>
        </div>
      </div>

      <RecentOperations
        title="Últimos pagamentos recebidos"
        transactions={recent}
        loading={loading}
        emptyText="Ainda não recebeu pagamentos C2B."
        repeatLabel="Cobrar de novo"
        onRepeat={(tx) => {
          setAmount(String(tx.amount));
          setPhone(localPhone(tx.phone));
          setPhoneTouched(true);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
      />
    </div>
  );
}

export default TransactionsC2B;
