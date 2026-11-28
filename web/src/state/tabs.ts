// Tab list operations kept pure so they can be tested without the app context.

import type { Tab } from './app';

/**
 * Shows `tab` in place of `fromId` (moving to another day inside a daily note, like the
 * desktop editor does). When `tab` is already open the list is left alone and it is focused.
 */
export function retargetTabs(tabs: Tab[], fromId: string, tab: Tab): Tab[] {
  if (tabs.some((item) => item.id === tab.id)) return tabs;
  const index = tabs.findIndex((item) => item.id === fromId);
  if (index < 0) return [...tabs, tab];
  return tabs.map((item, i) => (i === index ? tab : item));
}
