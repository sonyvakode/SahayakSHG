import json
from typing import Any, Optional
from sqlalchemy.orm import Session

from backend.app.models.entities import Approval, AuditLog, Notification, User


def record_audit_log(
    db: Session,
    *,
    group_id: int,
    user: Optional[User],
    action: str,
    entity_type: str,
    entity_id: Any,
    previous_state: Optional[dict] = None,
    new_state: Optional[dict] = None,
    metadata: Optional[dict] = None,
    actor_name_override: Optional[str] = None,
) -> AuditLog:
    entry = AuditLog(
        group_id=group_id,
        user_id=user.id if user else None,
        user_name=actor_name_override or (user.full_name if user else "System"),
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id),
        previous_state_json=json.dumps(previous_state, default=str) if previous_state is not None else None,
        new_state_json=json.dumps(new_state, default=str) if new_state is not None else None,
        metadata_json=json.dumps(metadata, default=str) if metadata is not None else None,
    )
    db.add(entry)
    return entry


def record_approval(
    db: Session,
    *,
    group_id: int,
    entity_type: str,
    entity_id: int,
    approver: User,
    status: str,
    previous_status: Optional[str],
    new_status: str,
    comments: Optional[str] = None,
) -> Approval:
    approval = Approval(
        group_id=group_id,
        entity_type=entity_type,
        entity_id=entity_id,
        approver_id=approver.id,
        approver_name=approver.full_name,
        status=status,
        previous_status=previous_status,
        new_status=new_status,
        comments=comments,
    )
    db.add(approval)
    return approval


def create_notification(
    db: Session,
    *,
    group_id: int,
    user_id: int,
    title: str,
    message: str,
    category: str,
    entity_type: Optional[str] = None,
    entity_id: Optional[int] = None,
) -> Notification:
    notif = Notification(
        group_id=group_id,
        user_id=user_id,
        title=title,
        message=message,
        category=category,
        entity_type=entity_type,
        entity_id=entity_id,
        is_read=False,
    )
    db.add(notif)
    return notif
