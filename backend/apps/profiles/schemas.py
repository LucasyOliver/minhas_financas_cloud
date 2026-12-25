from datetime import datetime
from typing import Any, Literal

from ninja import Schema
from pydantic import Field, ValidationError

HeroSecondaryMode = Literal['opening_projected', 'income_expense']
BudgetForecastMode = Literal['total_marked', 'remaining_only']
SparklinePeriod = Literal['last_7_days', 'current_week']
SparklineXAxis = Literal['month_days', 'weekdays']
SparklineDateReference = Literal['transaction', 'due']


class BalanceConfigOut(Schema):
    include_opening_balance: bool = True
    accumulate_future_balance: bool = True
    hero_secondary_mode: HeroSecondaryMode = 'opening_projected'
    include_income_budgets_in_forecast: bool = True
    include_expense_budgets_in_forecast: bool = True
    budget_forecast_mode: BudgetForecastMode = 'remaining_only'
    sparkline_enabled: bool = True
    sparkline_show_y_axis: bool = False
    sparkline_period: SparklinePeriod = 'last_7_days'
    sparkline_x_axis: SparklineXAxis = 'month_days'
    sparkline_date_reference: SparklineDateReference = 'due'
    sparkline_only_variable: bool = False


class BalanceConfigPatchIn(Schema):
    include_opening_balance: bool | None = None
    accumulate_future_balance: bool | None = None
    hero_secondary_mode: HeroSecondaryMode | None = None
    include_income_budgets_in_forecast: bool | None = None
    include_expense_budgets_in_forecast: bool | None = None
    budget_forecast_mode: BudgetForecastMode | None = None
    sparkline_enabled: bool | None = None
    sparkline_show_y_axis: bool | None = None
    sparkline_period: SparklinePeriod | None = None
    sparkline_x_axis: SparklineXAxis | None = None
    sparkline_date_reference: SparklineDateReference | None = None
    sparkline_only_variable: bool | None = None


class ProfilePreferencesOut(Schema):
    balance_config: BalanceConfigOut = Field(
        default_factory=BalanceConfigOut,
    )
    privacy_mode_default: bool = False
    show_percentages_in_privacy: bool = True
    dashboard_layout: dict[str, Any] | None = None


class ProfilePreferencesPatchIn(Schema):
    balance_config: BalanceConfigPatchIn | None = None
    privacy_mode_default: bool | None = None
    show_percentages_in_privacy: bool | None = None
    dashboard_layout: dict[str, Any] | None = None


def resolve_profile_preferences(raw: Any) -> ProfilePreferencesOut:
    defaults = ProfilePreferencesOut().model_dump()
    if not isinstance(raw, dict):
        return ProfilePreferencesOut.model_validate(defaults)

    merged_balance = dict(defaults['balance_config'])
    raw_balance = raw.get('balance_config')
    if isinstance(raw_balance, dict):
        for key, value in raw_balance.items():
            if key in merged_balance and value is not None:
                merged_balance[key] = value

    try:
        balance_config = BalanceConfigOut.model_validate(merged_balance)
    except ValidationError:
        balance_config = BalanceConfigOut()

    privacy_mode_default = raw.get(
        'privacy_mode_default',
        defaults['privacy_mode_default'],
    )
    if not isinstance(privacy_mode_default, bool):
        privacy_mode_default = defaults['privacy_mode_default']

    show_percentages = raw.get(
        'show_percentages_in_privacy',
        defaults['show_percentages_in_privacy'],
    )
    if not isinstance(show_percentages, bool):
        show_percentages = defaults['show_percentages_in_privacy']

    raw_layout = raw.get('dashboard_layout', defaults['dashboard_layout'])
    dashboard_layout = raw_layout if isinstance(raw_layout, dict) else None

    return ProfilePreferencesOut(
        balance_config=balance_config,
        privacy_mode_default=privacy_mode_default,
        show_percentages_in_privacy=show_percentages,
        dashboard_layout=dashboard_layout,
    )


class ProfileIn(Schema):
    name: str = Field(..., min_length=1, max_length=80)
    icon: str = Field(default='user', min_length=1, max_length=40)
    color: str = Field(default='#2563EB', min_length=1, max_length=20)
    is_default: bool = False


class ProfilePatchIn(Schema):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    icon: str | None = Field(default=None, min_length=1, max_length=40)
    color: str | None = Field(default=None, min_length=1, max_length=20)
    is_default: bool | None = None


class ProfileOut(Schema):
    id: int
    name: str
    icon: str
    color: str
    is_default: bool
    is_archived: bool
    preferences: ProfilePreferencesOut
    created_at: datetime

    @staticmethod
    def resolve_preferences(obj: Any) -> ProfilePreferencesOut:
        if isinstance(obj, dict):
            existing = obj.get('preferences')
            if isinstance(existing, ProfilePreferencesOut):
                return existing
            return resolve_profile_preferences(obj.get('preferences_json'))
        existing = getattr(obj, 'preferences', None)
        if isinstance(existing, ProfilePreferencesOut):
            return existing
        return resolve_profile_preferences(
            getattr(obj, 'preferences_json', None)
        )
