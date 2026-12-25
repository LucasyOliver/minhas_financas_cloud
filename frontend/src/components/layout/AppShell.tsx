import * as React from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { CloudDownload, X } from 'lucide-react';

import { QuickActionDialog } from '@/components/layout/QuickActionDialog';
import { Sidebar } from '@/components/layout/Sidebar';
import { Topbar } from '@/components/layout/Topbar';
import { CommandPalette } from '@/components/shared/CommandPalette';
import { QuickCalculatorPopover } from '@/components/shared/QuickCalculatorPopover';
import { ScrollToTopButton } from '@/components/shared/ScrollToTopButton';
import { ShortcutsModal } from '@/components/shared/ShortcutsModal';
import { ToastProvider } from '@/components/shared/ToastProvider';
import { TransactionDrawer } from '@/components/transactions/TransactionDrawer';
import { Button } from '@/components/ui/button';
import { useSyncStatus } from '@/hooks/useBackups';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { useProfiles } from '@/hooks/useProfiles';
import { useAppState } from '@/stores/appStore';

const LAST_ROUTE_STORAGE_KEY = 'mf_last_route';
const SESSION_RESUMED_STORAGE_KEY = 'mf_session_resumed';

const RESUMABLE_PATHS = new Set<string>([
  '/',
  '/accounts',
  '/transactions',
  '/cards',
  '/budgets',
  '/analytics',
  '/market',
  '/reports',
  '/categories',
  '/tags',
  '/loans',
  '/notes',
  '/settings',
]);

const ONE_SHOT_SEARCH_PARAMS = [
  'new',
  'breakdown',
  'balanceConfig',
  'customize',
] as const;

function sanitizeResumableRoute(pathname: string, search: string): string | null {
  if (!RESUMABLE_PATHS.has(pathname)) {
    return null;
  }

  const params = new URLSearchParams(search);
  for (const key of ONE_SHOT_SEARCH_PARAMS) {
    params.delete(key);
  }

  const cleanedSearch = params.toString();
  return cleanedSearch ? `${pathname}?${cleanedSearch}` : pathname;
}

function parseSavedRoute(raw: string | null): string | null {
  if (!raw || !raw.startsWith('/')) {
    return null;
  }
  try {
    const parsed = new URL(raw, window.location.origin);
    if (parsed.origin !== window.location.origin) {
      return null;
    }
    return sanitizeResumableRoute(parsed.pathname, parsed.search);
  } catch {
    return null;
  }
}

export function AppShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const mainRef = React.useRef<HTMLElement | null>(null);
  const pendingResumeRef = React.useRef<string | null>(null);
  const {
    activeProfileId,
    setActiveProfileId,
    setShowPercentagesInPrivacy,
    setSearchQuery,
    transactionDrawerOpen,
    transactionDrawerType,
    transactionDrawerAccountId,
    transactionDrawerCardId,
    transactionDrawerUseCard,
    transactionDrawerDuplicateFrom,
    setTransactionDrawerOpen,
  } = useAppState();
  const { data: profiles } = useProfiles(false);
  const { data: syncStatus } = useSyncStatus();
  const lastSyncedPrivacyPrefRef = React.useRef<string | null>(null);

  const [mobileSidebarOpen, setMobileSidebarOpen] =
    React.useState<boolean>(false);
  const [dismissedRemoteKey, setDismissedRemoteKey] = React.useState<
    string | null
  >(null);
  const [commandPaletteOpen, setCommandPaletteOpen] =
    React.useState<boolean>(false);
  const [shortcutsModalOpen, setShortcutsModalOpen] =
    React.useState<boolean>(false);

  const remoteBannerKey =
    syncStatus?.latest_remote?.filename ??
    syncStatus?.latest_remote?.created_at ??
    'remote_newer';

  const showRemoteNewerBanner =
    syncStatus?.state === 'remote_newer' &&
    dismissedRemoteKey !== remoteBannerKey;

  // Close mobile sidebar drawer on route navigation
  React.useEffect(() => {
    setMobileSidebarOpen(false);
  }, [location.pathname, location.hash]);

  // Close mobile sidebar drawer on Escape key
  React.useEffect(() => {
    if (!mobileSidebarOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileSidebarOpen]);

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

  // Keep appStore.showPercentagesInPrivacy synced with active profile preferences
  React.useEffect(() => {
    if (!profiles || profiles.length === 0 || activeProfileId === null) {
      return;
    }
    const activeProfile = profiles.find((p) => p.id === activeProfileId);
    if (!activeProfile?.preferences) {
      return;
    }
    const prefVal = activeProfile.preferences.show_percentages_in_privacy;
    const syncKey = `${activeProfile.id}:${String(prefVal)}`;
    if (lastSyncedPrivacyPrefRef.current !== syncKey) {
      lastSyncedPrivacyPrefRef.current = syncKey;
      setShowPercentagesInPrivacy(prefVal);
    }
  }, [profiles, activeProfileId, setShowPercentagesInPrivacy]);

  // Reset contextual search when navigating to another page
  React.useEffect(() => {
    setSearchQuery('');
  }, [location.pathname, setSearchQuery]);

  // "Continuar de onde parei": resume last valid route once per session when opening on '/',
  // and persist subsequent valid routes to localStorage.
  React.useEffect(() => {
    let alreadyResumed = false;
    try {
      alreadyResumed =
        window.sessionStorage.getItem(SESSION_RESUMED_STORAGE_KEY) === '1';
    } catch {
      alreadyResumed = true;
    }

    if (!alreadyResumed) {
      try {
        window.sessionStorage.setItem(SESSION_RESUMED_STORAGE_KEY, '1');
      } catch {
        // Ignore sessionStorage errors
      }

      if (location.pathname === '/') {
        let savedRaw: string | null = null;
        try {
          savedRaw = window.localStorage.getItem(LAST_ROUTE_STORAGE_KEY);
        } catch {
          savedRaw = null;
        }
        const savedRoute = parseSavedRoute(savedRaw);
        if (savedRoute && savedRoute !== '/') {
          pendingResumeRef.current = savedRoute;
          navigate(savedRoute, { replace: true });
          return;
        }
      }
    }

    if (pendingResumeRef.current !== null) {
      const currentClean = sanitizeResumableRoute(
        location.pathname,
        location.search,
      );
      if (currentClean === pendingResumeRef.current) {
        pendingResumeRef.current = null;
      } else {
        return;
      }
    }

    const routeToSave = sanitizeResumableRoute(
      location.pathname,
      location.search,
    );
    if (routeToSave) {
      try {
        window.localStorage.setItem(LAST_ROUTE_STORAGE_KEY, routeToSave);
      } catch {
        // Ignore localStorage errors
      }
    }
  }, [location.pathname, location.search, navigate]);

  return (
    <ToastProvider>
      <div className="flex h-screen flex-col overflow-hidden bg-[var(--surface-canvas)] text-slate-900 dark:text-slate-100">
        <Topbar
          mobileMenuOpen={mobileSidebarOpen}
          onToggleMobileMenu={() => setMobileSidebarOpen((prev) => !prev)}
        />
        {showRemoteNewerBanner && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-200/80 bg-blue-50/90 px-4 py-2 text-xs text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/50 dark:text-blue-100"
          >
            <div className="flex min-w-0 items-center gap-2">
              <CloudDownload className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
              <p className="truncate font-medium">
                Backup mais recente encontrado na nuvem
                {syncStatus?.latest_remote?.device_name
                  ? ` (enviado por ${syncStatus.latest_remote.device_name})`
                  : ''}
                . Importe para manter este dispositivo atualizado.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                className="h-7 px-2.5 text-xs"
                onClick={() => navigate('/settings#cloud-sync')}
              >
                Abrir Sincronização
              </Button>
              <button
                type="button"
                onClick={() => setDismissedRemoteKey(remoteBannerKey)}
                aria-label="Dispensar aviso de sincronização"
                title="Dispensar"
                className="flex h-7 w-7 items-center justify-center rounded-md text-blue-700 transition-colors hover:bg-blue-100 dark:text-blue-300 dark:hover:bg-blue-900/60 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <Sidebar
            mobileOpen={mobileSidebarOpen}
            onMobileClose={() => setMobileSidebarOpen(false)}
          />
          <main
            ref={mainRef}
            className="flex-1 overflow-y-auto bg-[var(--surface-canvas)] p-4 md:p-6"
          >
            <Outlet />
          </main>
        </div>
        <ScrollToTopButton targetRef={mainRef} />
        <QuickActionDialog />
        <TransactionDrawer
          open={transactionDrawerOpen}
          onOpenChange={setTransactionDrawerOpen}
          initialType={transactionDrawerType}
          defaultAccountId={transactionDrawerAccountId}
          defaultCardId={transactionDrawerCardId}
          initialUseCreditCard={transactionDrawerUseCard}
          duplicateFrom={transactionDrawerDuplicateFrom}
        />
        <QuickCalculatorPopover />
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
