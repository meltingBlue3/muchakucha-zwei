/**
 * Protected routes that open as transparent overlays above the active page.
 * Kept out of `_layout.tsx` so route registration stays readable and diffable.
 */
export const TRANSPARENT_MODAL_ROUTES = [
  'households/[id]/assistant/providers/new',
  'households/[id]/assistant/providers/[providerId]/edit',
  'households/[id]/assistant/providers/[providerId]/delete',
  'households/[id]/assistant/conversations/[conversationId]/delete',
  'households/[id]/tasks/new',
  'households/[id]/tasks/[taskId]/index',
  'households/[id]/tasks/[taskId]/edit',
  'households/[id]/tasks/[taskId]/delete',
  'households/[id]/events/new',
  'households/[id]/events/[eventId]/index',
  'households/[id]/events/[eventId]/edit',
  'households/[id]/events/[eventId]/delete',
  'households/[id]/notes/[noteId]/index',
  'households/[id]/notes/[noteId]/edit',
  'households/[id]/notes/[noteId]/delete',
  'households/new',
  'households/[id]/recurrence-rules/[ruleId]/index',
  'households/[id]/recurrence-rules/[ruleId]/edit',
  'households/[id]/birthdays/new',
  'households/[id]/members/[membershipId]/remove',
  'households/[id]/members/[membershipId]/role',
  'households/[id]/ownership/transfer',
  'households/[id]/ownership/leave',
  'households/[id]/leave',
  'households/[id]/invitations/[invitationId]/revoke',
  'overview/households',
] as const;
