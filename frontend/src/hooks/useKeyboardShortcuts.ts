import * as React from 'react';
import { useNavigate } from 'react-router-dom';

import { useAppState } from '@/stores/appStore';

const G_SEQUENCE_TIMEOUT_MS = 800;

const G_NAVIGATION_MAP: Record<string, string> = {
  d: '/',
  a: '/accounts',
  l: '/transactions',
  c: '/cards',
  b: '/budgets',
  r: '/reports',
};

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tagName = target.tagName.toLowerCase();
  if (tagName === 'input' || tagName === 'textarea' || tagName === 'select') {
    return true;
  }
  return target.isContentEditable;
}

export interface UseKeyboardShortcutsOptions {
  commandPaletteOpen?: boolean;
  setCommandPaletteOpen?: React.Dispatch<React.SetStateAction<boolean>>;
  shortcutsModalOpen?: boolean;
  setShortcutsModalOpen?: React.Dispatch<React.SetStateAction<boolean>>;
}

export function useKeyboardShortcuts(
  options: UseKeyboardShortcutsOptions = {},
): void {
  const {
    commandPaletteOpen = false,
    setCommandPaletteOpen,
    shortcutsModalOpen = false,
    setShortcutsModalOpen,
  } = options;

  const navigate = useNavigate();
  const {
    goToPrevMonth,
    goToNextMonth,
    goToCurrentMonth,
    searchQuery,
    setSearchQuery,
    quickCreateOpen,
    setQuickCreateOpen,
    calculatorOpen,
    setCalculatorOpen,
    toggleCalculator,
    transactionDrawerOpen,
    setTransactionDrawerOpen,
    openTransactionDrawer,
    openCardExpenseDrawer,
    togglePrivacyMode,
  } = useAppState();

  const awaitingGTargetRef = React.useRef<boolean>(false);
  const gTimeoutRef = React.useRef<number | null>(null);

  const clearGSequence = React.useCallback(() => {
    awaitingGTargetRef.current = false;
    if (gTimeoutRef.current !== null) {
      window.clearTimeout(gTimeoutRef.current);
      gTimeoutRef.current = null;
    }
  }, []);

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        clearGSequence();
        if (commandPaletteOpen) {
          event.preventDefault();
          setCommandPaletteOpen?.(false);
          return;
        }
        if (shortcutsModalOpen) {
          event.preventDefault();
          setShortcutsModalOpen?.(false);
          return;
        }
        if (transactionDrawerOpen) {
          event.preventDefault();
          setTransactionDrawerOpen(false);
          return;
        }
        if (quickCreateOpen) {
          event.preventDefault();
          setQuickCreateOpen(false);
          return;
        }
        if (calculatorOpen) {
          event.preventDefault();
          setCalculatorOpen(false);
          return;
        }
        if (searchQuery) {
          event.preventDefault();
          setSearchQuery('');
        }
        if (
          document.activeElement instanceof HTMLElement &&
          document.activeElement.id === 'topbar-search-input'
        ) {
          document.activeElement.blur();
        }
        return;
      }

      // Toggle Command Palette globally with Ctrl+K / Cmd+K
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        clearGSequence();
        if (setCommandPaletteOpen) {
          setShortcutsModalOpen?.(false);
          setCommandPaletteOpen((prev) => !prev);
          return;
        }
        const searchInput = document.getElementById('topbar-search-input');
        if (searchInput instanceof HTMLInputElement) {
          searchInput.focus();
          searchInput.select();
        }
        return;
      }

      if (isEditableElement(event.target)) {
        return;
      }

      const hasBlockingModal =
        commandPaletteOpen || shortcutsModalOpen || quickCreateOpen;

      // Toggle Quick Calculator with Shift+K (funciona também ao lado do TransactionDrawer)
      if (
        event.shiftKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !hasBlockingModal &&
        event.key.toLowerCase() === 'k'
      ) {
        event.preventDefault();
        clearGSequence();
        toggleCalculator();
        return;
      }

      const hasBlockingOverlay = hasBlockingModal || transactionDrawerOpen;

      // Month navigation with Alt + ArrowLeft / ArrowRight
      if (
        event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey &&
        !hasBlockingOverlay
      ) {
        if (event.key === 'ArrowLeft') {
          event.preventDefault();
          clearGSequence();
          goToPrevMonth();
          return;
        }
        if (event.key === 'ArrowRight') {
          event.preventDefault();
          clearGSequence();
          goToNextMonth();
          return;
        }
      }

      // Ignore remaining shortcuts if modifier keys are held or a modal/drawer is open
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        hasBlockingOverlay
      ) {
        return;
      }

      if (event.key === '?') {
        event.preventDefault();
        clearGSequence();
        setShortcutsModalOpen?.(true);
        return;
      }

      const key = event.key.toLowerCase();

      if (event.shiftKey && key === 'i') {
        event.preventDefault();
        clearGSequence();
        openTransactionDrawer('income');
        return;
      }

      if (event.shiftKey && key === 't') {
        event.preventDefault();
        clearGSequence();
        openTransactionDrawer('transfer');
        return;
      }

      if (event.shiftKey && key === 'c') {
        event.preventDefault();
        clearGSequence();
        openCardExpenseDrawer(null);
        return;
      }

      if (event.shiftKey && key === 'p') {
        event.preventDefault();
        clearGSequence();
        togglePrivacyMode();
        return;
      }

      // Handle second key of `G` navigation chord
      if (awaitingGTargetRef.current) {
        const destination = G_NAVIGATION_MAP[key];
        clearGSequence();
        if (destination) {
          event.preventDefault();
          navigate(destination);
          return;
        }
      }

      if (key === 'g' && !event.shiftKey) {
        awaitingGTargetRef.current = true;
        if (gTimeoutRef.current !== null) {
          window.clearTimeout(gTimeoutRef.current);
        }
        gTimeoutRef.current = window.setTimeout(() => {
          awaitingGTargetRef.current = false;
          gTimeoutRef.current = null;
        }, G_SEQUENCE_TIMEOUT_MS);
        return;
      }

      if (event.key === '[') {
        event.preventDefault();
        goToPrevMonth();
        return;
      }

      if (event.key === ']') {
        event.preventDefault();
        goToNextMonth();
        return;
      }

      if (key === 't' && !event.shiftKey) {
        event.preventDefault();
        goToCurrentMonth();
        return;
      }

      if (key === 'n' && !event.shiftKey) {
        event.preventDefault();
        setQuickCreateOpen(true);
        return;
      }

      if (event.key === '/') {
        event.preventDefault();
        const searchInput = document.getElementById('topbar-search-input');
        if (searchInput instanceof HTMLInputElement) {
          searchInput.focus();
          searchInput.select();
        } else {
          setCommandPaletteOpen?.(true);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      clearGSequence();
    };
  }, [
    calculatorOpen,
    clearGSequence,
    commandPaletteOpen,
    goToCurrentMonth,
    goToNextMonth,
    goToPrevMonth,
    navigate,
    openCardExpenseDrawer,
    openTransactionDrawer,
    quickCreateOpen,
    searchQuery,
    setCalculatorOpen,
    setCommandPaletteOpen,
    setQuickCreateOpen,
    setSearchQuery,
    setShortcutsModalOpen,
    setTransactionDrawerOpen,
    shortcutsModalOpen,
    toggleCalculator,
    togglePrivacyMode,
    transactionDrawerOpen,
  ]);
}
