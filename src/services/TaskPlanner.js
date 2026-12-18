export const PLAN_STATUS = {
  PENDING: 'PENDING',
  IN_PROGRESS: 'IN_PROGRESS',
  WAITING_FOR_PERMISSION: 'WAITING_FOR_PERMISSION',
  WAITING_FOR_CONFIRMATION: 'WAITING_FOR_CONFIRMATION',
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
  SKIPPED: 'SKIPPED',
};

export function createExecutionPlan(toolName, args = {}) {
  const parentId = `plan_${Date.now()}`;

  const mk = (idx, description, method, requiredPermission = null) => ({
    taskId: `${parentId}_step_${idx}`,
    parentTaskId: parentId,
    description,
    method,
    requiredPermission,
    status: PLAN_STATUS.PENDING,
    executionResult: null,
    verificationResult: null,
    errorMessage: null,
  });

  switch (toolName) {
    case 'youtube_play_or_search':
      return {
        parentId,
        title: `YouTube: ${args.query || 'Play media'}`,
        steps: [
          mk(1, `Understand request (${args.query || 'music'})`, 'intent_parse'),
          mk(2, 'Open YouTube & search query', 'openYouTube'),
          mk(3, 'Select video & start playback', 'accessibility_click', 'accessibility'),
          mk(4, 'Verify video playback started', 'accessibility_verify', 'accessibility'),
        ],
      };

    case 'whatsapp_message':
      return {
        parentId,
        title: `WhatsApp → ${args.contact_name || 'Contact'}`,
        steps: [
          mk(1, `Find contact "${args.contact_name || ''}"`, 'searchContacts', 'contacts'),
          mk(2, 'Open WhatsApp & prepare message', 'openWhatsAppChat'),
          mk(3, 'Confirm sending with user', 'user_confirmation'),
          mk(4, 'Send & verify message', 'accessibility_send', 'accessibility'),
        ],
      };

    case 'maps_navigate':
      return {
        parentId,
        title: `Maps → ${args.destination || 'Destination'}`,
        steps: [
          mk(1, `Resolve destination (${args.destination || ''})`, 'intent_parse'),
          mk(2, 'Check location & launch Google Maps', 'openMapsNavigation', 'location'),
          mk(3, 'Verify navigation screen opened', 'foreground_verify'),
        ],
      };

    case 'make_call':
      return {
        parentId,
        title: `Call → ${args.target || 'Contact'}`,
        steps: [
          mk(1, `Resolve contact "${args.target || ''}"`, 'searchContacts', 'contacts'),
          mk(2, 'Confirm call with user', 'user_confirmation'),
          mk(3, 'Initiate call via Phone/Dialer', 'makePhoneCall', 'callPhone'),
        ],
      };

    case 'send_sms':
      return {
        parentId,
        title: `SMS → ${args.target || 'Contact'}`,
        steps: [
          mk(1, `Resolve contact "${args.target || ''}"`, 'searchContacts', 'contacts'),
          mk(2, 'Confirm SMS with user', 'user_confirmation'),
          mk(3, 'Send SMS & verify', 'sendSms', 'sendSms'),
        ],
      };

    default:
      return {
        parentId,
        title: `Action: ${toolName}`,
        steps: [
          mk(1, `Prepare ${toolName}`, 'intent_parse'),
          mk(2, `Execute ${toolName}`, toolName),
          mk(3, 'Verify execution result', 'verify'),
        ],
      };
  }
}
