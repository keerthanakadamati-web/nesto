import { useEffect, useState } from "react";
import { loadBillingConfiguration } from "./configuration";
import type { MaintenanceRate } from "./billing-config";

export function useBillingRates() {
  const [rates, setRates] = useState<MaintenanceRate[]>([]);
  useEffect(() => {
    loadBillingConfiguration()
      .then((c) => setRates(c.rates))
      .catch(() => setRates([]));
  }, []);
  return rates;
}