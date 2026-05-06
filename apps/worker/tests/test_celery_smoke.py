from worker.celery_app import celery_app


def test_celery_app_loads():
    assert celery_app.main == "lore"
    assert "redis" in celery_app.conf.broker_url


def test_reliability_settings():
    assert celery_app.conf.task_acks_late is True
    assert celery_app.conf.task_reject_on_worker_lost is True
    assert celery_app.conf.worker_prefetch_multiplier == 1
