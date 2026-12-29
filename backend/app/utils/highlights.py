"""Read the highlights of an outfit from the AI answer stored with it."""

from typing import Any


# The AI is asked for a list of strings, but sometimes wraps each one in a list of its own.
def _texts(value: Any) -> list[str]:
    if isinstance(value, str):
        return [value] if value.strip() else []
    if isinstance(value, list):
        return [text for entry in value for text in _texts(entry)]
    return []


def read_highlights(ai_raw_response: Any) -> list[str] | None:
    if not isinstance(ai_raw_response, dict):
        return None
    highlights = ai_raw_response.get("highlights")
    if not isinstance(highlights, list):
        return None
    return _texts(highlights) or None
