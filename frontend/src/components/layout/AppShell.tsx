import * as React from 'react';
import { Outlet, useLocation } from 'react-router-dom';

import { QuickActionDialog } from '@/components/layout/QuickActionDialog';
import { Sidebar } from '@/components/layout/Sidebar';
import { Topbar } from '@/components/layout/Topbar';
import { CommandPalette } from '@/components/shared/CommandPalette';
import { ShortcutsModal } from '@/components/shared/ShortcutsModal';
import { ToastProvider } from '@/components/shared/ToastProvider';
import { TransactionDrawer } from '@/components/transactions/TransactionDrawer';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { useProfiles } from '@/hooks/useProfiles';
import { useAppState } from '@/stores/appStore';

export function AppShell() {
  const location = useLocation();
  const {
    activeProfileId,
    setActiveProfileId,
    setSearchQuery,
    transactionDrawerOpen,
    transactionDrawerType,
    transactionDrawerCardId,
    transactionDrawerUseCard,
    setTransactionDrawerOpen,
  } = useAppState();
  const { data: profiles } = useProfiles(false);

  const [commandPaletteOpen, setCommandPaletteOpen] =
    React.useState<boolean>(false);
  const [shortcutsModalOpen, setShortcutsModalOpen] =
    React.useState<boolean>(false);

  useKeyboardShortcuts({
    commandPaletteOpen,
    setCommandPaletteOpen,
    shortcutsModalOpen,
    setShortcutsModalOpen,
  });

  // Initialize or repair activeProfileId when profiles load
  React.useEffect(() => {
    if (!profiles || profiles.length === 0) {
      return;
    }

    const exists =
      activeProfileId !== null &&
      profiles.some((profile) => profile.id === activeProfileId);

    if (!exists) {
      const fallback =
        profiles.find((profile) => profile.is_default) ?? profiles[0];
      setActiveProfileId(fallback.id);
    }
  }, [profiles, activeProfileId, setActiveProfileId]);

  // Reset contextual search when navigating to another page
  React.useEffect(() => {
    setSearchQuery('');
  }, [location.pathname, setSearchQuery]);

  return (
    <ToastProvider>
      <div className="flex h-screen flex-col overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <Topbar />
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <Sidebar />
          <main className="flex-1 overflow-y-auto bg-[#F4F6FA] p-6 dark:bg-slate-950">
            <Outlet />
          </main>
        </div>
        <QuickActionDialog />
        <TransactionDrawer
          open={transactionDrawerOpen}
          onOpenChange={setTransactionDrawerOpen}
          initialType={transactionDrawerType}
          defaultCardId={transactionDrawerCardId}
          initialUseCreditCard={transactionDrawerUseCard}
        />
        <CommandPalette
          open={commandPaletteOpen}
          onOpenChange={setCommandPaletteOpen}
          onOpenShortcuts={() => {
            setCommandPaletteOpen(false);
            setShortcutsModalOpen(true);
          }}
        />
        <ShortcutsModal
          open={shortcutsModalOpen}
          onOpenChange={setShortcutsModalOpen}
        />
      </div>
    </ToastProvider>
  );
}
