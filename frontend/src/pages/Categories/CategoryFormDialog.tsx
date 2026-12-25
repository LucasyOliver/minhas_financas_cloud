import * as React from 'react';
import {
  Award,
  Bike,
  Briefcase,
  Car,
  Coffee,
  CreditCard,
  Fuel,
  Gamepad2,
  Gift,
  GraduationCap,
  HeartPulse,
  Home,
  KeyRound,
  Laptop,
  MoreHorizontal,
  PawPrint,
  PiggyBank,
  Plane,
  Receipt,
  Repeat,
  Search,
  Shapes,
  Shirt,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Smile,
  Tag,
  Target,
  TrendingUp,
  Users,
  Utensils,
  UtensilsCrossed,
  Wallet,
  Wifi,
  Wrench,
  X,
  Zap,
  type LucideIcon,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Label } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { useCreateCategory, useUpdateCategory } from '@/hooks/useCategories';
import { cn } from '@/lib/utils';
import type { CategoryOut, CategoryType } from '@/types/categories';
import { ApiError } from '@/types/common';

export const CATEGORY_COLORS = [
  '#EF4444',
  '#F97316',
  '#F59E0B',
  '#EAB308',
  '#22C55E',
  '#10B981',
  '#14B8A6',
  '#06B6D4',
  '#0EA5E9',
  '#2563EB',
  '#6366F1',
  '#8B5CF6',
  '#A855F7',
  '#EC4899',
  '#64748B',
];

export const CATEGORY_ICONS = [
  { id: 'utensils', label: 'Alimentação', Icon: Utensils },
  { id: 'shopping-cart', label: 'Mercado', Icon: ShoppingCart },
  { id: 'shopping-bag', label: 'Compras', Icon: ShoppingBag },
  { id: 'home', label: 'Moradia', Icon: Home },
  { id: 'car', label: 'Transporte', Icon: Car },
  { id: 'heart-pulse', label: 'Saúde', Icon: HeartPulse },
  { id: 'graduation-cap', label: 'Educação', Icon: GraduationCap },
  { id: 'gamepad-2', label: 'Lazer', Icon: Gamepad2 },
  { id: 'shirt', label: 'Vestuário', Icon: Shirt },
  { id: 'plane', label: 'Viagem', Icon: Plane },
  { id: 'zap', label: 'Energia / Contas', Icon: Zap },
  { id: 'wifi', label: 'Internet', Icon: Wifi },
  { id: 'smartphone', label: 'Telefone / Apps', Icon: Smartphone },
  { id: 'coffee', label: 'Café / Delivery', Icon: Coffee },
  { id: 'paw-print', label: 'Pets', Icon: PawPrint },
  { id: 'briefcase', label: 'Salário / Trabalho', Icon: Briefcase },
  { id: 'wallet', label: 'Carteira', Icon: Wallet },
  { id: 'piggy-bank', label: 'Poupança', Icon: PiggyBank },
  { id: 'trending-up', label: 'Investimentos', Icon: TrendingUp },
  { id: 'award', label: 'Bônus / Prêmio', Icon: Award },
  { id: 'gift', label: 'Presentes', Icon: Gift },
  { id: 'credit-card', label: 'Cartão', Icon: CreditCard },
  { id: 'receipt', label: 'Impostos / Taxas', Icon: Receipt },
  { id: 'repeat', label: 'Assinaturas', Icon: Repeat },
  { id: 'tag', label: 'Geral', Icon: Tag },
  { id: 'more-horizontal', label: 'Outros', Icon: MoreHorizontal },
] as const;

const LEGACY_LUCIDE_ICONS: Record<string, LucideIcon> = {
  bike: Bike,
  'utensils-crossed': UtensilsCrossed,
  'key-round': KeyRound,
  fuel: Fuel,
  wrench: Wrench,
  users: Users,
  laptop: Laptop,
  target: Target,
  'circle-ellipsis': MoreHorizontal,
};

const CATEGORY_ICON_MAP = new Map<string, LucideIcon>([
  ...CATEGORY_ICONS.map((item) => [item.id, item.Icon] as const),
  ...Object.entries(LEGACY_LUCIDE_ICONS),
]);

const ASCII_ICON_ID_REGEX = /^[a-z0-9_-]+$/i;
const MAX_CUSTOM_EMOJI_UTF16_LENGTH = 16;

export interface EmojiCatalogItem {
  emoji: string;
  label: string;
  keywords: string;
}

export interface EmojiCatalogGroup {
  id: string;
  title: string;
  items: EmojiCatalogItem[];
}

export const CATEGORY_EMOJI_GROUPS: EmojiCatalogGroup[] = [
  {
    id: 'food',
    title: 'Alimentação & Bebidas',
    items: [
      { emoji: '🍔', label: 'Hambúrguer / Lanche', keywords: 'hamburguer lanche fastfood comida delivery' },
      { emoji: '🍕', label: 'Pizza', keywords: 'pizza delivery jantar comida massa' },
      { emoji: '🍽️', label: 'Restaurante', keywords: 'restaurante refeicao almoco jantar comida' },
      { emoji: '☕', label: 'Café / Cafeteria', keywords: 'cafe cafeteria lanche bebida espresso padaria' },
      { emoji: '🛒', label: 'Supermercado', keywords: 'supermercado mercado compras feira mantimentos' },
      { emoji: '🥗', label: 'Salada / Saudável', keywords: 'salada saudavel dieta comida almoco fitness' },
      { emoji: '🍺', label: 'Cerveja / Bar', keywords: 'cerveja bar bebida happy hour chopp' },
      { emoji: '🍰', label: 'Doces / Sobremesa', keywords: 'doce bolo sobremesa confeitaria padaria' },
      { emoji: '🥐', label: 'Padaria / Café da manhã', keywords: 'padaria pao croissant cafe da manha' },
      { emoji: '🥩', label: 'Açougue / Churrasco', keywords: 'acougue carne churrasco comida mercado' },
      { emoji: '🍎', label: 'Hortifrúti / Frutas', keywords: 'hortifruti frutas verduras feira mercado' },
      { emoji: '🥡', label: 'Delivery / Marmita', keywords: 'delivery marmita ifood comida viagem' },
    ],
  },
  {
    id: 'housing',
    title: 'Moradia & Contas',
    items: [
      { emoji: '🏠', label: 'Casa / Moradia', keywords: 'casa moradia aluguel imovel lar residencia' },
      { emoji: '🛋️', label: 'Móveis / Decoração', keywords: 'moveis decoracao sofa casa reforma' },
      { emoji: '💡', label: 'Energia elétrica', keywords: 'energia luz conta eletricidade lampada' },
      { emoji: '💧', label: 'Água / Saneamento', keywords: 'agua saneamento esgoto conta casa' },
      { emoji: '🌐', label: 'Internet / Fibra', keywords: 'internet wifi fibra banda larga conta' },
      { emoji: '📱', label: 'Celular / Telefone', keywords: 'celular telefone plano movel conta apps' },
      { emoji: '🔧', label: 'Manutenção / Reparos', keywords: 'manutencao reparo conserto reforma ferramenta' },
      { emoji: '🧹', label: 'Limpeza / Diarista', keywords: 'limpeza faxina diarista produtos casa' },
      { emoji: '🔑', label: 'Aluguel / Chaves', keywords: 'aluguel chave imovel financiamento casa' },
      { emoji: '🏢', label: 'Condomínio / Prédio', keywords: 'condominio apartamento predio moradia taxa' },
      { emoji: '🔥', label: 'Gás', keywords: 'gas cozinha botijao encanado conta moradia' },
      { emoji: '📦', label: 'Entregas / Mudança', keywords: 'entrega frete correios mudanca encomenda' },
    ],
  },
  {
    id: 'transport',
    title: 'Transporte & Veículos',
    items: [
      { emoji: '🚗', label: 'Carro / Veículo', keywords: 'carro automovel veiculo transporte ipva' },
      { emoji: '⛽', label: 'Combustível / Posto', keywords: 'combustivel gasolina etanol diesel posto carro' },
      { emoji: '🚌', label: 'Ônibus / Transporte público', keywords: 'onibus transporte publico passagem bilhete' },
      { emoji: '🚇', label: 'Metrô / Trem urbano', keywords: 'metro transporte passagem trem bilhete' },
      { emoji: '🚕', label: 'Táxi / Aplicativo', keywords: 'taxi uber 99 corrida aplicativo transporte' },
      { emoji: '✈️', label: 'Viagem / Passagem aérea', keywords: 'viagem aviao passagem aerea ferias voo' },
      { emoji: '🏍️', label: 'Moto', keywords: 'moto motocicleta veiculo combustivel entrega' },
      { emoji: '🚲', label: 'Bicicleta', keywords: 'bicicleta bike pedal transporte esporte' },
      { emoji: '🅿️', label: 'Estacionamento', keywords: 'estacionamento garagem vaga zona azul carro' },
      { emoji: '🛣️', label: 'Pedágio / Estrada', keywords: 'pedagio estrada rodovia viagem carro' },
      { emoji: '🛞', label: 'Pneu / Oficina', keywords: 'pneu oficina mecanico revisao manutencao carro' },
      { emoji: '🚆', label: 'Trem / Ferrovia', keywords: 'trem ferrovia passagem transporte viagem' },
    ],
  },
  {
    id: 'health',
    title: 'Saúde & Bem-estar',
    items: [
      { emoji: '💊', label: 'Farmácia / Remédios', keywords: 'farmacia remedio medicamento drogaria saude' },
      { emoji: '🏥', label: 'Hospital / Plano de saúde', keywords: 'hospital plano de saude clinica medico' },
      { emoji: '🩺', label: 'Consulta médica', keywords: 'medico consulta exame saude clinica' },
      { emoji: '🦷', label: 'Dentista / Odontologia', keywords: 'dentista odontologia dente ortodontia saude' },
      { emoji: '🏋️', label: 'Academia / Treino', keywords: 'academia treino musculacao esporte fitness' },
      { emoji: '🧘', label: 'Bem-estar / Yoga', keywords: 'yoga bem estar meditacao pilates spa' },
      { emoji: '👓', label: 'Ótica / Óculos', keywords: 'otica oculos lente oftalmologista saude' },
      { emoji: '🧴', label: 'Cuidados pessoais', keywords: 'higiene cuidados pessoais cosmeticos farmacia' },
      { emoji: '🧠', label: 'Psicologia / Terapia', keywords: 'terapia psicologo psiquiatra saude mental' },
      { emoji: '❤️', label: 'Saúde / Vida', keywords: 'saude coracao vida plano bem estar' },
      { emoji: '🩹', label: 'Curativos / Cuidados', keywords: 'curativo enfermagem cuidados exame saude' },
      { emoji: '💉', label: 'Vacina / Exames', keywords: 'vacina exame laboratorio sangue saude' },
    ],
  },
  {
    id: 'shopping',
    title: 'Compras & Estilo',
    items: [
      { emoji: '👕', label: 'Roupas / Vestuário', keywords: 'roupa vestuario camisa moda compras loja' },
      { emoji: '👟', label: 'Calçados / Tênis', keywords: 'tenis calcado sapato moda esporte compras' },
      { emoji: '🛍️', label: 'Compras / Shopping', keywords: 'compras shopping loja varejo sacola' },
      { emoji: '🎁', label: 'Presentes', keywords: 'presente aniversario natal mimo lembranca' },
      { emoji: '💄', label: 'Beleza / Maquiagem', keywords: 'beleza maquiagem cosmeticos salao estetica' },
      { emoji: '💈', label: 'Barbearia / Salão', keywords: 'barbearia cabelo salao corte estetica' },
      { emoji: '⌚', label: 'Acessórios / Relógio', keywords: 'relogio acessorio joia smartwatch compras' },
      { emoji: '💻', label: 'Tecnologia / Eletrônicos', keywords: 'tecnologia notebook computador eletronicos informatica' },
      { emoji: '🎮', label: 'Games / Jogos', keywords: 'games jogos videogame console steam lazer' },
      { emoji: '📷', label: 'Fotografia / Câmera', keywords: 'camera fotografia foto equipamento eletronicos' },
      { emoji: '📚', label: 'Livros / Leitura', keywords: 'livros leitura papelaria livraria estudo' },
      { emoji: '🪴', label: 'Plantas / Jardim', keywords: 'plantas jardim floricultura decoracao casa' },
    ],
  },
  {
    id: 'leisure',
    title: 'Lazer & Assinaturas',
    items: [
      { emoji: '🎬', label: 'Cinema / Streaming', keywords: 'cinema filme streaming netflix assinatura lazer' },
      { emoji: '🎵', label: 'Música / Spotify', keywords: 'musica spotify show audio assinatura lazer' },
      { emoji: '📺', label: 'TV / Assinaturas', keywords: 'tv televisao streaming globoplay assinatura' },
      { emoji: '🎟️', label: 'Ingressos / Eventos', keywords: 'ingresso evento teatro show lazer passeio' },
      { emoji: '🏖️', label: 'Praia / Férias', keywords: 'praia ferias viagem turismo hotel lazer' },
      { emoji: '🍻', label: 'Saídas / Amigos', keywords: 'saidas amigos festa bar balada lazer' },
      { emoji: '⚽', label: 'Esportes / Futebol', keywords: 'esporte futebol jogo quadra clube lazer' },
      { emoji: '🎲', label: 'Jogos / Entretenimento', keywords: 'jogos tabuleiro entretenimento aposta lazer' },
      { emoji: '🎤', label: 'Shows / Karaokê', keywords: 'show concerto karaoke musica evento lazer' },
      { emoji: '🎨', label: 'Arte / Hobby', keywords: 'arte hobby pintura desenho cultura lazer' },
      { emoji: '🏕️', label: 'Camping / Natureza', keywords: 'camping trilha natureza passeio viagem lazer' },
      { emoji: '🎢', label: 'Parque / Diversão', keywords: 'parque diversao passeio familia lazer' },
    ],
  },
  {
    id: 'finance',
    title: 'Finanças & Dívidas',
    items: [
      { emoji: '💳', label: 'Cartão de crédito', keywords: 'cartao credito fatura anuidade banco' },
      { emoji: '🏦', label: 'Banco / Tarifas', keywords: 'banco tarifa taxa financiamento emprestimo' },
      { emoji: '💸', label: 'Transferência / PIX', keywords: 'pix transferencia pagamento dinheiro saida' },
      { emoji: '🧾', label: 'Boleto / Impostos', keywords: 'boleto imposto taxa nota fiscal recibo' },
      { emoji: '📉', label: 'Juros / Dívidas', keywords: 'divida juros parcela emprestimo multa' },
      { emoji: '⚖️', label: 'Jurídico / Contabilidade', keywords: 'juridico advogado contador imposto processo' },
      { emoji: '🛡️', label: 'Seguro / Proteção', keywords: 'seguro protecao veiculo vida residencia' },
      { emoji: '🔐', label: 'Reserva / Cofre', keywords: 'reserva emergencia cofre poupanca seguranca' },
      { emoji: '🪙', label: 'Moedas / Taxas', keywords: 'moeda troco taxa tarifa cripto cambio' },
      { emoji: '🤝', label: 'Acordo / Empréstimo', keywords: 'acordo emprestimo negocio parceria negociacao' },
      { emoji: '📄', label: 'Documentos / Cartório', keywords: 'documento cartorio contrato taxa certidao' },
      { emoji: '🧮', label: 'Orçamento / Contas', keywords: 'orcamento calculo contabilidade planejamento' },
    ],
  },
  {
    id: 'income',
    title: 'Receitas & Trabalho',
    items: [
      { emoji: '💰', label: 'Salário / Dinheiro', keywords: 'salario dinheiro renda receita ganho' },
      { emoji: '💵', label: 'Pagamento / Renda', keywords: 'pagamento renda dinheiro nota receita extra' },
      { emoji: '📈', label: 'Investimentos / Dividendos', keywords: 'investimento dividendos acoes rendimento lucro' },
      { emoji: '💼', label: 'Trabalho / Empresa', keywords: 'trabalho empresa salario negocio clt pj' },
      { emoji: '🏆', label: 'Bônus / Prêmio', keywords: 'bonus premio plr comissao meta conquista' },
      { emoji: '🎯', label: 'Metas / Comissão', keywords: 'meta comissao objetivo bonus resultado' },
      { emoji: '🚀', label: 'Projetos / Startup', keywords: 'projeto startup negocio lancamento extra' },
      { emoji: '💎', label: 'Patrimônio / Lucro', keywords: 'patrimonio lucro dividendos valor receita' },
      { emoji: '🧑‍💻', label: 'Freelance / TI', keywords: 'freelance programacao remoto servico ti tech' },
      { emoji: '🏪', label: 'Vendas / Comércio', keywords: 'vendas comercio loja receita cliente negocio' },
      { emoji: '💹', label: 'Rendimentos / Bolsa', keywords: 'rendimento bolsa juro aplicacao renda fixa' },
      { emoji: '✍️', label: 'Consultoria / Serviços', keywords: 'consultoria servico contrato autonomo trabalho' },
    ],
  },
  {
    id: 'family',
    title: 'Família, Pets & Outros',
    items: [
      { emoji: '🐶', label: 'Cachorro / Pet', keywords: 'pet cachorro cao veterinario racao banho' },
      { emoji: '🐱', label: 'Gato / Pet', keywords: 'pet gato felino veterinario racao areia' },
      { emoji: '👶', label: 'Filhos / Bebê', keywords: 'filho bebe crianca escola fralda familia' },
      { emoji: '👨‍👩‍👧', label: 'Família', keywords: 'familia casa filhos dependentes lar' },
      { emoji: '❤️‍🩹', label: 'Doação / Caridade', keywords: 'doacao caridade ajuda solidariedade ong' },
      { emoji: '🎓', label: 'Educação / Cursos', keywords: 'educacao curso faculdade escola pos graduacao' },
      { emoji: '⛪', label: 'Igreja / Dízimo', keywords: 'igreja dizimo oferta contribuicao fe' },
      { emoji: '🫶', label: 'Apoio / Mesada', keywords: 'apoio mesada familia presente carinho ajuda' },
      { emoji: '🏷️', label: 'Geral / Etiqueta', keywords: 'geral outros etiqueta categoria padrao' },
      { emoji: '⭐', label: 'Favorito / Especial', keywords: 'favorito destaque especial estrela importante' },
      { emoji: '📌', label: 'Fixo / Recorrente', keywords: 'fixo importante recorrente lembrete' },
      { emoji: '✨', label: 'Extras / Diversos', keywords: 'extra diversos outros especial variado' },
    ],
  },
];

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function extractGraphemes(value: string): string[] {
  const trimmed = value.trim();
  if (!trimmed) return [];
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter('pt-BR', { granularity: 'grapheme' });
    return Array.from(segmenter.segment(trimmed), (part) => part.segment);
  }
  return Array.from(trimmed);
}

export function isCategoryEmoji(name: string | null | undefined): boolean {
  const trimmed = (name ?? '').trim();
  if (!trimmed) return false;
  if (CATEGORY_ICON_MAP.has(trimmed)) return false;
  return !ASCII_ICON_ID_REGEX.test(trimmed);
}

function resolveEmojiSizeClass(className: string): string {
  const tokens = new Set(className.split(/\s+/).filter(Boolean));
  if (tokens.has('h-2.5') || tokens.has('w-2.5')) return 'text-[11px]';
  if (tokens.has('h-3') || tokens.has('w-3')) return 'text-xs';
  if (tokens.has('h-3.5') || tokens.has('w-3.5')) return 'text-sm';
  if (tokens.has('h-4') || tokens.has('w-4')) return 'text-base';
  if (tokens.has('h-5') || tokens.has('w-5')) return 'text-lg';
  if (tokens.has('h-6') || tokens.has('w-6')) return 'text-xl';
  return 'text-base';
}

export function CategoryIcon({
  name,
  className = 'h-4 w-4',
  style,
}: {
  name: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  const trimmed = (name ?? '').trim();
  const IconComp = CATEGORY_ICON_MAP.get(trimmed);
  if (IconComp) {
    return <IconComp className={className} style={style} />;
  }

  if (isCategoryEmoji(trimmed)) {
    return (
      <span
        role="img"
        aria-hidden="true"
        className={cn(
          'inline-flex items-center justify-center leading-none not-italic select-none',
          resolveEmojiSizeClass(className),
          className,
        )}
        style={style}
      >
        {trimmed}
      </span>
    );
  }

  return <Tag className={className} style={style} />;
}

type PickerTab = 'emoji' | 'icon';

interface CategoryFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  category: CategoryOut | null;
  defaultType: CategoryType;
  defaultParentId?: number | null;
  rootCategories: CategoryOut[];
}

export function CategoryFormDialog({
  open,
  onOpenChange,
  category,
  defaultType,
  defaultParentId = null,
  rootCategories,
}: CategoryFormDialogProps) {
  const isEditing = category !== null;
  const createMutation = useCreateCategory();
  const updateMutation = useUpdateCategory();

  const [name, setName] = React.useState('');
  const [type, setType] = React.useState<CategoryType>(defaultType);
  const [parentId, setParentId] = React.useState<number | null>(defaultParentId);
  const [color, setColor] = React.useState('#2563EB');
  const [icon, setIcon] = React.useState('🏷️');
  const [pickerTab, setPickerTab] = React.useState<PickerTab>('emoji');
  const [emojiSearch, setEmojiSearch] = React.useState('');
  const [customEmojiInput, setCustomEmojiInput] = React.useState('');
  const [customEmojiError, setCustomEmojiError] = React.useState<string | null>(null);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setErrorMessage(null);
    setEmojiSearch('');
    setCustomEmojiError(null);

    if (category) {
      const currentIcon = category.icon || 'tag';
      const currentIsEmoji = isCategoryEmoji(currentIcon);
      setName(category.name);
      setType(category.type);
      setParentId(category.parent_id);
      setColor(category.color || '#64748B');
      setIcon(currentIcon);
      setPickerTab(currentIsEmoji ? 'emoji' : 'icon');
      setCustomEmojiInput(currentIsEmoji ? currentIcon : '');
    } else {
      const parentCat =
        defaultParentId !== null
          ? rootCategories.find((item) => item.id === defaultParentId) ?? null
          : null;
      const effectiveType = parentCat?.type ?? defaultType;
      const initialIcon = parentCat?.icon || (effectiveType === 'income' ? '💰' : '🏷️');
      setName('');
      setType(effectiveType);
      setParentId(defaultParentId);
      setColor(parentCat?.color ?? (effectiveType === 'income' ? '#10B981' : '#EF4444'));
      setIcon(initialIcon);
      setPickerTab('emoji');
      setCustomEmojiInput('');
    }
  }, [open, category, defaultType, defaultParentId, rootCategories]);

  // Somente categorias raiz ativas do mesmo tipo (máx. 2 níveis)
  const availableParents = React.useMemo(
    () =>
      rootCategories.filter(
        (cat) => cat.parent_id === null && cat.type === type && !cat.is_archived,
      ),
    [rootCategories, type],
  );

  const filteredEmojiGroups = React.useMemo(() => {
    const query = normalizeSearchText(emojiSearch);
    const rawTrimmed = emojiSearch.trim();
    if (!query && !rawTrimmed) return CATEGORY_EMOJI_GROUPS;

    return CATEGORY_EMOJI_GROUPS.map((group) => {
      const groupMatches = query && normalizeSearchText(group.title).includes(query);
      const items = groupMatches
        ? group.items
        : group.items.filter((item) => {
            if (rawTrimmed && item.emoji.includes(rawTrimmed)) return true;
            if (!query) return false;
            return (
              normalizeSearchText(item.label).includes(query) ||
              normalizeSearchText(item.keywords).includes(query)
            );
          });
      return { ...group, items };
    }).filter((group) => group.items.length > 0);
  }, [emojiSearch]);

  const handleTypeChange = (nextType: CategoryType) => {
    setType(nextType);
    setParentId(null);
    if (!isEditing) {
      if (nextType === 'income' && icon === '🏷️') {
        setIcon('💰');
      } else if (nextType === 'expense' && icon === '💰') {
        setIcon('🏷️');
      }
    }
  };

  const handleApplyCustomEmoji = () => {
    const candidate = customEmojiInput.trim();
    if (!candidate) {
      setCustomEmojiError('Digite ou cole um emoji antes de aplicar.');
      return;
    }

    if (candidate.length > MAX_CUSTOM_EMOJI_UTF16_LENGTH) {
      setCustomEmojiError(
        `Emoji muito longo (máximo de ${MAX_CUSTOM_EMOJI_UTF16_LENGTH} caracteres).`,
      );
      return;
    }

    const graphemes = extractGraphemes(candidate);
    if (graphemes.length !== 1) {
      setCustomEmojiError('Informe apenas 1 emoji por vez.');
      return;
    }

    if (ASCII_ICON_ID_REGEX.test(candidate)) {
      setCustomEmojiError('Use um emoji do teclado do sistema (ex.: 🌮, 🎻, ⚽).');
      return;
    }

    setCustomEmojiError(null);
    setIcon(candidate);
  };

  const isPending = createMutation.isPending || updateMutation.isPending;

  const handleSubmit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    setErrorMessage(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMessage('Informe o nome da categoria.');
      return;
    }

    try {
      if (isEditing && category) {
        await updateMutation.mutateAsync({
          id: category.id,
          payload: {
            name: trimmedName,
            icon,
            color,
          },
        });
      } else {
        await createMutation.mutateAsync({
          name: trimmedName,
          type,
          parent_id: parentId,
          icon,
          color,
        });
      }
      onOpenChange(false);
    } catch (error) {
      if (error instanceof ApiError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage('Não foi possível salvar a categoria. Tente novamente.');
      }
    }
  };

  const handleFormKeyDown = (event: React.KeyboardEvent<HTMLFormElement>) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      void handleSubmit();
    }
  };

  const dialogTitle = isEditing
    ? category?.parent_id
      ? 'Editar subcategoria'
      : 'Editar categoria'
    : parentId
      ? 'Nova subcategoria'
      : 'Nova categoria';

  const selectedIsEmoji = isCategoryEmoji(icon);

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={dialogTitle}
      description={
        isEditing
          ? 'Atualize o nome, cor, emoji ou ícone da categoria.'
          : 'Personalize com emojis, ícones e cores (hierarquia de até 2 níveis).'
      }
      className="max-w-lg max-h-[92vh] overflow-y-auto"
    >
      <form
        onSubmit={handleSubmit}
        onKeyDown={handleFormKeyDown}
        className="space-y-4"
      >
        {errorMessage && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
            {errorMessage}
          </div>
        )}

        {/* Preview */}
        <div className="flex items-center gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-800/40">
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white shadow-xs ring-1 ring-black/5 dark:ring-white/10"
            style={{ backgroundColor: color }}
          >
            <CategoryIcon name={icon} className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
              {name.trim() || 'Pré-visualização da categoria'}
            </p>
            <p className="truncate text-xs text-slate-500 dark:text-slate-400">
              {type === 'expense' ? 'Despesa' : 'Receita'}
              {parentId
                ? ` · Subcategoria de ${availableParents.find((p) => p.id === parentId)?.name ?? rootCategories.find((p) => p.id === parentId)?.name ?? ''}`
                : ' · Categoria principal'}
            </p>
          </div>
          <span className="shrink-0 rounded-md border border-slate-200/80 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
            {selectedIsEmoji ? 'Emoji' : 'Ícone'}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="category-name" className="mb-1.5">
              Nome *
            </Label>
            <Input
              id="category-name"
              placeholder="Ex.: Alimentação, Delivery..."
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
              required
            />
          </div>

          <div>
            <Label className="mb-1.5">Tipo</Label>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={isEditing}
                onClick={() => handleTypeChange('expense')}
                className={cn(
                  'h-9 rounded-lg border text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60',
                  type === 'expense'
                    ? 'border-red-500 bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
                )}
              >
                Despesa
              </button>
              <button
                type="button"
                disabled={isEditing}
                onClick={() => handleTypeChange('income')}
                className={cn(
                  'h-9 rounded-lg border text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60',
                  type === 'income'
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
                )}
              >
                Receita
              </button>
            </div>
          </div>
        </div>

        {!isEditing && (
          <div>
            <Label htmlFor="category-parent" className="mb-1.5">
              Categoria pai (opcional)
            </Label>
            <select
              id="category-parent"
              value={parentId === null ? '' : String(parentId)}
              onChange={(e) =>
                setParentId(e.target.value ? Number.parseInt(e.target.value, 10) : null)
              }
              className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:[color-scheme:dark]"
            >
              <option
                value=""
                className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100"
              >
                Nenhuma (criar como categoria raiz)
              </option>
              {availableParents.map((parentCat) => (
                <option
                  key={parentCat.id}
                  value={parentCat.id}
                  className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100"
                >
                  {isCategoryEmoji(parentCat.icon) ? `${parentCat.icon} ` : ''}
                  {parentCat.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <Label className="mb-1.5">Cor</Label>
          <div className="flex flex-wrap items-center gap-2">
            {CATEGORY_COLORS.map((swatch) => (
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
            <label
              className="relative flex h-6 w-6 items-center justify-center overflow-hidden rounded-full border border-slate-300 text-[10px] font-semibold text-slate-500 cursor-pointer dark:border-slate-700"
              title="Cor personalizada"
            >
              <input
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
              +
            </label>
          </div>
        </div>

        {/* Seletor de Emojis e Ícones */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <Label className="mb-0">Emoji ou Ícone</Label>
            <div
              role="tablist"
              aria-label="Modo de seleção visual"
              className="inline-flex rounded-lg border border-slate-200/90 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-950/70"
            >
              <button
                type="button"
                role="tab"
                aria-selected={pickerTab === 'emoji'}
                onClick={() => setPickerTab('emoji')}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                  pickerTab === 'emoji'
                    ? 'bg-white text-blue-600 shadow-xs dark:bg-slate-800 dark:text-blue-400'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200',
                )}
              >
                <Smile className="h-3.5 w-3.5" />
                Emojis
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={pickerTab === 'icon'}
                onClick={() => setPickerTab('icon')}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                  pickerTab === 'icon'
                    ? 'bg-white text-blue-600 shadow-xs dark:bg-slate-800 dark:text-blue-400'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200',
                )}
              >
                <Shapes className="h-3.5 w-3.5" />
                Ícones
              </button>
            </div>
          </div>

          {pickerTab === 'emoji' ? (
            <div className="space-y-2.5 rounded-xl border border-slate-200/80 bg-slate-50/40 p-2.5 dark:border-slate-800 dark:bg-slate-950/30">
              {/* Busca rápida + Emoji personalizado */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <Input
                    type="text"
                    value={emojiSearch}
                    onChange={(e) => setEmojiSearch(e.target.value)}
                    placeholder="Buscar (ex.: cafe, carro, pet)..."
                    aria-label="Buscar emoji"
                    className="h-8 pr-7 pl-8 text-xs"
                  />
                  {emojiSearch && (
                    <button
                      type="button"
                      onClick={() => setEmojiSearch('')}
                      aria-label="Limpar busca de emoji"
                      className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <Input
                    type="text"
                    value={customEmojiInput}
                    onChange={(e) => {
                      setCustomEmojiInput(e.target.value);
                      if (customEmojiError) setCustomEmojiError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleApplyCustomEmoji();
                      }
                    }}
                    placeholder="Emoji personalizado..."
                    aria-label="Emoji personalizado"
                    maxLength={MAX_CUSTOM_EMOJI_UTF16_LENGTH}
                    className="h-8 flex-1 text-xs"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleApplyCustomEmoji}
                    className="h-8 shrink-0 px-2.5 text-xs"
                  >
                    Aplicar
                  </Button>
                </div>
              </div>

              {customEmojiError && (
                <p className="text-[11px] text-red-600 dark:text-red-400">
                  {customEmojiError}
                </p>
              )}

              {/* Catálogo temático */}
              <div className="max-h-48 space-y-3 overflow-y-auto pr-1">
                {filteredEmojiGroups.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    Nenhum emoji encontrado para &ldquo;{emojiSearch.trim()}&rdquo;.
                    <br />
                    Você pode colar qualquer emoji no campo <strong>Emoji personalizado</strong>.
                  </div>
                ) : (
                  filteredEmojiGroups.map((group) => (
                    <div key={group.id} className="space-y-1.5">
                      <p className="text-[11px] font-semibold tracking-wide text-slate-500 dark:text-slate-400">
                        {group.title}
                      </p>
                      <div className="grid grid-cols-8 gap-1 sm:grid-cols-9">
                        {group.items.map((item) => {
                          const active = icon === item.emoji;
                          return (
                            <button
                              key={`${group.id}-${item.emoji}`}
                              type="button"
                              onClick={() => {
                                setIcon(item.emoji);
                                setCustomEmojiError(null);
                              }}
                              title={item.label}
                              aria-label={item.label}
                              aria-pressed={active}
                              className={cn(
                                'flex h-8 w-8 items-center justify-center rounded-lg border text-lg leading-none transition-all cursor-pointer',
                                active
                                  ? 'scale-105 border-blue-500 bg-blue-50 ring-1 ring-blue-500/40 dark:bg-blue-950/60'
                                  : 'border-transparent hover:border-slate-200 hover:bg-white dark:hover:border-slate-700 dark:hover:bg-slate-800',
                              )}
                            >
                              <span role="img" aria-hidden="true" className="select-none">
                                {item.emoji}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : (
            <div className="grid max-h-44 grid-cols-8 gap-1.5 overflow-y-auto rounded-xl border border-slate-200/80 p-2 dark:border-slate-800 sm:grid-cols-9">
              {CATEGORY_ICONS.map(({ id, label, Icon }) => {
                const active = icon === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setIcon(id)}
                    title={label}
                    aria-label={label}
                    aria-pressed={active}
                    className={cn(
                      'flex h-8 w-8 items-center justify-center rounded-lg border transition-colors cursor-pointer',
                      active
                        ? 'border-blue-500 bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400'
                        : 'border-transparent text-slate-500 hover:border-slate-200 hover:bg-slate-50 dark:text-slate-400 dark:hover:border-slate-700 dark:hover:bg-slate-800',
                    )}
                  >
                    <Icon className="h-4 w-4" />
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isPending}
          >
            Cancelar
          </Button>
          <Button type="submit" disabled={isPending}>
            {isPending
              ? 'Salvando...'
              : isEditing
                ? 'Salvar alterações'
                : 'Criar categoria'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
