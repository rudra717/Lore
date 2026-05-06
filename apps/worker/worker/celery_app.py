"""Celery app entrypoint for ingestion + generation tasks.

Includes are added lazily as task modules land — keeps imports clean during
scaffolding so the worker doesn't crash on missing modules.
"""
import os

from celery import Celery

REDIS_URL = os.environ.get("REDIS_URL", "redis://localhost:6379/0")

celery_app = Celery(
    "lore",
    broker=REDIS_URL,
    backend=REDIS_URL,
    include=[
        "worker.ingestion.ingest_city",
        "worker.generation.tour",
        "worker.pregeneration.head",
    ],
)
celery_app.conf.task_acks_late = True
celery_app.conf.task_reject_on_worker_lost = True
celery_app.conf.worker_prefetch_multiplier = 1
celery_app.conf.task_default_retry_delay = 30
celery_app.conf.task_max_retries = 3
