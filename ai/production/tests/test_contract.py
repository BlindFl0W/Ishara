"""
Guards the backend→worker job contract (see README "Job contract").

Parses tasks.py with `ast` instead of importing it, so the test needs none of the heavy runtime
deps (torch / mediapipe / opencv). It asserts that `process_translation` accepts every kwarg the
backend's TranslationProducer sends.
"""
import ast
from pathlib import Path

# Keys the backend puts in the Celery message `kwargs` (TranslationMessage + schemaVersion).
EXPECTED_KWARGS = {
    "translationId",
    "videoObjectKey",
    "sourceLanguageCode",
    "targetLanguageCode",
    "schemaVersion",
}


def _process_translation_params():
    source = (Path(__file__).resolve().parent.parent / "tasks.py").read_text(encoding="utf-8")
    tree = ast.parse(source)
    for node in ast.walk(tree):
        if isinstance(node, ast.FunctionDef) and node.name == "process_translation":
            return {arg.arg for arg in node.args.args if arg.arg != "self"}
    raise AssertionError("process_translation not found in tasks.py")


def test_task_accepts_all_contract_kwargs():
    params = _process_translation_params()
    missing = EXPECTED_KWARGS - params
    assert not missing, f"process_translation is missing job-contract kwargs: {missing}"
