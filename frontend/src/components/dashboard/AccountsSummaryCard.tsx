import { MoreHorizontal, Wallet } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { EmptyState } from '@/components/shared/EmptyState';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  SubCard,
} from '@/components/ui/card';
import { AccountIcon } from '@/pages/Accounts/AccountFormDialog';
import type { AccountSummaryOut, AccountsTotalsOut } from '@/types/accounts';

interface AccountsSummaryCardProps {
  accounts: AccountSummaryOut[];
  totals: AccountsTotalsOut;
}

export function AccountsSummaryCard({
  accounts,
  totals,
}: AccountsSummaryCardProps) {
  const navigate = useNavigate();

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle>Contas</CardTitle>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={() => navigate('/accounts')}
          title="Ver todas as contas"
          aria-label="Ver todas as contas"
        >
          <MoreHorizontal className="h-4 w-4 text-slate-500 dark:text-slate-400" />
        </Button>
      </CardHeader>

      <CardContent className="space-y-3 pt-1">
        {accounts.length === 0 ? (
          <EmptyState
            compact
            domain="accounts"
            icon={<Wallet className="h-5 w-5" />}
            title="Nenhuma conta ativa"
            description="Cadastre uma conta neste perfil para acompanhar saldos e movimentações."
            actionLabel="Cadastrar conta"
            onAction={() => navigate('/accounts?new=1')}
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[var(--border-hairline)] text-xs font-medium text-[var(--text-secondary)]">
                    <th className="py-2.5 pr-3 text-left font-medium">
                      Descrição
                    </th>
                    <th className="px-3 py-2.5 text-right font-medium">
                      Receitas
                    </th>
                    <th className="px-3 py-2.5 text-right font-medium">
                      Despesas
                    </th>
                    <th className="px-3 py-2.5 text-right font-medium">
                      Saldo
                    </th>
                    <th className="py-2.5 pl-3 text-right font-medium">
                      Previsto
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {accounts.map((account) => (
                    <tr
                      key={account.id}
                      onClick={() =>
                        navigate(`/transactions?account_id=${account.id}`)
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          navigate(`/transactions?account_id=${account.id}`);
                        }
                      }}
                      tabIndex={0}
                      role="button"
                      className="group transition-colors hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none dark:hover:bg-slate-800/50 dark:focus-visible:bg-slate-800/50 cursor-pointer"
                    >
                      <td className="py-3 pr-3">
                        <div className="flex items-center gap-3">
                          <span
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white shadow-2xs"
                            style={{
                              backgroundColor: account.color || '#2563EB',
                            }}
                          >
                            <AccountIcon
                              name={account.icon}
                              className="h-4 w-4"
                            />
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate font-medium text-slate-800 group-hover:text-blue-600 dark:text-slate-100 dark:group-hover:text-blue-400">
                                {account.name}
                              </span>
                              {account.is_default && (
                                <span
                                  title="Conta padrão"
                                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500"
                                />
                              )}
                            </div>
                            {!account.include_in_balance && (
                              <span className="text-[11px] text-slate-400 dark:text-slate-500">
                                Fora do saldo geral
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap text-slate-700 dark:text-slate-300">
                        <MoneyValue
                          cents={account.income_cents}
                          size="sm"
                          tone="inherit"
                        />
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap text-slate-700 dark:text-slate-300">
                        <MoneyValue
                          cents={account.expense_cents}
                          size="sm"
                          tone="inherit"
                        />
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">
                        <MoneyValue
                          cents={account.current_balance_cents}
                          size="sm"
                          tone={
                            account.current_balance_cents < 0
                              ? 'expense'
                              : 'default'
                          }
                        />
                      </td>
                      <td className="py-3 pl-3 text-right whitespace-nowrap text-slate-700 dark:text-slate-300">
                        <MoneyValue
                          cents={account.projected_balance_cents}
                          size="sm"
                          tone={
                            account.projected_balance_cents < 0
                              ? 'expense'
                              : 'inherit'
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Bloco consolidado de totais em SubCard */}
            <SubCard className="grid grid-cols-2 gap-3 px-3.5 py-2.5 sm:grid-cols-4">
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                  Total receitas
                </p>
                <MoneyValue
                  cents={totals.income_effective_cents}
                  size="sm"
                  tone="income"
                  className="mt-0.5 max-w-full truncate"
                />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                  Total despesas
                </p>
                <MoneyValue
                  cents={totals.expense_effective_cents}
                  size="sm"
                  tone="expense"
                  className="mt-0.5 max-w-full truncate"
                />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                  Saldo total
                </p>
                <MoneyValue
                  cents={totals.current_balance_cents}
                  size="sm"
                  tone={
                    totals.current_balance_cents < 0 ? 'expense' : 'balance'
                  }
                  className="mt-0.5 max-w-full truncate"
                />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                  Previsto total
                </p>
                <MoneyValue
                  cents={totals.projected_balance_cents}
                  size="sm"
                  tone={
                    totals.projected_balance_cents < 0 ? 'expense' : 'default'
                  }
                  className="mt-0.5 max-w-full truncate"
                />
              </div>
            </SubCard>
          </>
        )}
      </CardContent>
    </Card>
  );
}
