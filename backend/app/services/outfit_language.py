"""Lines the fork adds to the outfit prompt: the language, and what a title says.

The recommendation prompt is in English and never says which language to answer in, so
headlines and tips came back in English for every user. Only non-English locales get the
extra line, which keeps the prompt for English users exactly as before.
"""

from app.services.ai_service import DESCRIPTION_LANGUAGES

# The prompt asks for a "catchy" title, and got "Eleganza urbana" for half of the outfits. On a card
# the title has to say which outfit it is.
HEADLINE_INSTRUCTION = (
    "The headline is not catchy: it names the two main pieces of the outfit, each with its color, "
    'in at most five words, like "Navy coat, cream sweater". '
    "No adjectives about style or mood."
)


def outfit_language_instruction(locale: str | None) -> str:
    language = DESCRIPTION_LANGUAGES.get(locale or "")
    if not language or locale == "en":
        return ""
    return (
        f"Write the text fields (headline, highlights, styling_tip) in {language}. "
        "Keep the JSON keys in English."
    )
