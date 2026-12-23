from ninja import Router

from apps.profiles import services
from apps.profiles.schemas import ProfileIn, ProfileOut, ProfilePatchIn

router = Router(tags=['Profiles'])


@router.get('', response=list[ProfileOut])
def list_profiles(request, include_archived: bool = False):
    return services.list_profiles(include_archived=include_archived)


@router.post('', response={201: ProfileOut})
def create_profile(request, payload: ProfileIn):
    profile = services.create_profile(payload)
    return 201, profile


@router.patch('/{profile_id}', response=ProfileOut)
def update_profile(request, profile_id: int, payload: ProfilePatchIn):
    return services.update_profile(profile_id=profile_id, payload=payload)


@router.post('/{profile_id}/archive', response=ProfileOut)
def archive_profile(request, profile_id: int):
    return services.toggle_archive_profile(profile_id=profile_id)
