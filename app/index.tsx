import React, { useEffect } from "react";
import { Redirect } from "expo-router";
import { useMobileStore } from "@/core/state";
import { mobileAuthService } from "@/services/auth/mobileAuthService";
import { AppLoading } from "@/shared/ui";

export default function IndexRoute(): React.ReactElement {
  const pairingStatus = useMobileStore((s) => s.pairingStatus);

  useEffect(() => {
    void mobileAuthService.bootstrapPairing();
  }, []);

  if (pairingStatus === "checking") {
    return <AppLoading message="Đang kiểm tra kết nối màn hình..." />;
  }

  if (pairingStatus === "unpaired" || pairingStatus === "revoked") {
    return <Redirect href="/pairing" />;
  }

  return <Redirect href="/(mobile)/idle" />;
}
