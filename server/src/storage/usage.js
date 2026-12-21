// Pure helpers for storage usage and alerts (no database or S3 access here).
export const ALERT_CRITICAL_PERCENT = 95

// 'none' = no CineVerse limit set; 'ok' | 'warning' | 'critical' | 'full' otherwise.
export function storageAlert({ usedBytes, limitBytes, alertPercent }) {
  if (!limitBytes) return { level: 'none', percentUsed: null }
  const percentUsed = Math.round((usedBytes / limitBytes) * 1000) / 10
  const level = percentUsed >= 100 ? 'full' : percentUsed >= ALERT_CRITICAL_PERCENT ? 'critical' : percentUsed >= alertPercent ? 'warning' : 'ok'
  return { level, percentUsed }
}
