export function boardPosition(pixels: number, available: number): number {
  return available <= 0 ? 0 : Math.max(0, Math.min(1, pixels / available));
}
