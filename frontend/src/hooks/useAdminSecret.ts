import { useState } from "react";

const SECRET_KEY = "admin_secret";

/**
 * Admin secret state, persisted to localStorage (incumbent interim mechanism —
 * intentionally unchanged pending the owner's auth redesign).
 */
export function useAdminSecret() {
  const [secret, setSecret] = useState(() => localStorage.getItem(SECRET_KEY) ?? "");

  const save = (value: string) => {
    setSecret(value);
    localStorage.setItem(SECRET_KEY, value);
  };

  return { secret, save };
}
