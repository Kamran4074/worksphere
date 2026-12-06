import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app

API_KEY = "test-analytics-key-that-is-long-enough-123"


@pytest.fixture
def settings() -> Settings:
    return Settings(api_key=API_KEY, max_tasks=1000, log_level="WARNING")


@pytest.fixture
def client(settings) -> TestClient:
    # raise_server_exceptions=False: unexpected errors become 500 responses, as in production.
    return TestClient(create_app(settings), raise_server_exceptions=False)


@pytest.fixture
def auth() -> dict:
    return {"X-API-Key": API_KEY}


def snapshot(**overrides) -> dict:
    task = {
        "id": "t1",
        "organization_id": "acme",
        "project_id": "p1",
        "status": "TODO",
        "assignee_id": "maya",
        "due_date": "2026-12-10",
        "created_at": "2026-11-01T09:00:00Z",
        "completed_at": None,
    }
    task.update(overrides)
    return task


def payload(tasks: list[dict], **overrides) -> dict:
    body = {"organization_id": "acme", "as_of": "2026-12-02", "tasks": tasks}
    body.update(overrides)
    return body
