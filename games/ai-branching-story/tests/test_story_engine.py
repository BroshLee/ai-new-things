from app.story_engine import build_choice_message, build_opening_message, parse_story_turn


def test_parse_story_turn_with_choices():
    answer = (
        "You step into the dim hallway.\n\n"
        "Choices:\n"
        "1) Open the door\n"
        "2) Turn back\n"
    )
    turn = parse_story_turn(answer)
    assert turn["narrative"] == "You step into the dim hallway."
    assert turn["choices"] == ["Open the door", "Turn back"]
    assert turn["game_over"] is False


def test_parse_story_turn_accepts_period_or_paren_numbering():
    answer = "Narrative text.\n\nChoices:\n1. First\n2) Second\n"
    turn = parse_story_turn(answer)
    assert turn["choices"] == ["First", "Second"]


def test_parse_story_turn_the_end():
    answer = "You finally reach home, safe at last.\n\nTHE END"
    turn = parse_story_turn(answer)
    assert turn["narrative"] == "You finally reach home, safe at last."
    assert turn["choices"] == []
    assert turn["game_over"] is True


def test_parse_story_turn_the_end_ignores_trailing_choices_block():
    # If the model ever emits both markers, THE END should win and no
    # choices should be parsed out of what follows it.
    answer = "The story is over.\n\nTHE END\n\nChoices:\n1) Should not appear\n"
    turn = parse_story_turn(answer)
    assert turn["choices"] == []
    assert turn["game_over"] is True


def test_parse_story_turn_missing_choices_section_is_handled_gracefully():
    answer = "Just narrative text with no Choices section at all."
    turn = parse_story_turn(answer)
    assert turn["narrative"] == answer
    assert turn["choices"] == []
    assert turn["game_over"] is False


def test_parse_story_turn_malformed_choice_lines_are_skipped():
    answer = "Narrative.\n\nChoices:\nOpen the door\n2) Turn back\n"
    turn = parse_story_turn(answer)
    # The unnumbered line does not match the expected "N) text" pattern.
    assert turn["choices"] == ["Turn back"]


def test_build_opening_message_includes_genre():
    message = build_opening_message("sci-fi")
    assert "sci-fi" in message


def test_build_opening_message_defaults_when_genre_blank():
    message = build_opening_message("")
    assert "fantasy adventure" in message


def test_build_choice_message_includes_choice_text():
    message = build_choice_message("Open the door")
    assert "Open the door" in message
