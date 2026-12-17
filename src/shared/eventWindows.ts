import type { EventConfig, TimeWindow } from '../domain/types.js';

export function isWithinWindow(window: TimeWindow | undefined, now = new Date()): boolean {
  if (!window) return true;
  if (window.start && now < new Date(window.start)) return false;
  if (window.end && now > new Date(window.end)) return false;
  return true;
}

export function uploadWindowOpen(
  event: Pick<EventConfig, 'uploadWindow'>,
  now = new Date()
): boolean {
  return isWithinWindow(event.uploadWindow, now);
}

export function galleryVisible(
  event: Pick<EventConfig, 'visibilityWindow'>,
  now = new Date()
): boolean {
  return isWithinWindow(event.visibilityWindow, now);
}
