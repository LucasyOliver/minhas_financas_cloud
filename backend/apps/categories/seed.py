from typing import TypedDict

from django.db import transaction

from apps.categories.models import Category, CategoryType


class SubcategorySeed(TypedDict):
    name: str
    icon: str
    color: str


class CategorySeed(TypedDict):
    name: str
    type: str
    icon: str
    color: str
    subcategories: list[SubcategorySeed]


DEFAULT_CATEGORIES: list[CategorySeed] = [
    {
        'name': 'Alimentação',
        'type': CategoryType.EXPENSE,
        'icon': 'utensils',
        'color': '#F97316',
        'subcategories': [
            {'name': 'Mercado', 'icon': 'shopping-cart', 'color': '#F97316'},
            {'name': 'Delivery', 'icon': 'bike', 'color': '#FB923C'},
            {
                'name': 'Restaurante',
                'icon': 'utensils-crossed',
                'color': '#EA580C',
            },
        ],
    },
    {
        'name': 'Moradia',
        'type': CategoryType.EXPENSE,
        'icon': 'home',
        'color': '#3B82F6',
        'subcategories': [
            {'name': 'Aluguel', 'icon': 'key-round', 'color': '#3B82F6'},
            {'name': 'Energia', 'icon': 'zap', 'color': '#F59E0B'},
            {'name': 'Internet', 'icon': 'wifi', 'color': '#0EA5E9'},
        ],
    },
    {
        'name': 'Transporte',
        'type': CategoryType.EXPENSE,
        'icon': 'car',
        'color': '#6366F1',
        'subcategories': [
            {'name': 'Combustível', 'icon': 'fuel', 'color': '#6366F1'},
            {'name': 'Manutenção', 'icon': 'wrench', 'color': '#4F46E5'},
        ],
    },
    {
        'name': 'Família',
        'type': CategoryType.EXPENSE,
        'icon': 'users',
        'color': '#EC4899',
        'subcategories': [],
    },
    {
        'name': 'Saúde',
        'type': CategoryType.EXPENSE,
        'icon': 'heart-pulse',
        'color': '#EF4444',
        'subcategories': [],
    },
    {
        'name': 'Lazer',
        'type': CategoryType.EXPENSE,
        'icon': 'gamepad-2',
        'color': '#8B5CF6',
        'subcategories': [],
    },
    {
        'name': 'Educação',
        'type': CategoryType.EXPENSE,
        'icon': 'graduation-cap',
        'color': '#06B6D4',
        'subcategories': [],
    },
    {
        'name': 'Roupas',
        'type': CategoryType.EXPENSE,
        'icon': 'shirt',
        'color': '#D946EF',
        'subcategories': [],
    },
    {
        'name': 'Outros',
        'type': CategoryType.EXPENSE,
        'icon': 'tag',
        'color': '#64748B',
        'subcategories': [],
    },
    {
        'name': 'Salário',
        'type': CategoryType.INCOME,
        'icon': 'briefcase',
        'color': '#10B981',
        'subcategories': [],
    },
    {
        'name': 'Freelance',
        'type': CategoryType.INCOME,
        'icon': 'laptop',
        'color': '#14B8A6',
        'subcategories': [],
    },
    {
        'name': 'Investimentos',
        'type': CategoryType.INCOME,
        'icon': 'trending-up',
        'color': '#22C55E',
        'subcategories': [],
    },
    {
        'name': 'Outros',
        'type': CategoryType.INCOME,
        'icon': 'wallet',
        'color': '#64748B',
        'subcategories': [],
    },
]


@transaction.atomic
def seed_default_categories_for_profile(profile_id: int) -> list[Category]:
    created_or_existing: list[Category] = []

    for item in DEFAULT_CATEGORIES:
        root_category, _ = Category.objects.get_or_create(
            profile_id=profile_id,
            parent=None,
            type=item['type'],
            name=item['name'],
            defaults={
                'icon': item['icon'],
                'color': item['color'],
            },
        )
        created_or_existing.append(root_category)

        for sub in item['subcategories']:
            sub_category, _ = Category.objects.get_or_create(
                profile_id=profile_id,
                parent=root_category,
                name=sub['name'],
                defaults={
                    'type': item['type'],
                    'icon': sub['icon'],
                    'color': sub['color'],
                },
            )
            created_or_existing.append(sub_category)

    return created_or_existing
