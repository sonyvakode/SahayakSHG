from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from backend.app.agents.orchestrator import get_agents_status_payload, run_order_lifecycle_agents
from backend.app.core.database import get_db
from backend.app.core.security import require_internal_user
from backend.app.models.entities import Allocation, Member, Order, User

router = APIRouter(tags=["Multi-Agent Orchestration"])


@router.get("/agents/status")
def get_agents_status(_current_user: User = Depends(require_internal_user)):
    return get_agents_status_payload()


@router.get("/agents/order-brief/{order_id}")
def get_order_agent_brief(
    order_id: int,
    lang: str = "en",
    current_user: User = Depends(require_internal_user),
    db: Session = Depends(get_db),
):
    order = db.query(Order).filter(Order.id == order_id, Order.group_id == current_user.group_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")

    if current_user.role == "member":
        member = db.query(Member).filter(Member.user_id == current_user.id).first()
        alloc = (
            db.query(Allocation)
            .filter(Allocation.order_id == order.id, Allocation.member_id == (member.id if member else -1))
            .first()
        )
        if not alloc:
            raise HTTPException(status_code=403, detail="You are not assigned to this order.")

    return run_order_lifecycle_agents(db, order, lang=lang)
