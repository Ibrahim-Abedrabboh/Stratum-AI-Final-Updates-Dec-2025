/**
 * Signs the visitor in as a fictional user, entirely in this browser. The
 * token is a placeholder: no server accepts it.
 */

import type { User } from '@/contexts/AuthContext';
import { defaultFeatures, useFeatureFlagsStore } from '@/stores/featureFlagsStore';
import { useTenantStore } from '@/stores/tenantStore';
import { TENANT_ID } from './sampleData';

const DEMO_USER: User = {
  id: '1',
  email: 'demo@example.com',
  name: 'Demo User',
  role: 'admin',
  organization: 'Sample Company',
  permissions: ['all'],
  tenant_id: TENANT_ID,
  user_type: 'agency',
};

export function startDemoSession(): void {
  localStorage.setItem('stratum_auth', JSON.stringify(DEMO_USER));
  sessionStorage.setItem('access_token', 'demo');
  useTenantStore.getState().setTenantId(TENANT_ID);
  // Without these, prices are masked: the app hides them until flags load.
  useFeatureFlagsStore.getState().setFeatures(defaultFeatures);
  // Trust Engine uses white text that disappears on the light theme.
  if (!localStorage.getItem('stratum-theme')) localStorage.setItem('stratum-theme', 'dark');
}
