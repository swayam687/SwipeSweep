export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, exponent);
  const decimals = exponent >= 3 ? 1 : exponent >= 2 ? 0 : 0;
  const formatted = value.toFixed(decimals);
  return `${formatted} ${units[exponent]}`;
}

export function formatSavingsPercent(beforeBytes: number, afterBytes: number): number {
  if (beforeBytes <= 0 || afterBytes >= beforeBytes) {
    return 0;
  }
  return Math.round(((beforeBytes - afterBytes) / beforeBytes) * 100);
}
