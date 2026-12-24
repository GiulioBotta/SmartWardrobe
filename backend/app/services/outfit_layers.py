"""The fork's layering rules: knitwear is a mid layer and the weather picks the jacket.

Upstream's vocabulary gives a hoodie the outer slot and a sweater the top's slot, so a hoodie
passes for a jacket and a shirt under a sweater counts as two tops. The vocabulary stays as it
is (the tagger, the learning code and the frontend share it); these helpers say instead how
the pieces of one outfit are worn, and the slot rules in app.utils.clothing run on that.
"""

import re
from uuid import UUID

from app.models.item import ClothingItem
from app.models.preference import UserPreference
from app.services.item_scorer import _is_heavy_layer, _resolve_temp_thresholds, rain_likely
from app.services.weather_service import WeatherData
from app.utils.garment_vocabulary import ITEM_ROLE, WORN_ALONE_TYPES

# Every outfit gets a jacket below this, and up to OUTERWEAR_IN_RAIN_BELOW_C when it rains.
OUTERWEAR_BELOW_C = 15.0
OUTERWEAR_IN_RAIN_BELOW_C = 18.0

KNIT_TYPES = frozenset({"sweater"}) | WORN_ALONE_TYPES
# Vocabulary types standing for "worn as the top" and "worn over the top".
_AS_TOP = "sweater"
_AS_MID_LAYER = "cardigan"

WINTER, MID_SEASON, RAIN = "winter", "mid_season", "rain"
_RAIN_WORDS = re.compile(
    r"\b(rain\w*|waterproof|impermeabil\w*|antipioggia|(da|per) pioggia|k-?way|slicker|(hard|rain) ?shell)\b"
)
_WINTER_WORDS = re.compile(r"\b(puffer|parka|piumino|montone|shearling|down|padded|imbottit\w)\b")
_MID_SEASON_WORDS = re.compile(r"\b(trench|windbreaker|harrington|bomber|denim|blazer)\b")
_MILD_SEASONS = {"spring", "summer", "all-season"}
# Materials that rain ruins, avoided on a wet day when another warm jacket is there.
_RAIN_SHY_MATERIALS = {"wool", "suede", "shearling"}


def _type(item: ClothingItem) -> str:
    return (item.type or "").lower()


def is_outerwear(item: ClothingItem) -> bool:
    return ITEM_ROLE.get(_type(item)) == "outer_layer" and _type(item) not in KNIT_TYPES


def is_plain_top(item: ClothingItem) -> bool:
    return ITEM_ROLE.get(_type(item)) == "base_top" and _type(item) not in KNIT_TYPES


def is_knit(item: ClothingItem) -> bool:
    return _type(item) in KNIT_TYPES


def outerwear_kind(item: ClothingItem) -> str | None:
    """WINTER, MID_SEASON or RAIN, or None for a piece that is not a jacket.

    The subtype and the name are read first because the user can edit both, then material and
    seasons.
    """
    if not is_outerwear(item):
        return None
    words = f"{item.subtype or ''} {item.name or ''}".lower()
    if _RAIN_WORDS.search(words):
        return RAIN
    if _WINTER_WORDS.search(words):
        return WINTER
    if _MID_SEASON_WORDS.search(words):
        return MID_SEASON
    if _is_heavy_layer(_type(item), (item.material or "").lower(), (item.subtype or "").lower()):
        return WINTER
    seasons = {s.lower() for s in item.season or []}
    return WINTER if "winter" in seasons and not seasons & _MILD_SEASONS else MID_SEASON


def outerwear_pool(
    items: list[ClothingItem], weather: WeatherData, preferences: UserPreference | None
) -> list[ClothingItem]:
    """The jackets that suit the weather, empty when none is needed (or owned).

    Winter jackets go below the user's cold threshold, mid-season ones up to
    OUTERWEAR_BELOW_C, rain jackets only on a wet day, where in the cold they compete with the
    winter jackets that stand the rain. When the right kind is missing the next best one is
    used, except a winter jacket on a day that only needs cover from the rain. The colder of
    actual and felt temperature counts, so wind does too.
    """
    temp = min(weather.temperature, weather.feels_like)
    wet = rain_likely(weather)
    if temp >= (OUTERWEAR_IN_RAIN_BELOW_C if wet else OUTERWEAR_BELOW_C):
        return []

    kinds: dict[str, list[ClothingItem]] = {WINTER: [], MID_SEASON: [], RAIN: []}
    for item in items:
        if kind := outerwear_kind(item):
            kinds[kind].append(item)

    cold_threshold, _ = _resolve_temp_thresholds(preferences)
    if temp < cold_threshold:
        hardy = [i for i in kinds[WINTER] if (i.material or "").lower() not in _RAIN_SHY_MATERIALS]
        order = [hardy + kinds[RAIN] if wet else [], kinds[WINTER], kinds[MID_SEASON]]
    else:
        order = [kinds[RAIN] if wet else [], kinds[MID_SEASON]]
        if temp < OUTERWEAR_BELOW_C:
            order.append(kinds[WINTER])
    # A rain jacket on a dry day only beats having no jacket at all.
    if temp < OUTERWEAR_BELOW_C:
        order.append(kinds[RAIN])
    return next((pool for pool in order if pool), [])


def worn_types(item_ids: list[UUID], item_type_map: dict[UUID, str]) -> dict[UUID, str]:
    """`item_type_map` with the knitwear of this outfit typed by how it is worn.

    Over a top or a dress, sweaters and hoodies take the mid layer. With nothing else to dress
    the upper body one of them is the top, a sweater before a hoodie. Neither is ever the outer
    layer.
    """
    knits = [i for i in item_ids if item_type_map.get(i) in KNIT_TYPES]
    if not knits:
        return item_type_map
    has_top = any(
        ITEM_ROLE.get(item_type_map.get(i, "")) in ("base_top", "full_body")
        for i in item_ids
        if i not in knits
    )
    worn = {**item_type_map, **dict.fromkeys(knits, _AS_MID_LAYER)}
    if not has_top:
        top = next((i for i in knits if item_type_map[i] not in WORN_ALONE_TYPES), knits[0])
        worn[top] = _AS_TOP
    return worn


def layering_note(jacket_numbers: list[int]) -> str:
    """Prompt lines that override the generic "ONE top" and "add outerwear" rules."""
    lines = [
        "LAYERS (these rules win over the ones below):",
        "- A sweater or hoodie may be worn alone or over ONE shirt, t-shirt or polo.",
        "- A sweater or hoodie is never the outer layer; only a jacket or coat is.",
    ]
    if jacket_numbers:
        refs = ", ".join(f"[{n}]" for n in sorted(jacket_numbers))
        lines.append(f"- The weather calls for a jacket: every outfit MUST include one of {refs}.")
    else:
        lines.append("- No jacket or coat is needed today.")
    return "\n".join(lines)
