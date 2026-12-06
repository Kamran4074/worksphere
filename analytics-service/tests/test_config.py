import pytest

from app.config import load_settings


def test_missing_api_key_fails_fast(monkeypatch, tmp_path):
    monkeypatch.setenv("ANALYTICS_API_KEY", "")
    with pytest.raises(RuntimeError, match="api_key"):
        load_settings()


def test_short_api_key_is_rejected(monkeypatch):
    monkeypatch.setenv("ANALYTICS_API_KEY", "too-short")
    with pytest.raises(RuntimeError, match="api_key"):
        load_settings()


def test_valid_settings_from_environment(monkeypatch):
    monkeypatch.setenv("ANALYTICS_API_KEY", "k" * 40)
    monkeypatch.setenv("ANALYTICS_MAX_TASKS", "1234")
    settings = load_settings()
    assert settings.max_tasks == 1234
    assert "k" * 40 not in repr(settings)  # SecretStr hides the key in logs and reprs
