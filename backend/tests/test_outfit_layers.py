"""The fork's layering rules: knitwear as a mid layer and the right jacket for the weather."""

from datetime import datetime
from uuid import uuid4

import pytest

from app.models.item import ClothingItem, ItemStatus
from app.services.combo_scorer import build_combos
from app.services.outfit_filters import OutfitFilterError, check_pinned_conflicts
from app.services.outfit_layers import (
    MID_SEASON,
    RAIN,
    WINTER,
    outerwear_kind,
    outerwear_pool,
    worn_types,
)
from app.services.outfit_validation import validate_outfit_choice
from app.services.weather_service import WeatherData


def _item(kind, **fields) -> ClothingItem:
    return ClothingItem(
        id=uuid4(),
        type=kind,
        primary_color=fields.pop("color", "black"),
        colors=["black"],
        formality=fields.pop("formality", "casual"),
        pattern="solid",
        image_path=f"test/{uuid4()}.jpg",
        status=ItemStatus.ready,
        **fields,
    )


def _weather(temp, precipitation=0, feels_like=None) -> WeatherData:
    return WeatherData(
        temperature=temp,
        feels_like=temp if feels_like is None else feels_like,
        humidity=50,
        precipitation_chance=precipitation,
        precipitation_mm=0,
        wind_speed=10,
        condition="clear",
        condition_code=0,
        is_day=True,
        uv_index=5,
        timestamp=datetime(2026, 12, 24, 12, 0),
    )


def _puffer():
    return _item("jacket", subtype="puffer", material="down", season=["winter"])


def _overcoat():
    return _item("coat", subtype="overcoat", material="wool", season=["fall", "winter"])


def _work_jacket():
    return _item(
        "jacket", subtype="work jacket", material="canvas", season=["spring", "fall", "winter"]
    )


def _raincoat():
    return _item("jacket", subtype="raincoat", material="nylon", season=["spring", "fall"])


def _build(items, pinned=(), outer=None, cold=False):
    flat = {i.id: 1.0 for i in items}
    return build_combos(
        items, set(pinned), flat, flat, {}, need_outer=bool(outer), outer_pool=outer, cold=cold
    )


class TestOuterwearKind:
    def test_kinds(self):
        assert outerwear_kind(_puffer()) == WINTER
        assert outerwear_kind(_overcoat()) == WINTER
        assert outerwear_kind(_work_jacket()) == MID_SEASON
        assert outerwear_kind(_raincoat()) == RAIN
        assert outerwear_kind(_item("jacket", subtype="denim jacket")) == MID_SEASON
        assert outerwear_kind(_item("coat", subtype="trench")) == MID_SEASON

    @pytest.mark.parametrize("name", ["Giacca impermeabile blu", "Giacca da pioggia Quechua"])
    def test_the_name_tells_a_raincoat_when_the_subtype_does_not(self, name):
        assert outerwear_kind(_item("jacket", name=name)) == RAIN

    def test_seasons_decide_when_nothing_else_does(self):
        assert outerwear_kind(_item("jacket", season=["fall", "winter"])) == WINTER
        assert outerwear_kind(_item("jacket", season=["spring", "fall"])) == MID_SEASON

    @pytest.mark.parametrize("kind", ["hoodie", "sweater", "cardigan", "shirt"])
    def test_knitwear_is_never_outerwear(self, kind):
        assert outerwear_kind(_item(kind, material="wool")) is None


class TestOuterwearPool:
    def setup_method(self):
        self.puffer, self.coat = _puffer(), _overcoat()
        self.work, self.rain = _work_jacket(), _raincoat()
        self.all = [self.puffer, self.coat, self.work, self.rain, _item("hoodie")]

    def _pool(self, weather, items=None):
        return outerwear_pool(self.all if items is None else items, weather, None)

    def test_winter_jackets_below_the_cold_threshold(self):
        assert self._pool(_weather(3)) == [self.puffer, self.coat]

    def test_mid_season_jackets_between_cold_and_fifteen(self):
        assert self._pool(_weather(12)) == [self.work]
        assert self._pool(_weather(14.9)) == [self.work]

    def test_no_jacket_from_fifteen_up_when_dry(self):
        assert self._pool(_weather(15)) == []

    def test_wind_chill_counts(self):
        assert self._pool(_weather(16, feels_like=13)) == [self.work]

    def test_rain_calls_for_the_rain_jacket(self):
        assert self._pool(_weather(12, precipitation=80)) == [self.rain]
        assert self._pool(_weather(17, precipitation=80)) == [self.rain]

    def test_no_jacket_for_summer_rain(self):
        assert self._pool(_weather(25, precipitation=80)) == []

    def test_cold_rain_offers_rain_jackets_and_spares_wool(self):
        assert self._pool(_weather(3, precipitation=80)) == [self.puffer, self.rain]

    def test_a_rain_jacket_stays_home_on_a_dry_day(self):
        assert self._pool(_weather(12), [self.rain, self.work]) == [self.work]

    def test_the_next_best_kind_is_used_when_the_right_one_is_missing(self):
        assert self._pool(_weather(3), [self.work]) == [self.work]
        assert self._pool(_weather(12), [self.coat]) == [self.coat]
        assert self._pool(_weather(12, precipitation=80), [self.work]) == [self.work]

    def test_a_winter_jacket_is_not_forced_in_mild_rain(self):
        assert self._pool(_weather(17, precipitation=80), [self.puffer]) == []


class TestWornTypes:
    def _types(self, *kinds):
        ids = [uuid4() for _ in kinds]
        worn = worn_types(ids, dict(zip(ids, kinds, strict=True)))
        return [worn[i] for i in ids]

    def test_knitwear_over_a_top_is_a_mid_layer(self):
        assert self._types("shirt", "sweater", "jeans") == ["shirt", "cardigan", "jeans"]
        assert self._types("hoodie", "t-shirt") == ["cardigan", "t-shirt"]
        assert self._types("dress", "sweater") == ["dress", "cardigan"]

    def test_knitwear_alone_is_the_top(self):
        assert self._types("sweater", "jeans") == ["sweater", "jeans"]
        assert self._types("hoodie", "coat") == ["sweater", "coat"]

    def test_a_hoodie_goes_over_a_sweater(self):
        assert self._types("sweater", "hoodie") == ["sweater", "cardigan"]


class TestLayeredCombos:
    def test_a_hoodie_never_stands_in_for_the_jacket(self):
        coat, hoodie = _overcoat(), _item("hoodie")
        items = [_item("t-shirt"), hoodie, _item("jeans"), _item("sneakers"), coat]
        combos = _build(items, outer=[coat], cold=True)
        assert combos
        assert all(coat.id in c.item_ids and hoodie.id in c.item_ids for c in combos)

    def test_knitwear_is_offered_alone_and_over_a_shirt(self):
        shirt, knit, coat = _item("shirt"), _item("sweater"), _overcoat()
        items = [shirt, knit, _item("jeans"), _item("boots"), coat]
        combos = _build(items, outer=[coat], cold=True)
        assert {shirt.id in c.item_ids for c in combos} == {True, False}
        assert all(knit.id in c.item_ids for c in combos)

    def test_a_shirt_alone_is_fine_when_it_is_not_cold(self):
        shirt, knit = _item("shirt"), _item("sweater")
        combos = _build([shirt, knit, _item("jeans"), _item("boots")])
        assert any(shirt.id in c.item_ids and knit.id not in c.item_ids for c in combos)
        assert not any({shirt.id, knit.id} <= set(c.item_ids) for c in combos)

    def test_a_pinned_shirt_and_sweater_are_worn_together(self):
        shirt, knit = _item("shirt"), _item("sweater")
        check_pinned_conflicts([shirt, knit])
        combos = _build([shirt, knit, _item("jeans"), _item("boots")], pinned=[shirt.id, knit.id])
        assert all({shirt.id, knit.id} <= set(c.item_ids) for c in combos)

    def test_two_pinned_sweaters_over_a_shirt_still_conflict(self):
        with pytest.raises(OutfitFilterError):
            check_pinned_conflicts([_item("shirt"), _item("sweater"), _item("sweater")])

    def test_a_pinned_jacket_wins_over_the_weather(self):
        coat, work = _overcoat(), _work_jacket()
        items = [_item("sweater"), _item("jeans"), _item("boots"), coat, work]
        combos = _build(items, pinned=[work.id], outer=[coat], cold=True)
        assert all(work.id in c.item_ids and coat.id not in c.item_ids for c in combos)

    def test_a_single_jacket_does_not_limit_the_number_of_outfits(self):
        work = _work_jacket()
        items = (
            [work]
            + [_item("shirt") for _ in range(4)]
            + [_item("jeans") for _ in range(4)]
            + [_item("sneakers") for _ in range(4)]
        )
        assert len(_build(items, outer=[work])) > 5


class TestLayeredValidation:
    def setup_method(self):
        kinds = ["shirt", "sweater", "jeans", "boots", "coat", "hoodie"]
        self.ids = [uuid4() for _ in kinds]
        self.numbers = dict(enumerate(self.ids, 1))
        self.types = dict(zip(self.ids, kinds, strict=True))

    def _validate(self, numbers, outer=()):
        return validate_outfit_choice(
            {"items": numbers}, self.numbers, self.types, set(), required_outer=set(outer)
        )

    def test_shirt_sweater_and_coat_are_a_valid_outfit(self):
        ids, reason = self._validate([1, 2, 3, 4, 5], outer=[self.ids[4]])
        assert reason is None and len(ids) == 5

    def test_a_missing_jacket_is_rejected_when_the_weather_needs_one(self):
        ids, reason = self._validate([1, 6, 3, 4], outer=[self.ids[4]])
        assert ids is None and "jacket" in reason

    def test_no_jacket_is_needed_when_it_is_warm(self):
        assert self._validate([1, 3, 4])[1] is None

    def test_two_knits_over_a_shirt_are_rejected(self):
        assert "same body slot" in self._validate([1, 2, 6, 3, 4])[1]
