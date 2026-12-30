/**
 * Google Analytics 4 connection. Sign-in tokens stay on the server.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient, type ApiResponse } from './client';

export interface GA4Status {
  /** Whether this server has Google sign-in set up. */
  configured: boolean;
  status: 'disconnected' | 'pending_property' | 'connected' | 'error';
  property_id: string | null;
  property_name: string | null;
  last_error: string | null;
  last_synced_at: string | null;
  /** The newest day compared with the ad platforms. */
  last_synced_date: string | null;
}

export interface GA4Property {
  id: string;
  name: string;
  account: string;
}

const BASE = '/oauth/ga4';
const STATUS_KEY = ['ga4', 'status'] as const;
const PROPERTIES_KEY = ['ga4', 'properties'] as const;

export function useGA4Status() {
  return useQuery({
    queryKey: STATUS_KEY,
    queryFn: async () => (await apiClient.get<ApiResponse<GA4Status>>(BASE)).data.data,
    retry: false,
  });
}

export function useGA4Properties(enabled: boolean) {
  return useQuery({
    queryKey: PROPERTIES_KEY,
    queryFn: async () =>
      (await apiClient.get<ApiResponse<GA4Property[]>>(`${BASE}/properties`)).data.data,
    enabled,
    retry: false,
  });
}

/** Ask for Google's consent page and open it. */
export function useStartGA4() {
  return useMutation({
    mutationFn: async () =>
      (
        await apiClient.post<ApiResponse<{ authorization_url: string }>>(`${BASE}/authorize`)
      ).data.data.authorization_url,
    onSuccess: (url) => window.location.assign(url),
  });
}

/** The other changes all answer with the new status. */
function useStatusMutation<T>(send: (input: T) => Promise<GA4Status>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSuccess: (status) => {
      queryClient.setQueryData(STATUS_KEY, status);
      queryClient.removeQueries({ queryKey: PROPERTIES_KEY });
    },
  });
}

export const useCompleteGA4 = () =>
  useStatusMutation(
    async (input: { code: string; state: string }) =>
      (await apiClient.post<ApiResponse<GA4Status>>(`${BASE}/complete`, input)).data.data
  );

export const useChooseGA4Property = () =>
  useStatusMutation(
    async (propertyId: string) =>
      (
        await apiClient.put<ApiResponse<GA4Status>>(`${BASE}/property`, {
          property_id: propertyId,
        })
      ).data.data
  );

export const useDisconnectGA4 = () =>
  useStatusMutation(
    async (_: void) => (await apiClient.delete<ApiResponse<GA4Status>>(BASE)).data.data
  );
