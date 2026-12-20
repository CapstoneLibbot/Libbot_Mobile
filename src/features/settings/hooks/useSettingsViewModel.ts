import { useCallback, useEffect, useState } from "react";
import { deriveServerEndpoints } from "@/config/env";
import { connectionTestService } from "../services/connectionTestService";
import { useSettingsStore } from "../state/useSettingsStore";
import {
  AppSettings,
  appSettingsSchema,
  ConnectionTestResult,
  FieldTestState,
} from "../types/settings.types";

export type TestableField = "serverUrl";

export interface SettingsFormValues {
  serverUrl: string;
  mobileIdleSeconds: string;
  voiceModalInactivitySeconds: string;
  voiceResponseTimeoutSeconds: string;
  feedbackIdleSeconds: string;
}

export interface SettingsFormErrors {
  serverUrl?: string;
  mobileIdleSeconds?: string;
  voiceModalInactivitySeconds?: string;
  voiceResponseTimeoutSeconds?: string;
  feedbackIdleSeconds?: string;
}

function toFormValues(settings: AppSettings): SettingsFormValues {
  return {
    serverUrl: settings.serverUrl,
    mobileIdleSeconds: String(settings.mobileIdleSeconds ?? 60),
    voiceModalInactivitySeconds: String(settings.voiceModalInactivitySeconds ?? 60),
    voiceResponseTimeoutSeconds: String(settings.voiceResponseTimeoutSeconds ?? 30),
    feedbackIdleSeconds: String(settings.feedbackIdleSeconds ?? 45),
  };
}

const initialFieldTestStates: Record<TestableField, FieldTestState> = {
  serverUrl: { status: "idle" },
};

export function useSettingsViewModel() {
  const storeSettings = useSettingsStore((s) => s.settings);
  const isLoading = useSettingsStore((s) => s.isLoading);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const resetToDefaults = useSettingsStore((s) => s.resetToDefaults);

  const [formValues, setFormValues] = useState<SettingsFormValues>(() =>
    toFormValues(storeSettings),
  );
  const [errors, setErrors] = useState<SettingsFormErrors>({});
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);
  const [fieldTestStates, setFieldTestStates] =
    useState<Record<TestableField, FieldTestState>>(initialFieldTestStates);

  useEffect(() => {
    let prevSettings = useSettingsStore.getState().settings;
    const unsub = useSettingsStore.subscribe((state) => {
      if (state.settings !== prevSettings) {
        prevSettings = state.settings;
        setFormValues(toFormValues(state.settings));
      }
    });
    return unsub;
  }, []);

  const handleChange = useCallback((field: keyof SettingsFormValues, value: string) => {
    setSaveSuccess(false);
    setFormValues((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => ({ ...prev, [field]: undefined }));

    if (field in initialFieldTestStates) {
      setFieldTestStates((prev) => ({
        ...prev,
        [field as TestableField]: { status: "idle" },
      }));
    }
  }, []);

  const handleTestField = useCallback(
    async (field: TestableField) => {
      setFieldTestStates((prev) => ({
        ...prev,
        [field]: {
          status: "testing",
          message: "Đang kiểm tra kết nối...",
        },
      }));

      let result: ConnectionTestResult;
      try {
        const endpoints = deriveServerEndpoints(formValues.serverUrl);
        if (!endpoints) {
          result = {
            isTesting: false,
            success: false,
            message: "Vui lòng nhập địa chỉ máy chủ hợp lệ.",
            testedAt: new Date().toLocaleTimeString(),
          };
        } else {
          result = await connectionTestService.testApiConnection(endpoints.apiBaseUrl);
        }
      } catch (err) {
        result = {
          isTesting: false,
          success: false,
          message: err instanceof Error ? err.message : "Địa chỉ máy chủ không hợp lệ.",
          testedAt: new Date().toLocaleTimeString(),
        };
      }

      setFieldTestStates((prev) => ({
        ...prev,
        [field]: {
          status: result.success ? "success" : "error",
          message: result.message,
          latencyMs: result.latencyMs,
          testedAt: result.testedAt,
        },
      }));
    },
    [formValues.serverUrl],
  );

  const handleTestConnection = useCallback(async () => {
    setTestResult({
      isTesting: true,
      success: null,
      message: "Đang kiểm tra kết nối tới máy chủ...",
    });

    try {
      const endpoints = deriveServerEndpoints(formValues.serverUrl);
      const result = endpoints
        ? await connectionTestService.testApiConnection(endpoints.apiBaseUrl)
        : {
            isTesting: false,
            success: false,
            message: "Vui lòng nhập địa chỉ máy chủ.",
            testedAt: new Date().toLocaleTimeString(),
          };
      setTestResult(result);
    } catch (err) {
      setTestResult({
        isTesting: false,
        success: false,
        message: err instanceof Error ? err.message : "Địa chỉ máy chủ không hợp lệ.",
        testedAt: new Date().toLocaleTimeString(),
      });
    }
  }, [formValues.serverUrl]);

  const handleSave = useCallback(async (): Promise<{ success: boolean; error?: string }> => {
    setSaveSuccess(false);
    setTestResult(null);

    const parsed = appSettingsSchema.safeParse(formValues);
    if (!parsed.success) {
      const fieldErrors: SettingsFormErrors = {};
      for (const issue of parsed.error.issues) {
        const fieldName = issue.path[0] as keyof SettingsFormErrors;
        if (fieldName && !fieldErrors[fieldName]) {
          fieldErrors[fieldName] = issue.message;
        }
      }
      setErrors(fieldErrors);
      const firstError =
        parsed.error.issues[0]?.message || "Dữ liệu cấu hình không hợp lệ";
      return { success: false, error: firstError };
    }

    setErrors({});
    const success = await updateSettings(parsed.data);
    if (success) {
      setSaveSuccess(true);
      return { success: true };
    }

    const storeError =
      useSettingsStore.getState().error || "Không thể lưu cấu hình vào thiết bị";
    return { success: false, error: storeError };
  }, [formValues, updateSettings]);

  const handleReset = useCallback(async () => {
    setErrors({});
    setSaveSuccess(false);
    setTestResult(null);
    setFieldTestStates(initialFieldTestStates);
    await resetToDefaults();
  }, [resetToDefaults]);

  return {
    formValues,
    errors,
    isLoading,
    saveSuccess,
    testResult,
    fieldTestStates,
    handleChange,
    handleTestField,
    handleTestConnection,
    handleSave,
    handleReset,
  };
}
