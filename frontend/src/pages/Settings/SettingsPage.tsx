import * as React from 'react';
import { useLocation } from 'react-router-dom';
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  Briefcase,
  Building2,
  Check,
  Home,
  Keyboard,
  Moon,
  Palette,
  Pencil,
  Plus,
  Star,
  Sun,
  User,
  Users,
  Wallet,
  X,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Label, Switch } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import {
  useArchiveProfile,
  useCreateProfile,
  useProfiles,
  useUpdateProfile,
} from '@/hooks/useProfiles';
import { cn } from '@/lib/utils';
import { BackupSection } from '@/pages/Settings/BackupSection';
import { CloudSyncSection } from '@/pages/Settings/CloudSyncSection';
import { SecuritySection } from '@/pages/Settings/SecuritySection';
import { useAppState } from '@/stores/appStore';
import { ApiError } from '@/types/common';
import type { ProfileOut } from '@/types/profiles';

const PROFILE_COLORS = [
  '#2563EB',
  '#7C3AED',
  '#059669',
  '#EA580C',
  '#DC2626',
  '#0891B2',
  '#DB2777',
  '#475569',
];

const PROFILE_ICONS = [
  { id: 'user', label: 'Pessoal', Icon: User },
  { id: 'users', label: 'Família / Casal', Icon: Users },
  { id: 'briefcase', label: 'Empresa / MEI', Icon: Briefcase },
  { id: 'building-2', label: 'Negócio', Icon: Building2 },
  { id: 'home', label: 'Casa', Icon: Home },
  { id: 'wallet', label: 'Carteira', Icon: Wallet },
] as const;

function ProfileIcon({
  name,
  className = 'h-4 w-4',
}: {
  name: string;
  className?: string;
}) {
  const found = PROFILE_ICONS.find((item) => item.id === name);
  const IconComp = found?.Icon ?? User;
  return <IconComp className={className} />;
}

interface ShortcutRow {
  keys: string[];
  description: string;
  category: string;
}

const KEYBOARD_SHORTCUTS: ShortcutRow[] = [
  { keys: ['N'], description: 'Abrir modal rápido de Novo Lançamento (Despesa)', category: 'Lançamentos' },
  { keys: ['Shift', 'I'], description: 'Novo lançamento pré-selecionado como Receita', category: 'Lançamentos' },
  { keys: ['Shift', 'T'], description: 'Novo lançamento pré-selecionado como Transferência', category: 'Lançamentos' },
  { keys: ['Shift', 'C'], description: 'Nova Despesa no Cartão de Crédito', category: 'Lançamentos' },
  { keys: ['['], description: 'Navegar para o mês anterior (ou Alt + ←)', category: 'Período' },
  { keys: [']'], description: 'Navegar para o próximo mês (ou Alt + →)', category: 'Período' },
  { keys: ['T'], description: 'Voltar para o mês atual (Hoje)', category: 'Período' },
  { keys: ['Ctrl', 'K'], description: 'Focar na busca rápida global (ou /)', category: 'Navegação' },
  { keys: ['G', 'D'], description: 'Ir para Dashboard', category: 'Navegação' },
  { keys: ['G', 'A'], description: 'Ir para Contas', category: 'Navegação' },
  { keys: ['G', 'L'], description: 'Ir para Lançamentos', category: 'Navegação' },
  { keys: ['G', 'C'], description: 'Ir para Cartões de Crédito', category: 'Navegação' },
  { keys: ['G', 'B'], description: 'Ir para Orçamentos', category: 'Navegação' },
  { keys: ['G', 'R'], description: 'Ir para Relatórios Avançados', category: 'Navegação' },
  { keys: ['Ctrl', 'Enter'], description: 'Salvar formulário ou modal aberto', category: 'Formulários' },
  { keys: ['Esc'], description: 'Fechar modal, painel lateral ou limpar busca', category: 'Geral' },
];

export function SettingsPage() {
  const location = useLocation();
  const { activeProfileId, setActiveProfileId, theme, toggleTheme } = useAppState();
  const [showArchived, setShowArchived] = React.useState(false);

  React.useEffect(() => {
    if (location.hash === '#cloud-sync') {
      const target = document.getElementById('cloud-sync');
      if (target) {
        window.requestAnimationFrame(() => {
          target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      }
    }
  }, [location.hash]);

  const [formOpen, setFormOpen] = React.useState(false);
  const [editingProfile, setEditingProfile] = React.useState<ProfileOut | null>(null);
  const [name, setName] = React.useState('');
  const [color, setColor] = React.useState('#2563EB');
  const [icon, setIcon] = React.useState('user');
  const [isDefault, setIsDefault] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);

  const { data: profiles = [], isLoading, isError, error, refetch } = useProfiles(showArchived);
  const createMutation = useCreateProfile();
  const updateMutation = useUpdateProfile();
  const archiveMutation = useArchiveProfile();

  const handleOpenCreate = () => {
    setActionError(null);
    setFormError(null);
    setEditingProfile(null);
    setName('');
    setColor('#2563EB');
    setIcon('user');
    setIsDefault(false);
    setFormOpen(true);
  };

  const handleOpenEdit = (profile: ProfileOut) => {
    setActionError(null);
    setFormError(null);
    setEditingProfile(profile);
    setName(profile.name);
    setColor(profile.color || '#2563EB');
    setIcon(profile.icon || 'user');
    setIsDefault(profile.is_default);
    setFormOpen(true);
  };

  const isSaving = createMutation.isPending || updateMutation.isPending;

  const handleSubmitProfile = async (event?: React.FormEvent) => {
    event?.preventDefault();
    setFormError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError('Informe o nome do perfil.');
      return;
    }

    try {
      if (editingProfile) {
        await updateMutation.mutateAsync({
          id: editingProfile.id,
          payload: {
            name: trimmedName,
            color,
            icon,
            is_default: isDefault,
          },
        });
      } else {
        const created = await createMutation.mutateAsync({
          name: trimmedName,
          color,
          icon,
          is_default: isDefault,
        });
        if (activeProfileId === null) {
          setActiveProfileId(created.id);
        }
      }
      setFormOpen(false);
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.message);
      } else {
        setFormError('Não foi possível salvar o perfil. Tente novamente.');
      }
    }
  };

  const handleSetDefault = async (profile: ProfileOut) => {
    setActionError(null);
    try {
      await updateMutation.mutateAsync({
        id: profile.id,
        payload: { is_default: true },
      });
    } catch (err) {
      if (err instanceof ApiError) {
        setActionError(err.message);
      } else {
        setActionError('Não foi possível definir o perfil padrão.');
      }
    }
  };

  const handleToggleArchive = async (profile: ProfileOut) => {
    setActionError(null);
    try {
      const updated = await archiveMutation.mutateAsync(profile.id);
      if (updated.is_archived && activeProfileId === profile.id) {
        const fallback = profiles.find((p) => p.id !== profile.id && !p.is_archived);
        if (fallback) {
          setActiveProfileId(fallback.id);
        }
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setActionError(err.message);
      } else {
        setActionError(
          'Não foi possível arquivar este perfil. Deve existir ao menos um perfil ativo.',
        );
      }
    }
  };

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6 pb-10">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Configurações
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Gerencie segurança da conta, perfis financeiros, sincronização em nuvem, backups locais, aparência e atalhos de teclado.
        </p>
      </div>

      {/* Segurança e Conta */}
      <SecuritySection />

      {/* Seção 1: Perfis / Workspaces */}
      <Card>
        <CardHeader className="flex-wrap">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
              <Users className="h-4 w-4" />
            </div>
            <div>
              <CardTitle>Perfis (Workspaces)</CardTitle>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Cada perfil mantém contas, categorias, lançamentos e cartões completamente isolados.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <Switch
                id="toggle-archived-profiles"
                checked={showArchived}
                onCheckedChange={setShowArchived}
              />
              <Label
                htmlFor="toggle-archived-profiles"
                className="cursor-pointer select-none text-xs text-slate-600 dark:text-slate-300"
              >
                Mostrar arquivados
              </Label>
            </div>
            <Button size="sm" onClick={handleOpenCreate}>
              <Plus className="h-4 w-4" />
              Novo perfil
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-3">
          {actionError && (
            <div className="flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{actionError}</span>
              </div>
              <button
                type="button"
                onClick={() => setActionError(null)}
                className="rounded p-1 hover:bg-red-100 dark:hover:bg-red-900/50 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {isError ? (
            <div className="flex flex-col items-center gap-2 py-8 text-center">
              <p className="text-sm text-red-600 dark:text-red-400">
                {error instanceof Error ? error.message : 'Erro ao carregar perfis.'}
              </p>
              <Button variant="outline" size="sm" onClick={() => refetch()}>
                Tentar novamente
              </Button>
            </div>
          ) : isLoading ? (
            <div className="space-y-2">
              {Array.from({ length: 2 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-14 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/70"
                />
              ))}
            </div>
          ) : profiles.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
              Nenhum perfil encontrado.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80 dark:divide-slate-800 dark:border-slate-800">
              {profiles.map((profile) => {
                const isActive = activeProfileId === profile.id;
                return (
                  <div
                    key={profile.id}
                    className={cn(
                      'flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/40',
                      profile.is_archived && 'opacity-60',
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white shadow-xs"
                        style={{ backgroundColor: profile.color || '#2563EB' }}
                      >
                        <ProfileIcon name={profile.icon} className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {profile.name}
                          </span>
                          {isActive && (
                            <Badge variant="success" className="text-[10px]">
                              Ativo
                            </Badge>
                          )}
                          {profile.is_default && (
                            <Badge variant="default" className="text-[10px]">
                              Padrão
                            </Badge>
                          )}
                          {profile.is_archived && (
                            <Badge variant="secondary" className="text-[10px]">
                              Arquivado
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Criado em{' '}
                          {new Date(profile.created_at).toLocaleDateString('pt-BR')}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {!isActive && !profile.is_archived && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setActiveProfileId(profile.id)}
                        >
                          <Check className="h-3.5 w-3.5" />
                          Usar
                        </Button>
                      )}
                      {!profile.is_default && !profile.is_archived && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => handleSetDefault(profile)}
                          disabled={updateMutation.isPending}
                          title="Definir como perfil padrão na abertura"
                        >
                          <Star className="h-3.5 w-3.5" />
                          Tornar padrão
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => handleOpenEdit(profile)}
                        title="Editar perfil"
                        aria-label={`Editar ${profile.name}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => handleToggleArchive(profile)}
                        disabled={archiveMutation.isPending}
                        title={profile.is_archived ? 'Restaurar perfil' : 'Arquivar perfil'}
                        aria-label={
                          profile.is_archived
                            ? `Restaurar ${profile.name}`
                            : `Arquivar ${profile.name}`
                        }
                      >
                        {profile.is_archived ? (
                          <ArchiveRestore className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Archive className="h-3.5 w-3.5" />
                        )}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Seção 2: Sincronização em Nuvem */}
      <CloudSyncSection />

      {/* Seção 3: Backup e Restauração */}
      <BackupSection />

      {/* Seção 3: Aparência e Tema */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-violet-50 text-violet-600 dark:bg-violet-950/60 dark:text-violet-400">
              <Palette className="h-4 w-4" />
            </div>
            <div>
              <CardTitle>Aparência</CardTitle>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Escolha o tema visual preferido para o aplicativo desktop.
              </p>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => {
                if (theme !== 'light') toggleTheme();
              }}
              className={cn(
                'flex items-center justify-between rounded-xl border p-4 text-left transition-all cursor-pointer',
                theme === 'light'
                  ? 'border-blue-500 bg-blue-50/60 ring-2 ring-blue-500/20 dark:bg-blue-950/30'
                  : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/70',
              )}
            >
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-600">
                  <Sun className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Modo Claro
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Alto contraste para uso diurno
                  </p>
                </div>
              </div>
              {theme === 'light' && (
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-blue-600 text-white">
                  <Check className="h-3 w-3" />
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                if (theme !== 'dark') toggleTheme();
              }}
              className={cn(
                'flex items-center justify-between rounded-xl border p-4 text-left transition-all cursor-pointer',
                theme === 'dark'
                  ? 'border-blue-500 bg-blue-950/40 ring-2 ring-blue-500/20'
                  : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/70',
              )}
            >
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-800 text-indigo-300">
                  <Moon className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Modo Escuro
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Conforto visual em ambientes com pouca luz
                  </p>
                </div>
              </div>
              {theme === 'dark' && (
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-blue-600 text-white">
                  <Check className="h-3 w-3" />
                </span>
              )}
            </button>
          </div>
        </CardContent>
      </Card>

      {/* Seção 3: Atalhos de Teclado */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
              <Keyboard className="h-4 w-4" />
            </div>
            <div>
              <CardTitle>Atalhos de Teclado</CardTitle>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Produtividade desktop — desabilitados automaticamente enquanto você digita em campos de texto.
              </p>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          <div className="overflow-hidden rounded-xl border border-slate-200/80 dark:border-slate-800">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-400">
                  <th className="px-4 py-2.5 text-left font-medium">Atalho</th>
                  <th className="px-4 py-2.5 text-left font-medium">Ação</th>
                  <th className="px-4 py-2.5 text-right font-medium">Grupo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {KEYBOARD_SHORTCUTS.map((shortcut) => (
                  <tr
                    key={`${shortcut.keys.join('-')}-${shortcut.description}`}
                    className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30"
                  >
                    <td className="whitespace-nowrap px-4 py-2.5">
                      <div className="inline-flex items-center gap-1">
                        {shortcut.keys.map((key, idx) => (
                          <React.Fragment key={`${key}-${idx}`}>
                            {idx > 0 && (
                              <span className="text-[11px] text-slate-400">+</span>
                            )}
                            <kbd className="inline-flex min-w-6 items-center justify-center rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-xs font-semibold text-slate-700 shadow-2xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                              {key}
                            </kbd>
                          </React.Fragment>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-slate-700 dark:text-slate-300">
                      {shortcut.description}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Badge variant="secondary" className="text-[11px] font-normal">
                        {shortcut.category}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Modal Criar / Editar Perfil */}
      <Dialog
        open={formOpen}
        onOpenChange={setFormOpen}
        title={editingProfile ? 'Editar perfil' : 'Novo perfil'}
        description="Crie perfis separados (ex.: Pessoal, Empresa, Casal) com dados independentes."
        className="max-w-md"
      >
        <form
          onSubmit={handleSubmitProfile}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              e.preventDefault();
              void handleSubmitProfile();
            }
          }}
          className="space-y-4"
        >
          {formError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {formError}
            </div>
          )}

          <div>
            <Label htmlFor="profile-name" className="mb-1.5">
              Nome do perfil *
            </Label>
            <Input
              id="profile-name"
              placeholder="Ex.: Pessoal, Empresa, Família..."
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
              required
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label className="mb-1.5">Cor</Label>
              <div className="flex flex-wrap items-center gap-1.5">
                {PROFILE_COLORS.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    onClick={() => setColor(swatch)}
                    aria-label={`Cor ${swatch}`}
                    className={cn(
                      'h-6 w-6 rounded-full transition-transform cursor-pointer',
                      color.toLowerCase() === swatch.toLowerCase()
                        ? 'scale-110 ring-2 ring-blue-500 ring-offset-2 dark:ring-offset-slate-900'
                        : 'hover:scale-105',
                    )}
                    style={{ backgroundColor: swatch }}
                  />
                ))}
              </div>
            </div>

            <div>
              <Label className="mb-1.5">Ícone</Label>
              <div className="flex flex-wrap items-center gap-1.5">
                {PROFILE_ICONS.map(({ id, label, Icon }) => {
                  const active = icon === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setIcon(id)}
                      title={label}
                      aria-label={label}
                      className={cn(
                        'flex h-8 w-8 items-center justify-center rounded-lg border transition-colors cursor-pointer',
                        active
                          ? 'border-blue-500 bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400'
                          : 'border-slate-200 text-slate-500 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800',
                      )}
                    >
                      <Icon className="h-4 w-4" />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
            <div>
              <Label
                htmlFor="profile-default"
                className="text-sm font-medium text-slate-800 dark:text-slate-200"
              >
                Definir como perfil padrão
              </Label>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Carregado automaticamente ao abrir o aplicativo.
              </p>
            </div>
            <Switch
              id="profile-default"
              checked={isDefault}
              onCheckedChange={setIsDefault}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setFormOpen(false)}
              disabled={isSaving}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={isSaving}>
              {isSaving
                ? 'Salvando...'
                : editingProfile
                  ? 'Salvar alterações'
                  : 'Criar perfil'}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
