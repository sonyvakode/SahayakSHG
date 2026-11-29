import json
from datetime import date, timedelta
from typing import Optional

from fastapi import HTTPException, status
from google import genai
from google.genai import types
from google.genai.errors import APIError
from pydantic import ValidationError

from backend.app.core.config import settings
from backend.app.schemas.schemas import GeminiExtractedOrderSchema


EXTRACTION_SYSTEM_PROMPT = """
You are an order intake extraction assistant for SahayakSHG, a platform supporting Women's Self-Help Groups in India.
Extract structured bulk order details from a spoken or typed transcript in English, Hindi, Telugu, or Kannada (or code-mixed Indian English/Hindi/Telugu/Kannada).
Rules:
1. Extract only facts present or directly implied in the transcript. Do not fabricate buyer names or costs that were not mentioned; set unmentioned optional numbers or strings to null.
2. If duration is mentioned (e.g. "in 20 days", "20 दिनों में", "20 రోజుల్లో", "20 ದಿನಗಳಲ್ಲಿ"), set delivery_days as an integer.
3. If material cost, labour cost, or overhead cost is mentioned per unit/bag/piece, map them to material_cost_per_unit, labour_cost_per_unit, overhead_cost_per_unit in INR.
4. Infer practical required_skills from the product if obvious (e.g. Cotton Bags -> ["Stitching", "Packing"]), otherwise return an empty list.
5. Normalize product_name into clean title case English (while preserving original details in notes if helpful).
6. Return valid JSON matching the requested schema.
""".strip()


def extract_order_from_transcript(transcript: str, language: str = "en") -> dict:
    api_key = settings.GEMINI_API_KEY
    if not api_key or api_key == "MY_GEMINI_API_KEY":
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Gemini API key is not configured on the server. "
                "Set GEMINI_API_KEY in the server environment / Settings > Secrets to enable AI order extraction, "
                "or use the Manual Order Entry form."
            ),
        )

    cleaned = transcript.strip()
    if len(cleaned) < 5:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Transcript is too short to extract order details.",
        )

    client = genai.Client(
        api_key=api_key,
        http_options={"headers": {"User-Agent": "aistudio-build"}},
    )

    prompt = (
        f"Expected spoken language hint: {language}.\n"
        f"Transcript:\n\"\"\"{cleaned}\"\"\""
    )

    try:
        response = client.models.generate_content(
            model=settings.GEMINI_MODEL,
            contents=prompt,
            config=types.GenerateContentConfig(
                system_instruction=EXTRACTION_SYSTEM_PROMPT,
                response_mime_type="application/json",
                response_schema=GeminiExtractedOrderSchema,
            ),
        )
    except APIError as exc:
        code = getattr(exc, "code", None)
        msg = str(exc)
        if code == 429 or "RESOURCE_EXHAUSTED" in msg:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Gemini API rate limit or quota exceeded. Please wait and retry or use manual entry.",
            )
        if code in (401, 403) or "PERMISSION_DENIED" in msg or "API_KEY_INVALID" in msg:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Gemini API key was rejected by upstream service. Verify GEMINI_API_KEY in server configuration.",
            )
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Gemini API request failed: {msg}",
        )
    except TimeoutError:
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail="Gemini API timed out while processing the transcript. Please retry.",
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Unexpected error calling Gemini API: {str(exc)}",
        )

    raw_text = (response.text or "").strip()
    if not raw_text:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Gemini returned an empty response for the transcript.",
        )

    try:
        parsed_json = json.loads(raw_text)
        validated = GeminiExtractedOrderSchema.model_validate(parsed_json)
    except (json.JSONDecodeError, ValidationError) as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"AI output could not be validated into a structured order: {str(exc)}",
        )

    # Resolve delivery_deadline from delivery_date or delivery_days
    resolved_deadline: Optional[str] = None
    if validated.delivery_date:
        try:
            date.fromisoformat(validated.delivery_date)
            resolved_deadline = validated.delivery_date
        except ValueError:
            resolved_deadline = None
    if not resolved_deadline and validated.delivery_days:
        resolved_deadline = (date.today() + timedelta(days=validated.delivery_days)).isoformat()
    if not resolved_deadline:
        resolved_deadline = (date.today() + timedelta(days=14)).isoformat()

    data = validated.model_dump()
    data["resolved_delivery_deadline"] = resolved_deadline
    data["model_used"] = settings.GEMINI_MODEL
    data["requires_human_confirmation"] = True
    return data
