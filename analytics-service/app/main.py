"""FastAPI application factory.

    uvicorn app.main:create_app --factory --port 8000      # add --reload in development
"""

from __future__ import annotations

import json
import logging
import time
import uuid

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

import worksphere_reports

from .config import Settings, load_settings
from .errors import error_response, register_error_handlers
from .routes import router


class JsonFormatter(logging.Formatter):
    """One JSON object per log line (same idea as pino in Express). Never logs request bodies."""

    def format(self, record: logging.LogRecord) -> str:
        entry = {"level": record.levelname.lower(), "time": round(record.created * 1000), "msg": record.getMessage()}
        for key in ("request_id", "method", "path", "status", "duration_ms"):
            if hasattr(record, key):
                entry[key] = getattr(record, key)
        if record.exc_info:
            entry["error"] = self.formatException(record.exc_info)  # logs only, never in a response
        return json.dumps(entry)


def configure_logging(level: str) -> logging.Logger:
    logger = logging.getLogger("analytics")
    if not logger.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(JsonFormatter())
        logger.addHandler(handler)
    logger.setLevel(level.upper())
    logger.propagate = False
    return logger


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or load_settings()
    logger = configure_logging(settings.log_level)

    app = FastAPI(
        title="WorkSphere Analytics",
        version="0.1.0",
        description="Stateless analytics for WorkSphere. Called by the Express API with a service API key.",
    )
    app.state.settings = settings
    register_error_handlers(app)

    @app.middleware("http")
    async def request_context(request: Request, call_next):
        # Reuse Express's request id so one user action can be followed across both services' logs.
        request.state.request_id = request.headers.get("x-request-id") or str(uuid.uuid4())
        started = time.perf_counter()

        length = request.headers.get("content-length")
        if length and length.isdigit() and int(length) > settings.max_body_bytes:
            response: JSONResponse = error_response(request, 413, "Request body too large")
        else:
            try:
                response = await call_next(request)
            except Exception:
                # Log the details (with the request id); the caller only gets a generic message.
                logger.exception("unhandled error", extra={"request_id": request.state.request_id})
                response = error_response(request, 500, "Something went wrong")

        response.headers["X-Request-Id"] = request.state.request_id
        logger.info(
            "request completed",
            extra={
                "request_id": request.state.request_id,
                "method": request.method,
                "path": request.url.path,
                "status": response.status_code,
                "duration_ms": round((time.perf_counter() - started) * 1000, 1),
            },
        )
        return response

    @app.get("/health", tags=["ops"], summary="Liveness: the process is running")
    def health() -> dict:
        return {"status": "ok"}

    @app.get("/ready", tags=["ops"], summary="Readiness: configuration loaded and analytics work")
    def ready(request: Request):
        # The service has no database; "ready" means it can actually compute a result.
        try:
            worksphere_reports.cycle_time([])
        except Exception:  # pragma: no cover - only if the package is broken
            return error_response(request, 503, "Analytics engine not available")
        return {"status": "ready", "maxTasks": settings.max_tasks}

    app.include_router(router)
    return app
