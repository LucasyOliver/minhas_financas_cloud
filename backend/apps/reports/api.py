from core.context import resolve_profile_id
from django.http import HttpRequest
from ninja import Router, Status

from apps.reports import projection_service, services
from apps.reports.schemas import (
    AnalyticsOverviewOut,
    AnalyticsTab,
    BalanceBreakdownOut,
    BalanceProjectionOut,
    CategoryEvolutionOut,
    DashboardOut,
    EvolutionGranularity,
    ReportFilterIn,
    ReportQueryOut,
    SavedFilterIn,
    SavedFilterOut,
    SavedFilterPatchIn,
)
from apps.transactions.schemas import DateReference

dashboard_router = Router(tags=['Dashboard'])
analytics_router = Router(tags=['Analytics'])
reports_router = Router(tags=['Reports'])


@dashboard_router.get('', response=DashboardOut)
def get_dashboard(
    request: HttpRequest,
    year: int | None = None,
    month: int | None = None,
    date_reference: DateReference = 'due',
    include_pending: bool = True,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.get_dashboard(
        profile_id=resolved_profile_id,
        year=year,
        month=month,
        date_reference=date_reference,
        include_pending=include_pending,
    )


@dashboard_router.get('/balance-breakdown', response=BalanceBreakdownOut)
def get_balance_breakdown(
    request: HttpRequest,
    year: int | None = None,
    month: int | None = None,
    date_reference: DateReference = 'due',
    include_pending: bool = True,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.get_balance_breakdown(
        profile_id=resolved_profile_id,
        year=year,
        month=month,
        date_reference=date_reference,
        include_pending=include_pending,
    )


@analytics_router.get('/overview', response=AnalyticsOverviewOut)
def get_analytics_overview(
    request: HttpRequest,
    year: int | None = None,
    month: int | None = None,
    tab: AnalyticsTab = 'expense',
    date_reference: DateReference = 'due',
    include_pending: bool = True,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.get_analytics_overview(
        profile_id=resolved_profile_id,
        year=year,
        month=month,
        tab=tab,
        date_reference=date_reference,
        include_pending=include_pending,
    )


@analytics_router.get('/category-evolution', response=CategoryEvolutionOut)
def get_category_evolution(
    request: HttpRequest,
    category_id: int,
    year: int | None = None,
    month: int | None = None,
    granularity: EvolutionGranularity = 'daily',
    include_subcategories: bool = True,
    date_reference: DateReference = 'due',
    include_pending: bool = True,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.get_category_evolution(
        profile_id=resolved_profile_id,
        category_id=category_id,
        year=year,
        month=month,
        granularity=granularity,
        include_subcategories=include_subcategories,
        date_reference=date_reference,
        include_pending=include_pending,
    )


@analytics_router.get('/projection', response=BalanceProjectionOut)
def get_balance_projection(
    request: HttpRequest,
    year: int | None = None,
    month: int | None = None,
    months: int = 12,
    include_opening_balance: bool = True,
    include_budgets: bool = True,
    date_reference: DateReference = 'due',
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return projection_service.get_balance_projection(
        profile_id=resolved_profile_id,
        start_year=year,
        start_month=month,
        months=months,
        include_opening_balance=include_opening_balance,
        include_budgets=include_budgets,
        date_reference=date_reference,
    )


@reports_router.post('/query', response=ReportQueryOut)
def query_report(
    request: HttpRequest,
    payload: ReportFilterIn,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.execute_report_query(
        profile_id=resolved_profile_id,
        payload=payload,
    )


@reports_router.post('/export')
def export_report(
    request: HttpRequest,
    payload: ReportFilterIn,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.export_report_csv(
        profile_id=resolved_profile_id,
        payload=payload,
    )


@reports_router.get('/saved-filters', response=list[SavedFilterOut])
def list_saved_filters(
    request: HttpRequest,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.list_saved_filters(profile_id=resolved_profile_id)


@reports_router.post('/saved-filters', response={201: SavedFilterOut})
def create_saved_filter(
    request: HttpRequest,
    payload: SavedFilterIn,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    saved_filter = services.create_saved_filter(
        profile_id=resolved_profile_id,
        payload=payload,
    )
    return Status(201, saved_filter)


@reports_router.patch(
    '/saved-filters/{filter_id}',
    response=SavedFilterOut,
)
def update_saved_filter(
    request: HttpRequest,
    filter_id: int,
    payload: SavedFilterPatchIn,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.update_saved_filter(
        profile_id=resolved_profile_id,
        filter_id=filter_id,
        payload=payload,
    )


@reports_router.delete(
    '/saved-filters/{filter_id}',
    response={204: None},
)
def delete_saved_filter(
    request: HttpRequest,
    filter_id: int,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    services.delete_saved_filter(
        profile_id=resolved_profile_id,
        filter_id=filter_id,
    )
    return Status(204, None)
