"""B-080: the broken, unused CDP Celery tasks are removed.

compute_cdp_segment, compute_all_cdp_segments, compute_cdp_rfm,
compute_cdp_funnel and compute_all_cdp_funnels filtered on a nonexistent
CDPProfile.is_deleted column, so every call crashed. Nothing scheduled or
called them; the CDP API runs its own segment, RFM and funnel services.
compute_cdp_traits (rebuilt in B-052) stays.
"""

import pytest

import app.workers.tasks as tasks_pkg
from app.workers.celery_app import celery_app
from app.workers.tasks import cdp

REMOVED = [
    "compute_cdp_segment",
    "compute_all_cdp_segments",
    "compute_cdp_rfm",
    "compute_cdp_funnel",
    "compute_all_cdp_funnels",
]


@pytest.mark.parametrize("name", REMOVED)
def test_broken_cdp_task_is_removed(name):
    assert not hasattr(cdp, name)
    assert not hasattr(tasks_pkg, name)
    assert not any(t.endswith(f".{name}") for t in celery_app.tasks)


def test_trait_task_is_kept():
    assert hasattr(cdp, "compute_cdp_traits")
