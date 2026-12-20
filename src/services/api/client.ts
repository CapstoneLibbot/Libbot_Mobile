import {
  AxiosError,
  AxiosInstance,
  AxiosRequestConfig,
  AxiosResponse,
  create as createAxios,
} from "axios";
import { env } from "@/config/env";
import { mobileAuthService } from "@/services/auth/mobileAuthService";
import { toApiError } from "./apiError";

export const apiClient: AxiosInstance = createAxios({
  baseURL: env.apiBaseUrl,
  timeout: 15000,
  headers: {
    "Content-Type": "application/json",
    Accept: "application/json",
  },
});

apiClient.interceptors.request.use(async (config) => {
  const url = config.url ?? "";
  if (!url.includes("/mobile/pair") && !url.includes("/mobile/token")) {
    const token = await mobileAuthService.getAccessToken();
    if (token) {
      config.headers = config.headers ?? {};
      config.headers.Authorization = `Bearer ${token}`;
    }
  }
  return config;
});

apiClient.interceptors.response.use(
  (response: AxiosResponse) => response,
  async (error: AxiosError) => {
    const originalConfig = error.config as (AxiosRequestConfig & { _retriedAuth?: boolean }) | undefined;
    if (
      error.response?.status === 401
      && originalConfig
      && !originalConfig._retriedAuth
      && !(originalConfig.url ?? "").includes("/mobile/pair")
      && !(originalConfig.url ?? "").includes("/mobile/token")
    ) {
      originalConfig._retriedAuth = true;
      mobileAuthService.invalidateToken();
      const freshToken = await mobileAuthService.getAccessToken(true);
      if (freshToken) {
        originalConfig.headers = {
          ...(originalConfig.headers ?? {}),
          Authorization: `Bearer ${freshToken}`,
        };
        return apiClient.request(originalConfig);
      }
    }
    return Promise.reject(toApiError(error));
  },
);

export const api = {
  get: <T = unknown>(url: string, config?: AxiosRequestConfig) =>
    apiClient.get<T>(url, config).then((res) => res.data),
  post: <T = unknown>(url: string, data?: unknown, config?: AxiosRequestConfig) =>
    apiClient.post<T>(url, data, config).then((res) => res.data),
  put: <T = unknown>(url: string, data?: unknown, config?: AxiosRequestConfig) =>
    apiClient.put<T>(url, data, config).then((res) => res.data),
  patch: <T = unknown>(url: string, data?: unknown, config?: AxiosRequestConfig) =>
    apiClient.patch<T>(url, data, config).then((res) => res.data),
  delete: <T = unknown>(url: string, config?: AxiosRequestConfig) =>
    apiClient.delete<T>(url, config).then((res) => res.data),
};

export const setApiBaseUrl = (newBaseUrl: string): void => {
  apiClient.defaults.baseURL = newBaseUrl;
};

export const getApiBaseUrl = (): string | undefined => {
  return apiClient.defaults.baseURL;
};

export default apiClient;
