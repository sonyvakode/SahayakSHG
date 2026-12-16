import math


QUALITY_SCORECARD = {
    "version": "1.0",
    "pass_score": 80,
    "minimum_criterion_rating": 3,
    "criteria": [
        {
            "key": "workmanship",
            "name": "Workmanship and finish",
            "weight": 30,
            "guidance": "Check stitching, joining, seams, edges, and overall finish.",
        },
        {
            "key": "specification_compliance",
            "name": "Order specification",
            "weight": 25,
            "guidance": "Check size, colour, design, quantity, and customer-specific requirements.",
        },
        {
            "key": "material_construction",
            "name": "Material and construction",
            "weight": 20,
            "guidance": "Check the correct material, secure construction, and absence of visible defects.",
        },
        {
            "key": "function_durability",
            "name": "Function and durability",
            "weight": 15,
            "guidance": "Check that the item works as intended and handles normal use.",
        },
        {
            "key": "cleanliness_packaging",
            "name": "Cleanliness and packaging",
            "weight": 10,
            "guidance": "Check cleanliness, loose threads or marks, and packaging where required.",
        },
    ],
}


def calculate_quality_scorecard(ratings: dict[str, int]) -> dict[str, object]:
    score = math.floor(
        sum(
            ratings[criterion["key"]] * criterion["weight"] / 5
            for criterion in QUALITY_SCORECARD["criteria"]
        )
        + 0.5
    )
    passed = score >= QUALITY_SCORECARD["pass_score"] and all(
        rating >= QUALITY_SCORECARD["minimum_criterion_rating"] for rating in ratings.values()
    )
    return {
        "version": QUALITY_SCORECARD["version"],
        "ratings": ratings,
        "score": score,
        "recommendation": "meets_standard" if passed else "review_or_rework",
    }
