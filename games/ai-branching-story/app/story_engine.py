import re

OPENING_PRIMER = """You are the narrator of an interactive branching story in the
{genre} genre. Write in second person, present tense, 2-4 short paragraphs per turn.

Formatting rules you must always follow:
- End every turn with a line that says exactly "Choices:" followed by 2-4
  numbered options, one per line, e.g. "1) Open the door".
- If the story reaches a natural ending instead of offering choices, end the
  turn with a line that says exactly "THE END" and no "Choices:" section.

Begin the story now.
"""

CONTINUE_TEMPLATE = """The player chose: "{choice}"

Continue the story from there, following the same formatting rules as before
(narrative, then either a "Choices:" section with 2-4 numbered options, or
"THE END" if the story is over).
"""


def build_opening_message(genre: str) -> str:
    return OPENING_PRIMER.format(genre=genre or "fantasy adventure")


def build_choice_message(choice: str) -> str:
    return CONTINUE_TEMPLATE.format(choice=choice)


def parse_story_turn(answer: str) -> dict:
    """Split a raw LLM answer into narrative text plus parsed choices."""
    if "THE END" in answer:
        narrative = answer.split("THE END")[0].strip()
        return {"narrative": narrative, "choices": [], "game_over": True}

    if "Choices:" in answer:
        narrative, choices_block = answer.split("Choices:", 1)
    else:
        narrative, choices_block = answer, ""

    choices = re.findall(r"^\s*\d+[).]\s*(.+)$", choices_block, re.MULTILINE)

    return {
        "narrative": narrative.strip(),
        "choices": choices,
        "game_over": False,
    }
