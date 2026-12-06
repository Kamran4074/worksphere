"""Error responses in the same shape as the Express API:
{"error": {"code", "message", "details"?, "requestId"}} — never a stack trace."""

from __future__ import annotations

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

STATUS_CODES = {400: "VALIDATION_ERROR", 401: "UNAUTHENTICATED", 403: "FORBIDDEN", 404: "NOT_FOUND",
                405: "METHOD_NOT_ALLOWED", 413: "PAYLOAD_TOO_LARGE", 503: "SERVICE_UNAVAILABLE"}


def error_response(request: Request, status: int, message: str, details: list | None = None) -> JSONResponse:
    body: dict = {"code": STATUS_CODES.get(status, "INTERNAL_ERROR"), "message": message}
    if details:
        body["details"] = details
    body["requestId"] = getattr(request.state, "request_id", None)
    return JSONResponse({"error": body}, status_code=status)


def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(RequestValidationError)
    async def validation(request: Request, exc: RequestValidationError) -> JSONResponse:
        details = [
            {"field": ".".join(str(p) for p in e["loc"] if p != "body"), "message": e["msg"].removeprefix("Value error, ")}
            for e in exc.errors()[:20]  # cap the list: a 50k-task payload could produce 50k errors
        ]
        return error_response(request, 400, "Invalid request", details)

    @app.exception_handler(HTTPException)
    async def http_error(request: Request, exc: HTTPException) -> JSONResponse:
        return error_response(request, exc.status_code, str(exc.detail))
