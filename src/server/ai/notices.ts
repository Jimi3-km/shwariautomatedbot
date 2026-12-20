/**
 * The fixed lines sent to a customer or owner when no agent could answer.
 *
 * They are stored in the transcript like any reply, but they are not something
 * an agent said, so the model never sees them again. Shown its own earlier
 * apologies, it copied one in answer to the next "Hello" after an outage.
 */
export const DEPARTMENT_FAILED_REPLY =
  'Sorry, something went wrong on our side just now. Your message has reached us and someone will get back to you shortly.';

export const HOLDING_REPLY =
  'Thanks for your message. A member of our team will get back to you shortly.';

export const SLOW_REPLY =
  "Sorry, that is taking longer than it should. Please send your message again in a moment.";

export const MANAGER_FAILED_REPLY = "I couldn't get to that just now. Try me again in a moment.";

const NOTICES = new Set<string>([DEPARTMENT_FAILED_REPLY, HOLDING_REPLY, SLOW_REPLY, MANAGER_FAILED_REPLY]);

/** Matched on the words, so notices stored before this existed are caught too. */
export function isFailureNotice(message: { sender?: string | null; body?: string | null }): boolean {
  return message.sender === 'agent' && NOTICES.has((message.body ?? '').trim());
}
