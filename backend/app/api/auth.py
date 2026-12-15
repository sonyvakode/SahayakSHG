import secrets

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from backend.app.core.config import settings
from backend.app.core.database import get_db
from backend.app.core.security import (
    SESSION_COOKIE_NAME,
    create_access_token,
    get_current_user,
    hash_password,
    require_internal_user,
    require_leader,
    verify_firebase_id_token,
    verify_password,
)
from backend.app.models.entities import Member, Order, SHGGroup, User
from backend.app.schemas.schemas import (
    BootstrapLeaderRequest,
    ChangePasswordRequest,
    FirebaseAuthRequest,
    GroupSettingsUpdate,
    LoginRequest,
    RegisterCustomerRequest,
    RegisterLeaderRequest,
    RegisterMemberRequest,
    SwitchAccountRequest,
    UpdateProfileRequest,
)
from backend.app.services.audit_service import record_audit_log
from backend.app.services.seed_service import (
    DEMO_GROUP_NAME,
    ensure_default_skills,
    get_demo_group,
    get_demo_leader,
    get_public_demo_preview,
    reset_demo_dataset,
    seed_demo_dataset,
)

router = APIRouter(tags=["Authentication & System"])


def _is_https_request(request: Request) -> bool:
    proto = (request.headers.get("x-forwarded-proto") or "").split(",")[0].strip().lower()
    return proto == "https" or request.url.scheme == "https" or settings.APP_URL.startswith("https://")


def _set_session_cookie(request: Request, response: Response, token: str) -> None:
    is_https = _is_https_request(request)
    max_age = settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60
    if is_https:
        response.headers.append(
            "Set-Cookie",
            f"{SESSION_COOKIE_NAME}={token}; Path=/; Max-Age={max_age}; HttpOnly; Secure; SameSite=None; Partitioned",
        )
    else:
        response.set_cookie(
            key=SESSION_COOKIE_NAME,
            value=token,
            httponly=True,
            secure=False,
            samesite="lax",
            max_age=max_age,
            path="/",
        )


def _serialize_user(user: User, db: Session) -> dict:
    member = db.query(Member).filter(Member.user_id == user.id).first()
    group = db.query(SHGGroup).filter(SHGGroup.id == user.group_id).first()
    return {
        "id": user.id,
        "group_id": user.group_id,
        "group_name": group.name if group else None,
        "email": user.email,
        "phone": user.phone,
        "full_name": user.full_name,
        "organization_name": user.organization_name,
        "role": user.role,
        "preferred_language": user.preferred_language,
        "is_active": user.is_active,
        "is_demo": bool(user.is_demo or (group and group.is_demo)),
        "member_id": member.id if member else None,
        "member_code": member.member_code if member else None,
    }


@router.get("/auth/bootstrap-status")
def bootstrap_status(db: Session = Depends(get_db)):
    real_user_count = db.query(User).filter(User.is_demo.is_(False)).count()
    total_user_count = db.query(User).count()
    has_demo = get_demo_group(db) is not None
    return {
        "initialized": real_user_count > 0,
        "total_user_count": total_user_count,
        "user_count": real_user_count,
        "has_demo_data": has_demo,
        "demo_group_name": DEMO_GROUP_NAME,
    }


def _create_leader_with_group(
    db: Session,
    *,
    group_name: str,
    leader_name: str,
    email: str,
    password_hash: str,
    preferred_language: str,
    village_or_city: str | None = None,
    district: str | None = None,
    state: str | None = None,
    phone: str | None = None,
    audit_action: str = "leader_registered",
) -> tuple[SHGGroup, User]:
    clean_email = email.lower().strip()
    if db.query(User).filter(User.email == clean_email).first():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists. Please sign in instead.",
        )

    group = SHGGroup(
        name=group_name.strip(),
        village_or_city=(village_or_city or "").strip() or None,
        district=(district or "").strip() or None,
        state=(state or "").strip() or None,
        default_payout_rate=25.0,
        default_markup_pct=20.0,
        default_currency="INR",
        is_demo=False,
    )
    db.add(group)
    db.flush()

    ensure_default_skills(db, group.id)

    leader = User(
        group_id=group.id,
        email=clean_email,
        phone=(phone or "").strip() or None,
        full_name=leader_name.strip(),
        password_hash=password_hash,
        role="leader",
        preferred_language=preferred_language,
        is_active=True,
        is_demo=False,
    )
    db.add(leader)
    db.flush()

    record_audit_log(
        db,
        group_id=group.id,
        user=leader,
        action=audit_action,
        entity_type="user",
        entity_id=leader.id,
        new_state={"email": leader.email, "group_name": group.name},
    )
    return group, leader


@router.post("/auth/bootstrap-leader", status_code=status.HTTP_201_CREATED)
def bootstrap_leader(
    payload: BootstrapLeaderRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    if db.query(User).filter(User.is_demo.is_(False)).count() > 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="System is already initialized. Please sign in with your credentials.",
        )

    _, leader = _create_leader_with_group(
        db,
        group_name=payload.group_name,
        leader_name=payload.leader_name,
        email=payload.email,
        password_hash=hash_password(payload.password),
        preferred_language=payload.preferred_language,
        village_or_city=payload.village_or_city,
        district=payload.district,
        state=payload.state,
        phone=payload.phone,
        audit_action="leader_bootstrapped",
    )
    db.commit()
    db.refresh(leader)

    token = create_access_token(leader.id, leader.role, leader.group_id, leader.email, leader.full_name)
    _set_session_cookie(request, response, token)
    return {"access_token": token, "token_type": "bearer", "user": _serialize_user(leader, db)}


@router.post("/auth/register-leader", status_code=status.HTTP_201_CREATED)
def register_leader_account(
    payload: RegisterLeaderRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    """Registers a new SHG Group and its Leader account (isolated in its own SHGGroup)."""
    _, leader = _create_leader_with_group(
        db,
        group_name=payload.group_name,
        leader_name=payload.leader_name,
        email=payload.email,
        password_hash=hash_password(payload.password),
        preferred_language=payload.preferred_language,
        village_or_city=payload.village_or_city,
        district=payload.district,
        state=payload.state,
        phone=payload.phone,
        audit_action="leader_registered",
    )
    db.commit()
    db.refresh(leader)

    token = create_access_token(leader.id, leader.role, leader.group_id, leader.email, leader.full_name)
    _set_session_cookie(request, response, token)
    return {"access_token": token, "token_type": "bearer", "user": _serialize_user(leader, db)}


@router.post("/auth/login")
def login(payload: LoginRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    email = payload.email.lower().strip()
    user = db.query(User).filter(User.email == email).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account has been deactivated. Contact your SHG Group Leader.",
        )

    token = create_access_token(user.id, user.role, user.group_id, user.email, user.full_name)
    _set_session_cookie(request, response, token)

    record_audit_log(
        db,
        group_id=user.group_id,
        user=user,
        action="user_login",
        entity_type="user",
        entity_id=user.id,
        metadata={"role": user.role},
    )
    db.commit()
    return {"access_token": token, "token_type": "bearer", "user": _serialize_user(user, db)}


@router.post("/auth/register", status_code=status.HTTP_201_CREATED)
def register_member_account(
    payload: RegisterMemberRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    """Creates a member account inside the selected or default SHG group (never elevates to leader)."""
    if payload.group_id is not None:
        group = db.query(SHGGroup).filter(SHGGroup.id == payload.group_id).first()
        if not group:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Selected SHG group was not found.",
            )
    else:
        group = db.query(SHGGroup).filter(SHGGroup.is_demo.is_(False)).order_by(SHGGroup.id.asc()).first()
        if not group:
            group = db.query(SHGGroup).order_by(SHGGroup.id.asc()).first()
        if not group:
            seed_demo_dataset(db)
            group = db.query(SHGGroup).order_by(SHGGroup.id.asc()).first()
    if not group:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No SHG group is available yet.",
        )

    email = payload.email.lower().strip()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists. Please sign in instead.",
        )

    user = User(
        group_id=group.id,
        email=email,
        phone=payload.phone.strip(),
        full_name=payload.full_name.strip(),
        password_hash=hash_password(payload.password),
        role="member",
        preferred_language=payload.preferred_language,
        is_active=True,
    )
    db.add(user)
    db.flush()

    next_num = db.query(Member).count() + 1
    code = f"MEM-{next_num:03d}"
    while db.query(Member).filter(Member.member_code == code).first():
        next_num += 1
        code = f"MEM-{next_num:03d}"

    member = Member(
        group_id=group.id,
        user_id=user.id,
        member_code=code,
        full_name=payload.full_name.strip(),
        phone=payload.phone.strip(),
        available_capacity=payload.available_capacity,
        active_status=True,
        preferred_language=payload.preferred_language,
        is_demo=False,
    )
    db.add(member)
    db.flush()

    record_audit_log(
        db,
        group_id=group.id,
        user=user,
        action="member_self_registered",
        entity_type="member",
        entity_id=member.id,
        new_state={"member_code": code, "email": email},
    )
    db.commit()
    db.refresh(user)

    token = create_access_token(user.id, user.role, user.group_id, user.email, user.full_name)
    _set_session_cookie(request, response, token)
    return {"access_token": token, "token_type": "bearer", "user": _serialize_user(user, db)}


@router.post("/auth/register-customer", status_code=status.HTTP_201_CREATED)
def register_customer_account(
    payload: RegisterCustomerRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    """Creates a buyer/customer account linked to the active SHG storefront (never elevates to leader/member)."""
    group = db.query(SHGGroup).filter(SHGGroup.is_demo.is_(False)).order_by(SHGGroup.id.asc()).first()
    if not group:
        group = db.query(SHGGroup).order_by(SHGGroup.id.asc()).first()
    if not group:
        seed_demo_dataset(db)
        group = db.query(SHGGroup).order_by(SHGGroup.id.asc()).first()
    if not group:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No SHG group is available yet.",
        )

    email = payload.email.lower().strip()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists. Please sign in instead.",
        )

    user = User(
        group_id=group.id,
        email=email,
        phone=payload.phone.strip(),
        full_name=payload.full_name.strip(),
        organization_name=(payload.organization_name or "").strip() or None,
        password_hash=hash_password(payload.password),
        role="customer",
        preferred_language=payload.preferred_language,
        is_active=True,
        is_demo=False,
    )
    db.add(user)
    db.flush()

    record_audit_log(
        db,
        group_id=group.id,
        user=user,
        action="customer_registered",
        entity_type="user",
        entity_id=user.id,
        new_state={"email": email, "organization": user.organization_name},
    )
    db.commit()
    db.refresh(user)

    token = create_access_token(user.id, user.role, user.group_id, user.email, user.full_name)
    _set_session_cookie(request, response, token)
    return {"access_token": token, "token_type": "bearer", "user": _serialize_user(user, db)}


@router.post("/auth/firebase")
def firebase_auth(
    payload: FirebaseAuthRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    """Verifies a Firebase Google ID token and signs in or registers the user in SahayakSHG."""
    claims = verify_firebase_id_token(payload.id_token)
    email = (claims.get("email") or "").lower().strip()
    if not email or claims.get("email_verified") is not True:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="A verified Google email address is required to sign in.",
        )

    user = db.query(User).filter(User.email == email).first()
    if user:
        if not user.is_active:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="This account has been deactivated. Contact your SHG Group Leader.",
            )
        token = create_access_token(user.id, user.role, user.group_id, user.email, user.full_name)
        _set_session_cookie(request, response, token)
        record_audit_log(
            db,
            group_id=user.group_id,
            user=user,
            action="user_login_firebase",
            entity_type="user",
            entity_id=user.id,
            metadata={"role": user.role},
        )
        db.commit()
        return {
            "access_token": token,
            "token_type": "bearer",
            "user": _serialize_user(user, db),
            "created": False,
        }

    raw_name = (claims.get("name") or email.split("@")[0] or "SahayakSHG User").strip()
    full_name = raw_name[:140] or "SahayakSHG User"
    phone_clean = (payload.phone or "").strip()[:30] or None
    org_clean = (payload.organization_name or "").strip()[:160] or None
    clean_group_name = (payload.group_name or "").strip()[:160]

    real_user_count = db.query(User).filter(User.is_demo.is_(False)).count()
    has_real_leader = (
        db.query(User).filter(User.is_demo.is_(False), User.role == "leader").count() > 0
    )

    if payload.account_type == "customer":
        target_role = "customer"
    elif (
        email == "sonyvakode648@gmail.com"
        and payload.account_type in ("auto", "leader")
        and not has_real_leader
    ):
        target_role = "leader"
    elif payload.account_type == "leader":
        if len(clean_group_name) >= 2 or real_user_count == 0:
            target_role = "leader"
        else:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Enter your SHG Group Name to register a new SHG Group & Leader account, or register as an SHG Member or Customer.",
            )
    else:
        target_role = "member"

    if target_role == "leader":
        resolved_group_name = clean_group_name if len(clean_group_name) >= 2 else f"{full_name}'s SHG Group"
        group, user = _create_leader_with_group(
            db,
            group_name=resolved_group_name,
            leader_name=full_name,
            email=email,
            password_hash=hash_password(secrets.token_urlsafe(32)),
            preferred_language=payload.preferred_language,
            village_or_city=payload.village_or_city,
            district=payload.district,
            state=payload.state,
            phone=phone_clean,
            audit_action="user_registered_firebase",
        )
        db.commit()
        db.refresh(user)
        token = create_access_token(user.id, user.role, user.group_id, user.email, user.full_name)
        _set_session_cookie(request, response, token)
        return {
            "access_token": token,
            "token_type": "bearer",
            "user": _serialize_user(user, db),
            "created": True,
        }

    if payload.group_id is not None:
        group = db.query(SHGGroup).filter(SHGGroup.id == payload.group_id).first()
        if not group:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Selected SHG group was not found.",
            )
    else:
        group = db.query(SHGGroup).filter(SHGGroup.is_demo.is_(False)).order_by(SHGGroup.id.asc()).first()
        if not group:
            group = db.query(SHGGroup).order_by(SHGGroup.id.asc()).first()
        if not group:
            seed_demo_dataset(db)
            group = db.query(SHGGroup).order_by(SHGGroup.id.asc()).first()
    if not group:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No SHG group is available yet.",
        )

    user = User(
        group_id=group.id,
        email=email,
        phone=phone_clean,
        full_name=full_name,
        organization_name=org_clean if target_role == "customer" else None,
        password_hash=hash_password(secrets.token_urlsafe(32)),
        role=target_role,
        preferred_language=payload.preferred_language,
        is_active=True,
        is_demo=False,
    )
    db.add(user)
    db.flush()

    if target_role == "member":
        next_num = db.query(Member).count() + 1
        code = f"MEM-{next_num:03d}"
        while db.query(Member).filter(Member.member_code == code).first():
            next_num += 1
            code = f"MEM-{next_num:03d}"
        member = Member(
            group_id=group.id,
            user_id=user.id,
            member_code=code,
            full_name=full_name,
            phone=phone_clean or "Not provided",
            available_capacity=120,
            active_status=True,
            preferred_language=payload.preferred_language,
            is_demo=False,
        )
        db.add(member)
        db.flush()

    record_audit_log(
        db,
        group_id=group.id,
        user=user,
        action="user_registered_firebase",
        entity_type="user",
        entity_id=user.id,
        new_state={"email": email, "role": target_role},
    )
    db.commit()
    db.refresh(user)

    token = create_access_token(user.id, user.role, user.group_id, user.email, user.full_name)
    _set_session_cookie(request, response, token)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": _serialize_user(user, db),
        "created": True,
    }


@router.post("/auth/logout")
def logout(request: Request, response: Response):
    if _is_https_request(request):
        response.headers.append(
            "Set-Cookie",
            f"{SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned",
        )
    else:
        response.delete_cookie(key=SESSION_COOKIE_NAME, path="/")
    return {"message": "Signed out successfully."}


@router.get("/auth/me")
def get_me(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return _serialize_user(current_user, db)


@router.put("/auth/profile")
def update_profile(
    payload: UpdateProfileRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    prev = {"full_name": current_user.full_name, "phone": current_user.phone, "lang": current_user.preferred_language}
    current_user.full_name = payload.full_name.strip()
    current_user.phone = payload.phone.strip() if payload.phone else None
    current_user.preferred_language = payload.preferred_language

    member = db.query(Member).filter(Member.user_id == current_user.id).first()
    if member:
        member.full_name = current_user.full_name
        if current_user.phone:
            member.phone = current_user.phone
        member.preferred_language = current_user.preferred_language

    record_audit_log(
        db,
        group_id=current_user.group_id,
        user=current_user,
        action="profile_updated",
        entity_type="user",
        entity_id=current_user.id,
        previous_state=prev,
        new_state={"full_name": current_user.full_name, "lang": current_user.preferred_language},
    )
    db.commit()
    return _serialize_user(current_user, db)


@router.post("/auth/change-password")
def change_password(
    payload: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect.",
        )
    current_user.password_hash = hash_password(payload.new_password)
    record_audit_log(
        db,
        group_id=current_user.group_id,
        user=current_user,
        action="password_changed",
        entity_type="user",
        entity_id=current_user.id,
    )
    db.commit()
    return {"message": "Password updated successfully."}


@router.get("/group")
def get_group(current_user: User = Depends(require_internal_user), db: Session = Depends(get_db)):
    group = db.query(SHGGroup).filter(SHGGroup.id == current_user.group_id).first()
    if not group:
        raise HTTPException(status_code=404, detail="SHG group not found.")
    return {
        "id": group.id,
        "name": group.name,
        "registration_no": group.registration_no,
        "village_or_city": group.village_or_city,
        "district": group.district,
        "state": group.state,
        "default_payout_rate": group.default_payout_rate,
        "default_markup_pct": group.default_markup_pct,
        "default_currency": group.default_currency,
    }


@router.put("/group")
def update_group(
    payload: GroupSettingsUpdate,
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    group = db.query(SHGGroup).filter(SHGGroup.id == leader.group_id).first()
    if not group:
        raise HTTPException(status_code=404, detail="SHG group not found.")
    prev = {"name": group.name, "default_payout_rate": group.default_payout_rate}
    group.name = payload.name.strip()
    group.registration_no = payload.registration_no
    group.village_or_city = payload.village_or_city
    group.district = payload.district
    group.state = payload.state
    group.default_payout_rate = payload.default_payout_rate
    group.default_markup_pct = payload.default_markup_pct

    record_audit_log(
        db,
        group_id=group.id,
        user=leader,
        action="group_settings_updated",
        entity_type="shg_group",
        entity_id=group.id,
        previous_state=prev,
        new_state={"name": group.name, "default_payout_rate": group.default_payout_rate},
    )
    db.commit()
    return {"message": "Group settings updated.", "group": get_group(leader, db)}


@router.get("/public/group-overview")
@router.get("/public/demo-preview")
def public_demo_preview(db: Session = Depends(get_db)):
    """Public non-sensitive overview of the Sakhi Women's Self-Help Group workspace."""
    return get_public_demo_preview(db)


@router.post("/system/seed-demo")
def trigger_demo_seed(db: Session = Depends(get_db)):
    """Initializes the Sakhi Women's Self-Help Group workspace without affecting user-created groups."""
    return seed_demo_dataset(db)


@router.post("/system/open-workspace")
@router.post("/system/launch-demo")
def launch_interactive_demo(request: Request, response: Response, db: Session = Depends(get_db)):
    """
    Ensures the Sakhi Women's Self-Help Group workspace exists in DB
    and issues an authenticated leader session for Kavitha Rao.
    """
    seed_result = seed_demo_dataset(db)
    demo_leader = get_demo_leader(db)
    if not demo_leader:
        raise HTTPException(status_code=500, detail="Unable to initialize group leader account.")

    demo_order = (
        db.query(Order)
        .filter(Order.group_id == demo_leader.group_id, Order.order_code == "ORD-2026-101")
        .first()
    )
    if not demo_order:
        demo_order = db.query(Order).filter(Order.group_id == demo_leader.group_id).first()

    token = create_access_token(
        demo_leader.id, demo_leader.role, demo_leader.group_id, demo_leader.email, demo_leader.full_name
    )
    _set_session_cookie(request, response, token)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": _serialize_user(demo_leader, db),
        "demo_order_id": demo_order.id if demo_order else None,
        "seeded_now": seed_result.get("seeded", False),
    }


@router.post("/system/reset-demo")
def reset_demo_data_endpoint(
    request: Request,
    response: Response,
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    """
    Leader-only Demo Reset: deletes and restores ONLY the `is_demo=True`
    Sakhi Women's Self-Help Group dataset. Real user groups and records remain untouched.
    """
    was_demo_leader = bool(leader.is_demo)
    result = reset_demo_dataset(db)

    refreshed_token = None
    refreshed_user = None
    if was_demo_leader:
        new_demo_leader = get_demo_leader(db)
        if new_demo_leader:
            refreshed_token = create_access_token(
                new_demo_leader.id,
                new_demo_leader.role,
                new_demo_leader.group_id,
                new_demo_leader.email,
                new_demo_leader.full_name,
            )
            _set_session_cookie(request, response, refreshed_token)
            refreshed_user = _serialize_user(new_demo_leader, db)

    return {
        **result,
        "access_token": refreshed_token,
        "user": refreshed_user,
    }


@router.get("/public/workspace-accounts")
def list_workspace_accounts(db: Session = Depends(get_db)):
    """Lists the active leader and member accounts inside Sakhi Women's Self-Help Group for role switching."""
    grp = get_demo_group(db)
    if not grp:
        seed_demo_dataset(db)
        grp = get_demo_group(db)
    if not grp:
        return {"group_name": DEMO_GROUP_NAME, "accounts": []}

    users = (
        db.query(User)
        .filter(User.group_id == grp.id, User.is_demo.is_(True), User.is_active.is_(True))
        .order_by(User.role.asc(), User.id.asc())
        .all()
    )
    # Place leader first, then members, then customer buyer account
    role_rank = {"leader": 0, "member": 1, "customer": 2}
    ordered = sorted(users, key=lambda u: (role_rank.get(u.role, 3), u.id))
    accounts = []
    for u in ordered:
        member = db.query(Member).filter(Member.user_id == u.id).first()
        skills = [link.skill.name for link in member.skill_links if link.skill] if member else []
        accounts.append({
            "user_id": u.id,
            "full_name": u.full_name,
            "organization_name": u.organization_name,
            "role": u.role,
            "preferred_language": u.preferred_language,
            "member_id": member.id if member else None,
            "member_code": member.member_code if member else None,
            "skills": skills,
        })
    return {"group_name": grp.name, "accounts": accounts}


@router.post("/auth/switch-account")
def switch_workspace_account(
    payload: SwitchAccountRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    """Switches session to a selected leader or member account inside the Sakhi SHG workspace."""
    grp = get_demo_group(db)
    if not grp:
        raise HTTPException(status_code=404, detail="Active workspace not found.")

    target_user = (
        db.query(User)
        .filter(
            User.id == payload.user_id,
            User.group_id == grp.id,
            User.is_demo.is_(True),
            User.is_active.is_(True),
        )
        .first()
    )
    if not target_user:
        raise HTTPException(status_code=404, detail="Selected account is not available for switching.")

    token = create_access_token(
        target_user.id, target_user.role, target_user.group_id, target_user.email, target_user.full_name
    )
    _set_session_cookie(request, response, token)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": _serialize_user(target_user, db),
    }


@router.get("/public/shg-groups")
def list_public_shg_groups(db: Session = Depends(get_db)):
    """Public list of SHG groups so registering members can optionally pick an SHG group."""
    groups = db.query(SHGGroup).order_by(SHGGroup.is_demo.asc(), SHGGroup.id.asc()).all()
    return [
        {
            "id": g.id,
            "name": g.name,
            "village_or_city": g.village_or_city,
            "state": g.state,
            "is_demo": bool(g.is_demo),
        }
        for g in groups
    ]
