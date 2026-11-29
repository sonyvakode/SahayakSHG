import re
from datetime import date, timedelta
from typing import Optional

from fastapi import HTTPException, status

from backend.app.ai.gemini_order_extractor import extract_order_from_transcript
from backend.app.core.config import settings


_PRODUCT_RULES: list[tuple[list[str], str, str, list[str]]] = [
    (
        ["cotton bag", "cotton tote", "cloth bag", "కాటన్ బ్యాగ్", "कॉटन बैग", "ಕಾಟನ್ ಬ್ಯಾಗ್", "कापूस"],
        "Cotton Bags",
        "bags",
        ["Stitching", "Finishing", "Packing"],
    ),
    (
        ["jute bag", "jute tote", "జ్యూట్ బ్యాగ్", "जूट बैग", "ಜ್ಯೂಟ್ ಬ್ಯಾಗ್"],
        "Jute Tote Bags",
        "bags",
        ["Stitching", "Finishing"],
    ),
    (
        ["millet", "snack", "pouch", "చిరుధాన్య", "मिलेट", "ಸಿರಿಧಾನ್ಯ"],
        "Millet Snack Pouches",
        "pouches",
        ["Packing"],
    ),
    (
        ["spice", "masala", "మసాలా", "मसाला", "ಮಸಾಲೆ"],
        "Spice Boxes",
        "boxes",
        ["Packing"],
    ),
    (
        ["diya", "terracotta", "దీప", "दिया", "दीया", "ದೀಪ"],
        "Terracotta Diya Sets",
        "sets",
        ["Finishing", "Packing"],
    ),
    (
        ["pickle", "pachadi", "ఆవకాయ", "अचार", "ಉಪ್ಪಿನಕಾಯಿ"],
        "Homemade Pickle Jars",
        "jars",
        ["Packing"],
    ),
    (
        ["embroidery", "dupatta", "blouse", "చీర", "दुपट्टा", "ಕುಪ್ಪಸ"],
        "Embroidered Garments",
        "pieces",
        ["Embroidery", "Stitching"],
    ),
    (
        ["bag", "bags", "బ్యాగ్", "బ్యాగులు", "बैग", "ब्याग", "ಬ್ಯಾಗ್"],
        "Handmade Cotton Bags",
        "bags",
        ["Stitching", "Packing"],
    ),
]


def _extract_number_before(pattern: str, text: str) -> Optional[float]:
    m = re.search(pattern, text, re.IGNORECASE)
    if not m:
        return None
    try:
        return float(m.group(1).replace(",", ""))
    except ValueError:
        return None


def _compute_missing_fields(data: dict) -> tuple[list[str], list[str]]:
    missing: list[str] = []
    prompts: list[str] = []
    if not data.get("buyer_name"):
        missing.append("buyer_name")
        prompts.append("Buyer or organization name was not mentioned. Please enter who placed this order.")
    if data.get("material_cost_per_unit") is None:
        missing.append("material_cost_per_unit")
        prompts.append("Material cost per unit was not specified. Confirm material cost before finalizing pricing.")
    if data.get("labour_cost_per_unit") is None:
        missing.append("labour_cost_per_unit")
        prompts.append("Labour cost per unit was not specified. Confirm member labour cost per piece.")
    if not data.get("delivery_days") and not data.get("delivery_date"):
        missing.append("delivery_deadline")
        prompts.append("Exact delivery timeframe was not specified; defaulted to 14 days for leader review.")
    if not data.get("quality_requirements"):
        missing.append("quality_requirements")
        prompts.append("Optional: add specific stitching or packaging quality expectations.")
    return missing, prompts


def _fallback_extract_order(transcript: str, language: str) -> dict:
    cleaned = transcript.strip()
    if len(cleaned) < 5:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Transcript is too short to extract order details.",
        )

    lower = cleaned.lower()

    # 1. Product, unit, and skills inference
    product_name = "Handmade SHG Order Items"
    unit = "units"
    skills: list[str] = ["Stitching", "Packing"]
    for keywords, pname, punit, pskills in _PRODUCT_RULES:
        if any(kw in lower for kw in keywords):
            product_name = pname
            unit = punit
            skills = pskills
            break

    # 2. Quantity detection
    qty = _extract_number_before(
        r"(\d[\d,]*)\s*(?:cotton\s+bags?|jute\s+bags?|bags?|pouches?|boxes?|jars?|sets?|pieces?|units?|pcs|బ్యాగులు|బ్యాగ్|बैग|पीस|ಬ್ಯಾಗ್)",
        cleaned,
    )
    if qty is None:
        qty = _extract_number_before(r"(?:need|want|order|quantity|make|produce)\s+(\d[\d,]*)", cleaned)
    if qty is None:
        nums = re.findall(r"\b(\d[\d,]*)\b", cleaned)
        qty = float(nums[0].replace(",", "")) if nums else 100.0
    quantity = max(1, min(int(round(qty)), 100000))

    # 3. Delivery days detection
    days = _extract_number_before(
        r"(\d+)\s*(?:days?|రోజుల్లో|రోజులలో|రోజులు|दिनों|दिन|ದಿನಗಳಲ್ಲಿ|ದಿನ)",
        cleaned,
    )
    delivery_days = int(round(days)) if days and 1 <= days <= 365 else None
    resolved_deadline = (date.today() + timedelta(days=delivery_days or 14)).isoformat()

    # 4. Costs detection
    material_cost = _extract_number_before(
        r"(?:material(?:\s+cost)?(?:\s+is)?|cloth\s+cost)\s*(?:rs\.?|inr|₹)?\s*(\d+(?:\.\d+)?)",
        cleaned,
    )
    if material_cost is None:
        material_cost = _extract_number_before(r"(\d+(?:\.\d+)?)\s*(?:rupees|rs\.?|inr|₹)?\s*(?:per\s+\w+\s+)?for\s+material", cleaned)

    labour_cost = _extract_number_before(
        r"(?:labour|labor|stitching|making)(?:\s+cost)?(?:\s+is)?\s*(?:rs\.?|inr|₹)?\s*(\d+(?:\.\d+)?)",
        cleaned,
    )
    overhead_cost = _extract_number_before(
        r"(?:overhead|packing|transport)(?:\s+cost)?(?:\s+is)?\s*(?:rs\.?|inr|₹)?\s*(\d+(?:\.\d+)?)",
        cleaned,
    )

    # 5. Buyer detection
    buyer_match = re.search(
        r"(?:buyer(?:\s+is)?|from|for)\s+([A-Z][A-Za-z0-9\s&'-]{2,45}?)(?:\.|,|with|need|deliver|in\s+\d|$)",
        cleaned,
    )
    buyer_name = buyer_match.group(1).strip() if buyer_match else None
    if buyer_name and buyer_name.lower() in {"cotton bags", "bags", "stitching", "material", "delivery"}:
        buyer_name = None

    # 6. Quality cues
    quality_notes = []
    if any(w in lower for w in ("double stitch", "reinforced", "strong handle", "neat finishing", "export quality")):
        quality_notes.append("Reinforced stitching and neat finishing requested")
    if "eco" in lower or "organic" in lower:
        quality_notes.append("Eco-friendly natural finish")
    quality_requirements = "; ".join(quality_notes) if quality_notes else None

    result = {
        "product_name": product_name,
        "quantity": quantity,
        "unit": unit,
        "buyer_name": buyer_name,
        "delivery_days": delivery_days,
        "delivery_date": None,
        "resolved_delivery_deadline": resolved_deadline,
        "material_cost_per_unit": material_cost,
        "labour_cost_per_unit": labour_cost,
        "overhead_cost_per_unit": overhead_cost,
        "quality_requirements": quality_requirements,
        "required_skills": skills,
        "notes": f"Parsed from {language} transcript for leader confirmation.",
        "detected_language": language,
        "model_used": "SahayakSHG Multilingual Rule Parser",
        "extraction_mode": "rule_based",
        "requires_human_confirmation": True,
    }
    missing, prompts = _compute_missing_fields(result)
    result["missing_fields"] = missing
    result["follow_up_prompts"] = prompts
    return result


def run_order_intake_agent(transcript: str, language: str = "en") -> dict:
    """
    Order Intake Agent:
    Uses Gemini structured extraction when GEMINI_API_KEY is available,
    and automatically falls back to deterministic multilingual parsing when
    external AI credentials or connectivity are unavailable.
    """
    cleaned = transcript.strip()
    if len(cleaned) < 5:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Transcript is too short to extract order details.",
        )

    api_key = settings.GEMINI_API_KEY
    if api_key and api_key != "MY_GEMINI_API_KEY":
        try:
            data = extract_order_from_transcript(cleaned, language)
            data["extraction_mode"] = "gemini"
            missing, prompts = _compute_missing_fields(data)
            data["missing_fields"] = missing
            data["follow_up_prompts"] = prompts
            return data
        except HTTPException as exc:
            # Re-raise input errors, fall back cleanly for external API unavailability/quota/network failures
            if exc.status_code == status.HTTP_400_BAD_REQUEST:
                raise
            fallback = _fallback_extract_order(cleaned, language)
            fallback["fallback_reason"] = exc.detail
            return fallback

    return _fallback_extract_order(cleaned, language)
