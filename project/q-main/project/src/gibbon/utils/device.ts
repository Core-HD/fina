const PHONE_USER_AGENT = /Mobi|iPhone|iPod/i;

export function isPhoneBrowser(): boolean {
  return typeof navigator !== 'undefined' && PHONE_USER_AGENT.test(navigator.userAgent);
}
