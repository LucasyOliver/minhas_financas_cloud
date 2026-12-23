import { MoreHorizontal } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatCentsToBRL } from '@/lib/currency';
import { cn } from '@/lib/utils';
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

      <CardContent className="pt-1">
        {accounts.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Nenhuma conta ativa cadastrada neste perfil.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => navigate('/accounts?new=1')}
            >
              Cadastrar conta
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-xs font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="py-2.5 pr-3 text-left font-medium">
                    Descrição
                  </th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    Receitas
                  </th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    Despesas
                  </th>
                  <th className="px-3 py-2.5 text-right font-medium">Saldo</th>
                  <th className="py-2.5 pl-3 text-right font-medium">
                    Previsto
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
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
                    <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums text-slate-700 dark:text-slate-300">
                      {formatCentsToBRL(account.income_cents)}
                    </td>
                    <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums text-slate-700 dark:text-slate-300">
                      {formatCentsToBRL(account.expense_cents)}
                    </td>
                    <td
                      className={cn(
                        'px-3 py-3 text-right font-semibold whitespace-nowrap tabular-nums',
                        account.current_balance_cents < 0
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-slate-900 dark:text-slate-100',
                      )}
                    >
                      {formatCentsToBRL(account.current_balance_cents)}
                    </td>
                    <td
                      className={cn(
                        'py-3 pl-3 text-right whitespace-nowrap tabular-nums',
                        account.projected_balance_cents < 0
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-slate-700 dark:text-slate-300',
                      )}
                    >
                      {formatCentsToBRL(account.projected_balance_cents)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-slate-200 bg-slate-50/80 font-semibold dark:border-slate-700/80 dark:bg-slate-800/40">
                  <td className="rounded-bl-xl py-3 pr-3 pl-2 text-slate-900 dark:text-slate-100">
                    Total
                  </td>
                  <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums text-slate-900 dark:text-slate-100">
                    {formatCentsToBRL(totals.income_effective_cents)}
                  </td>
                  <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums text-slate-900 dark:text-slate-100">
                    {formatCentsToBRL(totals.expense_effective_cents)}
                  </td>
                  <td
                    className={cn(
                      'px-3 py-3 text-right whitespace-nowrap tabular-nums',
                      totals.current_balance_cents < 0
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-slate-900 dark:text-slate-100',
                    )}
                  >
                    {formatCentsToBRL(totals.current_balance_cents)}
                  </td>
                  <td
                    className={cn(
                      'rounded-br-xl py-3 pr-2 pl-3 text-right whitespace-nowrap tabular-nums',
                      totals.projected_balance_cents < 0
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-slate-900 dark:text-slate-100',
                    )}
                  >
                    {formatCentsToBRL(totals.projected_balance_cents)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
