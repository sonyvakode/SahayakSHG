import os
import re
import secrets
import threading
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from typing import Optional

import bcrypt
import httpx
import jwt
from cryptography.x509 import load_pem_x509_certificate
from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from backend.app.core.config import settings
from backend.app.core.database import get_db
from backend.app.models.entities import Member, SHGGroup, User

SESSION_COOKIE_NAME = "sahayakshg_session"
_GOOGLE_CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com"
_certs_lock = threading.Lock()
_certs_cache: dict[str, object] = {"certs": {}, "expires_at": 0.0}


def _fetch_google_x509_certs(force_refresh: bool = False) -> dict[str, str]:
    now = time.monotonic()
    with _certs_lock:
        cached_certs = _certs_cache["certs"]
        expires_at = float(_certs_cache["expires_at"])
        if not force_refresh and isinstance(cached_certs, dict) and cached_certs and now < expires_at:
            return cached_certs

        try:
            resp = httpx.get(_GOOGLE_CERTS_URL, timeout=8.0)
            resp.raise_for_status()
            certs = resp.json()
            if not isinstance(certs, dict) or not certs:
                raise ValueError("Empty certificate map from Google.")
        except Exception:
            if isinstance(cached_certs, dict) and cached_certs:
                return cached_certs
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Unable to verify Firebase credentials right now. Please try again.",
            )

        max_age = 300
        cc = resp.headers.get("Cache-Control", "")
        m = re.search(r"max-age=(\d+)", cc)
        if m:
            max_age = max(60, int(m.group(1)))

        _certs_cache["certs"] = certs
        _certs_cache["expires_at"] = now + max_age
        return certs


def verify_firebase_id_token(id_token: str) -> dict:
    project_id = settings.FIREBASE_PROJECT_ID
    if not project_id:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Firebase authentication is not configured on this server.",
        )

    try:
        header = jwt.get_unverified_header(id_token)
    except jwt.InvalidTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid Firebase authentication token.",
        )

    kid = header.get("kid")
    if not kid or not isinstance(kid, str):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing key identifier in Firebase token.",
        )

    certs = _fetch_google_x509_certs(force_refresh=False)
    cert_pem = certs.get(kid)
    if not cert_pem:
        certs = _fetch_google_x509_certs(force_refresh=True)
        cert_pem = certs.get(kid)

    if not cert_pem:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unrecognized Firebase signing key.",
        )

    try:
        cert_obj = load_pem_x509_certificate(cert_pem.encode("utf-8"))
        public_key = cert_obj.public_key()
        claims = jwt.decode(
            id_token,
            key=public_key,
            algorithms=["RS256"],
            audience=project_id,
            issuer=f"https://securetoken.google.com/{project_id}",
            leeway=30,
            options={"require": ["exp", "iat", "sub", "aud", "iss"]},
        )
    except jwt.ExpiredSignatureError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Your Google sign-in session expired. Please sign in again.",
        )
    except jwt.InvalidTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid Firebase authentication token.",
        )

    sub = claims.get("sub")
    if not isinstance(sub, str) or not sub.strip() or len(sub) > 128:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid subject in Firebase authentication token.",
        )
    return claims


def hash_password(password: str) -> str:
    salt = bcrypt.gensalt(rounds=12)
    return bcrypt.hashpw(password.encode("utf-8"), salt).decode("utf-8")


def verify_password(plain_password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(plain_password.encode("utf-8"), password_hash.encode("utf-8"))
    except Exception:
        return False


def create_access_token(
    user_id: int,
    role: str,
    group_id: int,
    email: Optional[str] = None,
    full_name: Optional[str] = None,
) -> str:
    now = datetime.now(timezone.utc)
    payload: dict[str, object] = {
        "sub": str(user_id),
        "role": role,
        "group_id": group_id,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)).timestamp()),
    }
    if email:
        payload["email"] = email
    if full_name:
        payload["name"] = full_name
    return jwt.encode(payload, settings.JWT_SECRET, algorithm=settings.JWT_ALGORITHM)


def decode_access_token(token: str) -> dict:
    try:
        return jwt.decode(token, settings.JWT_SECRET, algorithms=[settings.JWT_ALGORITHM])
    except jwt.ExpiredSignatureError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Your session has expired. Please sign in again.",
        )
    except jwt.InvalidTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token.",
        )


def _extract_token(request: Request) -> tuple[Optional[str], bool]:
    auth_header = request.headers.get("Authorization")
    if auth_header and auth_header.lower().startswith("bearer "):
        return auth_header.split(" ", 1)[1].strip(), False
    cookie_token = request.cookies.get(SESSION_COOKIE_NAME)
    if cookie_token:
        return cookie_token, True
    return None, False


def _enforce_cookie_csrf(request: Request) -> None:
    if request.method in ("POST", "PUT", "PATCH", "DELETE"):
        has_custom_header = request.headers.get("X-Requested-With") == "SahayakSHG"
        origin = request.headers.get("Origin")
        host = (request.headers.get("X-Forwarded-Host") or request.headers.get("Host") or "").split(",")[0].strip().lower()
        origin_netloc = ""
        if origin:
            from urllib.parse import urlparse
            origin_netloc = urlparse(origin).netloc.lower()
        origin_matches = bool(origin_netloc and host and origin_netloc == host)
        if not (has_custom_header or origin_matches):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="CSRF validation failed for cookie-authenticated mutation.",
            )


def get_current_user(request: Request, db: Session = Depends(get_db)) -> User:
    token, from_cookie = _extract_token(request)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )
    if from_cookie:
        _enforce_cookie_csrf(request)

    payload = decode_access_token(token)
    user_id = int(payload["sub"])
    user = db.query(User).filter(User.id == user_id).first()
    token_email = (payload.get("email") or "").lower().strip()
    if not user and token_email:
        user = db.query(User).filter(User.email == token_email).first()

    if (
        not user
        and token_email
        and os.environ.get("VERCEL")
        and settings.DATABASE_URL.startswith("sqlite")
    ):
        role_claim = payload.get("role")
        if role_claim in ("leader", "member", "customer"):
            group = (
                db.query(SHGGroup)
                .filter(SHGGroup.id == int(payload.get("group_id") or 0))
                .first()
                or db.query(SHGGroup).order_by(SHGGroup.id.asc()).first()
            )
            if group:
                full_name_claim = (payload.get("name") or token_email.split("@")[0] or "SahayakSHG User").strip()[:140]
                user = User(
                    group_id=group.id,
                    email=token_email,
                    full_name=full_name_claim,
                    password_hash=hash_password(secrets.token_urlsafe(24)),
                    role=role_claim,
                    preferred_language="en",
                    is_active=True,
                    is_demo=False,
                )
                db.add(user)
                db.flush()
                if role_claim == "member":
                    next_num = db.query(Member).count() + 1
                    code = f"MEM-{next_num:03d}"
                    while db.query(Member).filter(Member.member_code == code).first():
                        next_num += 1
                        code = f"MEM-{next_num:03d}"
                    db.add(
                        Member(
                            group_id=group.id,
                            user_id=user.id,
                            member_code=code,
                            full_name=full_name_claim,
                            phone="Not provided",
                            available_capacity=120,
                            active_status=True,
                            preferred_language="en",
                            is_demo=False,
                        )
                    )
                db.commit()
                db.refresh(user)

    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account is inactive or no longer exists.",
        )
    return user


def require_leader(current_user: User = Depends(get_current_user)) -> User:
    if current_user.role != "leader":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Group Leader permissions are required for this action.",
        )
    return current_user


def require_internal_user(current_user: User = Depends(get_current_user)) -> User:
    if current_user.role not in ("leader", "member"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="SHG workspace permissions are required for this action.",
        )
    return current_user


def require_customer(current_user: User = Depends(get_current_user)) -> User:
    if current_user.role != "customer":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Customer account permissions are required for this action.",
        )
    return current_user


class SlidingWindowRateLimiter:
    """In-memory per-user sliding-window rate limiter for AI endpoints."""

    def __init__(self, max_requests: int = 15, window_seconds: int = 60):
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def check(self, key: str) -> None:
        now = time.monotonic()
        bucket = self._hits[key]
        while bucket and (now - bucket[0]) > self.window_seconds:
            bucket.popleft()
        if len(bucket) >= self.max_requests:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many AI requests. Please wait a minute before trying again.",
            )
        bucket.append(now)


ai_rate_limiter = SlidingWindowRateLimiter(max_requests=20, window_seconds=60)
