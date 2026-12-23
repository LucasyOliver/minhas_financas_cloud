import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, ChevronDown, Plus, Settings, User } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Label, Switch } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { useCreateProfile, useProfiles } from '@/hooks/useProfiles';
import { cn } from '@/lib/utils';
import { useAppState } from '@/stores/appStore';

const PROFILE_COLOR_PRESETS = [
  '#2563EB',
  '#059669',
  '#7C3AED',
  '#D97706',
  '#E11D48',
  '#0891B2',
  '#4F46E5',
  '#475569',
];

export function ProfileSelector() {
  const navigate = useNavigate();
  const { activeProfileId, setActiveProfileId } = useAppState();
  const { data: profiles = [], isLoading } = useProfiles(false);
  const createProfile = useCreateProfile();

  const [menuOpen, setMenuOpen] = React.useState(false);
  const [createDialogOpen, setCreateDialogOpen] = React.useState(false);
  const [name, setName] = React.useState('');
  const [color, setColor] = React.useState(PROFILE_COLOR_PRESETS[0]);
  const [isDefault, setIsDefault] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const containerRef = React.useRef<HTMLDivElement | null>(null);

  const activeProfile = React.useMemo(
    () =>
      profiles.find((profile) => profile.id === activeProfileId) ??
      profiles.find((profile) => profile.is_default) ??
      profiles[0] ??
      null,
    [profiles, activeProfileId],
  );

  React.useEffect(() => {
    if (!menuOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const resetCreateForm = () => {
    setName('');
    setColor(PROFILE_COLOR_PRESETS[0]);
    setIsDefault(false);
    setErrorMessage(null);
  };

  const handleOpenCreateDialog = () => {
    setMenuOpen(false);
    resetCreateForm();
    setCreateDialogOpen(true);
  };

  const handleCreateSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setErrorMessage('Informe o nome do perfil.');
      return;
    }

    setErrorMessage(null);
    try {
      const created = await createProfile.mutateAsync({
        name: trimmed,
        color,
        icon: 'user',
        is_default: isDefault,
      });
      setActiveProfileId(created.id);
      setCreateDialogOpen(false);
      resetCreateForm();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Não foi possível criar o perfil.',
      );
    }
  };

  const avatarColor = activeProfile?.color || '#2563EB';

  return (
    <>
      <div ref={containerRef} className="relative">
        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          title="Alternar perfil"
          className={cn(
            'flex h-9 items-center gap-2 rounded-full border border-transparent bg-slate-100/90 pl-1.5 pr-3 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700/80 cursor-pointer',
            menuOpen && 'border-blue-500/40 bg-slate-200/70 dark:bg-slate-700/80',
          )}
        >
          <span
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white shadow-xs"
            style={{ backgroundColor: avatarColor }}
          >
            <User className="h-3.5 w-3.5" />
          </span>
          <span className="max-w-[120px] truncate">
            {isLoading ? 'Carregando...' : (activeProfile?.name ?? 'Pessoal')}
          </span>
          <ChevronDown
            className={cn(
              'h-3.5 w-3.5 text-slate-500 transition-transform dark:text-slate-400',
              menuOpen && 'rotate-180',
            )}
          />
        </button>

        {menuOpen && (
          <div
            role="menu"
            className="absolute right-0 top-full z-40 mt-2 w-60 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Perfis ativos
            </div>

            <div className="max-h-56 space-y-0.5 overflow-y-auto">
              {profiles.map((profile) => {
                const isSelected = profile.id === activeProfile?.id;
                return (
                  <button
                    key={profile.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={isSelected}
                    onClick={() => {
                      setActiveProfileId(profile.id);
                      setMenuOpen(false);
                    }}
                    className={cn(
                      'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors cursor-pointer',
                      isSelected
                        ? 'bg-blue-50 font-medium text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                        : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800',
                    )}
                  >
                    <span
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white"
                      style={{ backgroundColor: profile.color || '#2563EB' }}
                    >
                      {profile.name.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="flex-1 truncate">{profile.name}</span>
                    {profile.is_default && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                        Padrão
                      </span>
                    )}
                    {isSelected && (
                      <Check className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                    )}
                  </button>
                );
              })}

              {profiles.length === 0 && !isLoading && (
                <div className="px-2.5 py-2 text-xs text-slate-500 dark:text-slate-400">
                  Nenhum perfil encontrado.
                </div>
              )}
            </div>

            <div className="my-1.5 border-t border-slate-100 dark:border-slate-800" />

            <button
              type="button"
              role="menuitem"
              onClick={handleOpenCreateDialog}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium text-blue-600 transition-colors hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/50 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Novo perfil</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                navigate('/settings');
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer"
            >
              <Settings className="h-4 w-4" />
              <span>Gerenciar perfis</span>
            </button>
          </div>
        )}
      </div>

      <Dialog
        open={createDialogOpen}
        onOpenChange={setCreateDialogOpen}
        title="Novo perfil"
        description="Separe suas finanças por contexto (ex.: Pessoal, Empresa, Família)."
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="quick-profile-name">Nome do perfil</Label>
            <Input
              id="quick-profile-name"
              placeholder="Ex.: Empresa, Família..."
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoFocus
              maxLength={60}
            />
          </div>

          <div className="space-y-2">
            <Label>Cor de identificação</Label>
            <div className="flex flex-wrap items-center gap-2">
              {PROFILE_COLOR_PRESETS.map((preset) => {
                const selected = color === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setColor(preset)}
                    aria-label={`Selecionar cor ${preset}`}
                    className={cn(
                      'flex h-7 w-7 items-center justify-center rounded-full transition-transform hover:scale-105 cursor-pointer',
                      selected && 'ring-2 ring-slate-900 ring-offset-2 dark:ring-slate-100 dark:ring-offset-slate-900',
                    )}
                    style={{ backgroundColor: preset }}
                  >
                    {selected && <Check className="h-3.5 w-3.5 text-white" />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2.5 dark:border-slate-800">
            <div>
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                Definir como padrão
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Abrir este perfil automaticamente ao iniciar.
              </p>
            </div>
            <Switch
              id="quick-profile-default"
              checked={isDefault}
              onCheckedChange={setIsDefault}
            />
          </div>

          {errorMessage && (
            <p className="text-xs font-medium text-red-600 dark:text-red-400">
              {errorMessage}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setCreateDialogOpen(false)}
              disabled={createProfile.isPending}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={createProfile.isPending}>
              {createProfile.isPending ? 'Criando...' : 'Criar e selecionar'}
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
