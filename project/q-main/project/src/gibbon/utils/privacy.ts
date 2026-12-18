import type { PrivacyVisibilityValue } from '../types/api';

/**
 * Whether the current viewer may see a profile field.
 * The visibility value comes from the profile owner's settings:
 * 'everyone' — all, 'only_contacts' — contacts only, 'nobody' — hidden.
 * The owner always sees their own fields.
 */
export function canViewField(
  visibility: PrivacyVisibilityValue | undefined,
  isSelf: boolean,
  isContact: boolean,
): boolean {
  if (isSelf) return true;
  if (visibility === undefined) return true;
  if (visibility === 'nobody') return false;
  if (visibility === 'only_contacts') return isContact;
  return true;
}
