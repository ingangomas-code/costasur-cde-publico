import type { NotificationsResponse, NotificationView } from "@cde/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, qs } from "../../lib/api";
import { applyReadAll, applyReadOne } from "./logic";

/** Notificaciones del usuario (Agente C). Se generan por trigger en la BD, nunca desde la UI. */
export type Notification = NotificationView;

export const notificationKeys = {
  all: ["notifications"] as const,
  list: (limit: number) => [...notificationKeys.all, "list", limit] as const,
};

const LIMIT = 30;

/** Últimas notificaciones y contador de no leídas (calculado por la API sobre todas, no solo la página). */
export function useNotifications(limit = LIMIT) {
  return useQuery({
    queryKey: notificationKeys.list(limit),
    queryFn: () => api.get<NotificationsResponse>(`/api/notifications${qs({ limit })}`),
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: false,
  });
}

export function useMarkNotificationRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api.post<{ notification: NotificationView }>(`/api/notifications/${id}/read`),
    onSuccess: ({ notification }) => {
      queryClient.setQueriesData<NotificationsResponse>(
        { queryKey: notificationKeys.all },
        (data) => (data ? applyReadOne(data, notification) : data),
      );
      return queryClient.invalidateQueries({ queryKey: notificationKeys.all });
    },
  });
}

export function useMarkAllNotificationsRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<{ updated: number }>("/api/notifications/read-all"),
    onSuccess: () => {
      const now = new Date().toISOString();
      queryClient.setQueriesData<NotificationsResponse>(
        { queryKey: notificationKeys.all },
        (data) => (data ? applyReadAll(data, now) : data),
      );
      return queryClient.invalidateQueries({ queryKey: notificationKeys.all });
    },
  });
}
