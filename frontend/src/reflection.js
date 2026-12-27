const MIN_LENGTH = 8;
const MAX_REFLECTION_LENGTH = 600;
const MAX_HYPOTHESIS_LENGTH = 400;
const MAX_SENTENCES = 2;

function countSentences(text) {
  return text.split(/[.!?]+(?:\s+|$)/).filter((s) => s.trim().length > 0).length;
}

function validateText(text, maxLength, label) {
  const value = typeof text === 'string' ? text.trim() : '';

  if (value.length < MIN_LENGTH) {
    return {
      ok: false,
      error: `${label} must be 1-2 sentences with at least ${MIN_LENGTH} characters.`,
      value,
    };
  }

  if (value.length > maxLength) {
    return {
      ok: false,
      error: `${label} must be at most ${maxLength} characters.`,
      value,
    };
  }

  const sentences = countSentences(value);
  if (sentences < 1 || sentences > MAX_SENTENCES) {
    return {
      ok: false,
      error: `${label} must be 1-2 sentences.`,
      value,
    };
  }

  return { ok: true, error: '', value };
}

export function validateReflection(text) {
  return validateText(text, MAX_REFLECTION_LENGTH, 'Reflection');
}

export function validateHypothesis(text) {
  return validateText(text, MAX_HYPOTHESIS_LENGTH, 'Hypothesis');
}
