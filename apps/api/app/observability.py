"""Sentry + structlog wiring.

Sentry only initializes if a DSN is configured — local dev runs without it.
structlog renders JSON so Railway/Datadog can parse logs without a custom
parser.
"""
import logging

import sentry_sdk
import structlog
from sentry_sdk.integrations.fastapi import FastApiIntegration

from app.config import settings


def init_observability() -> None:
    if settings.sentry_dsn:
        sentry_sdk.init(
            dsn=settings.sentry_dsn,
            integrations=[FastApiIntegration()],
            traces_sample_rate=0.1,
        )

    logging.basicConfig(level=settings.log_level)
    structlog.configure(
        processors=[
            structlog.contextvars.merge_contextvars,
            structlog.processors.add_log_level,
            structlog.processors.TimeStamper(fmt="iso"),
            structlog.processors.JSONRenderer(),
        ],
    )


logger = structlog.get_logger("lore.api")
