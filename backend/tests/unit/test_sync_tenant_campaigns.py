# =============================================================================
# Stratum AI - Tenant-scoped campaign sync task (B-048)
# =============================================================================
"""sync_tenant_campaigns must queue work for exactly one tenant."""

from unittest.mock import patch

import pytest

pytestmark = pytest.mark.unit


def test_real_mode_queues_each_platform_for_one_tenant():
    from app.workers.tasks import sync as sync_module

    with patch.object(sync_module.settings, "use_mock_ad_data", False), patch.object(
        sync_module.sync_platform_campaigns, "delay"
    ) as platform_delay:
        result = sync_module.sync_tenant_campaigns.run(42)

    queued = [call.args for call in platform_delay.call_args_list]
    assert queued == [(42, "meta"), (42, "tiktok"), (42, "snapchat")]
    assert result == {"tenant_id": 42, "tasks_queued": 3}
