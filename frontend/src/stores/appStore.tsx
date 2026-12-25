import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { getStoredProfileId, setStoredProfileId } from '@/api/client';

export type ThemeMode = 'light' | 'dark';

interface AppStateContextValue {
  activeProfileId: number | null;
  setActiveProfileId: (id: number) => void;
  year: number;
  month: number;
  goToPrevMonth: () => void;
  goToNextMonth: () => void;
  goToCurrentMonth: () => void;
  theme: ThemeMode;
  toggleTheme: () => void;
  privacyMode: boolean;
  setPrivacyMode: (enabled: boolean) => void;
  togglePrivacyMode: () => void;
  showPercentagesInPrivacy: boolean;
  setShowPercentagesInPrivacy: (enabled: boolean) => void;
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  quickCreateOpen: boolean;
  setQuickCreateOpen: (open: boolean) => void;
  transactionDrawerOpen: boolean;
  transactionDrawerType: 'expense' | 'income' | 'transfer';
  transactionDrawerCardId: number | null;
  transactionDrawerUseCard: boolean;
  setTransactionDrawerOpen: (open: boolean) => void;
  openTransactionDrawer: (type?: 'expense' | 'income' | 'transfer') => void;
  openCardExpenseDrawer: (cardId?: number | null) => void;
}

const AppStateContext = React.createContext<AppStateContextValue | null>(null);

const THEME_STORAGE_KEY = 'mf_theme';
const SIDEBAR_STORAGE_KEY = 'mf_sidebar_collapsed';
const PRIVACY_MODE_STORAGE_KEY = 'mf_privacy_mode';
const PRIVACY_SHOW_PERCENTAGES_STORAGE_KEY = 'mf_privacy_show_percentages';

function readStoredBoolean(key: string, defaultValue: boolean): boolean {
  try {
    const saved = window.localStorage.getItem(key);
    if (saved === null) return defaultValue;
    return saved === 'true';
  } catch {
    return defaultValue;
  }
}

function writeStoredBoolean(key: string, value: boolean): void {
  try {
    window.localStorage.setItem(key, String(value));
  } catch {
    // Ignore localStorage write errors (e.g. private browsing restrictions)
  }
}

export function AppStateProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const now = React.useMemo(() => new Date(), []);

  const [activeProfileId, setActiveProfileIdState] = React.useState<number | null>(() =>
    getStoredProfileId(),
  );
  const [year, setYear] = React.useState<number>(now.getFullYear());
  const [month, setMonth] = React.useState<number>(now.getMonth() + 1);
  const [searchQuery, setSearchQuery] = React.useState<string>('');
  const [quickCreateOpen, setQuickCreateOpen] = React.useState<boolean>(false);
  const [transactionDrawerOpen, setTransactionDrawerOpen] = React.useState<boolean>(false);
  const [transactionDrawerType, setTransactionDrawerType] = React.useState<
    'expense' | 'income' | 'transfer'
  >('expense');
  const [transactionDrawerCardId, setTransactionDrawerCardId] = React.useState<number | null>(
    null,
  );
  const [transactionDrawerUseCard, setTransactionDrawerUseCard] =
    React.useState<boolean>(false);

  const openTransactionDrawer = React.useCallback(
    (type: 'expense' | 'income' | 'transfer' = 'expense') => {
      setQuickCreateOpen(false);
      setTransactionDrawerType(type);
      setTransactionDrawerCardId(null);
      setTransactionDrawerUseCard(false);
      setTransactionDrawerOpen(true);
    },
    [],
  );

  const openCardExpenseDrawer = React.useCallback((cardId: number | null = null) => {
    setQuickCreateOpen(false);
    setTransactionDrawerType('expense');
    setTransactionDrawerCardId(cardId);
    setTransactionDrawerUseCard(true);
    setTransactionDrawerOpen(true);
  }, []);

  const [theme, setTheme] = React.useState<ThemeMode>(() => {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    return saved === 'dark' ? 'dark' : 'light';
  });

  const [sidebarCollapsed, setSidebarCollapsed] = React.useState<boolean>(() => {
    return readStoredBoolean(SIDEBAR_STORAGE_KEY, false);
  });

  const [privacyMode, setPrivacyModeState] = React.useState<boolean>(() => {
    return readStoredBoolean(PRIVACY_MODE_STORAGE_KEY, false);
  });

  const [showPercentagesInPrivacy, setShowPercentagesInPrivacyState] =
    React.useState<boolean>(() => {
      return readStoredBoolean(PRIVACY_SHOW_PERCENTAGES_STORAGE_KEY, true);
    });

  React.useEffect(() => {
    writeStoredBoolean(PRIVACY_MODE_STORAGE_KEY, privacyMode);
  }, [privacyMode]);

  React.useEffect(() => {
    writeStoredBoolean(
      PRIVACY_SHOW_PERCENTAGES_STORAGE_KEY,
      showPercentagesInPrivacy,
    );
  }, [showPercentagesInPrivacy]);

  React.useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  const setActiveProfileId = React.useCallback(
    (id: number) => {
      setStoredProfileId(id);
      setActiveProfileIdState(id);
      queryClient.invalidateQueries({
        predicate: (query) => query.queryKey[0] !== 'profiles',
      });
    },
    [queryClient],
  );

  const goToPrevMonth = React.useCallback(() => {
    setMonth((prev) => {
      if (prev === 1) {
        setYear((y) => y - 1);
        return 12;
      }
      return prev - 1;
    });
  }, []);

  const goToNextMonth = React.useCallback(() => {
    setMonth((prev) => {
      if (prev === 12) {
        setYear((y) => y + 1);
        return 1;
      }
      return prev + 1;
    });
  }, []);

  const goToCurrentMonth = React.useCallback(() => {
    const today = new Date();
    setYear(today.getFullYear());
    setMonth(today.getMonth() + 1);
  }, []);

  const toggleTheme = React.useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const setPrivacyMode = React.useCallback((enabled: boolean) => {
    setPrivacyModeState(enabled);
  }, []);

  const togglePrivacyMode = React.useCallback(() => {
    setPrivacyModeState((prev) => !prev);
  }, []);

  const setShowPercentagesInPrivacy = React.useCallback((enabled: boolean) => {
    setShowPercentagesInPrivacyState(enabled);
  }, []);

  const toggleSidebar = React.useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next));
      return next;
    });
  }, []);

  const value = React.useMemo<AppStateContextValue>(
    () => ({
      activeProfileId,
      setActiveProfileId,
      year,
      month,
      goToPrevMonth,
      goToNextMonth,
      goToCurrentMonth,
      theme,
      toggleTheme,
      privacyMode,
      setPrivacyMode,
      togglePrivacyMode,
      showPercentagesInPrivacy,
      setShowPercentagesInPrivacy,
      sidebarCollapsed,
      toggleSidebar,
      searchQuery,
      setSearchQuery,
      quickCreateOpen,
      setQuickCreateOpen,
      transactionDrawerOpen,
      transactionDrawerType,
      transactionDrawerCardId,
      transactionDrawerUseCard,
      setTransactionDrawerOpen,
      openTransactionDrawer,
      openCardExpenseDrawer,
    }),
    [
      activeProfileId,
      setActiveProfileId,
      year,
      month,
      goToPrevMonth,
      goToNextMonth,
      goToCurrentMonth,
      theme,
      toggleTheme,
      privacyMode,
      setPrivacyMode,
      togglePrivacyMode,
      showPercentagesInPrivacy,
      setShowPercentagesInPrivacy,
      sidebarCollapsed,
      toggleSidebar,
      searchQuery,
      quickCreateOpen,
      transactionDrawerOpen,
      transactionDrawerType,
      transactionDrawerCardId,
      transactionDrawerUseCard,
      openTransactionDrawer,
      openCardExpenseDrawer,
    ],
  );

  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>;
}

export function useAppState(): AppStateContextValue {
  const ctx = React.useContext(AppStateContext);
  if (!ctx) {
    throw new Error('useAppState deve ser usado dentro de AppStateProvider');
  }
  return ctx;
}
