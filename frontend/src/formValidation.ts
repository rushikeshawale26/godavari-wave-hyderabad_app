export const passwordHint =
  'Use at least 8 characters with uppercase and lowercase letters, a number and a symbol.'

export function isStrongPassword(value: string) {
  return Array.from(value).length >= 8 && /\p{Lu}/u.test(value) &&
    /\p{Ll}/u.test(value) && /[0-9]/.test(value) && /[\p{P}\p{S}]/u.test(value)
}

function fieldError(name: string, value: string) {
  if (!value) return '' // Leave missing values to native required validation.
  switch (name) {
    case 'name':
    case 'fullName':
      if (!/\p{L}/u.test(value) || /\p{N}/u.test(value)) {
        return 'Enter a name containing letters and no numbers.'
      }
      break
    case 'phone':
      if (!/^[0-9]{10}$/.test(value)) {
        return 'Enter exactly 10 mobile digits without a country code or spaces.'
      }
      break
    case 'email':
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
        return 'Enter a complete email address, such as name@company.com.'
      }
      break
    case 'subject':
    case 'message':
    case 'position':
      if (!/[\p{L}\p{N}]/u.test(value)) return 'Include at least one letter or number.'
      break
    case 'resumeUrl':
      try {
        const url = new URL(value)
        if (!['http:', 'https:'].includes(url.protocol) ||
            /(^|\.)example\.(com|org|net)\.?$/.test(url.hostname)) {
          return 'Enter your actual résumé or portfolio link using http or https.'
        }
      } catch {
        return 'Enter a complete URL starting with https:// or http://.'
      }
  }
  return ''
}

export function validateContactForm(form: HTMLFormElement) {
  for (const field of Array.from(form.elements)) {
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
      if (field.type !== 'file') field.setCustomValidity(fieldError(field.name, field.value))
    }
  }
  return form.reportValidity()
}
