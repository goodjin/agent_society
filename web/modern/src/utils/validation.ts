/**
 * Validation utility functions
 */

/**
 * Email validation regex
 */
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Phone validation regex (Chinese mobile)
 */
const PHONE_REGEX = /^1[3-9]\d{9}$/;

/**
 * URL validation regex
 */
const URL_REGEX = /^https?:\/\/(www\.)?[-a-zA-Z0-9@:%._\+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b([-a-zA-Z0-9()@:%_\+.~#?&//=]*)$/;

/**
 * Validate email address
 */
export function validateEmail(email: string): boolean {
  return EMAIL_REGEX.test(email);
}

/**
 * Validate phone number (Chinese mobile)
 */
export function validatePhone(phone: string): boolean {
  return PHONE_REGEX.test(phone);
}

/**
 * Validate URL
 */
export function validateUrl(url: string): boolean {
  return URL_REGEX.test(url);
}

/**
 * Validate required field
 */
export function validateRequired(value: unknown): boolean {
  if (value === null || value === undefined) {
    return false;
  }
  if (typeof value === 'string') {
    return value.trim().length > 0;
  }
  if (Array.isArray(value)) {
    return value.length > 0;
  }
  return true;
}

/**
 * Validate string length
 */
export function validateLength(
  value: string,
  min?: number,
  max?: number
): boolean {
  const length = value.trim().length;
  if (min !== undefined && length < min) {
    return false;
  }
  if (max !== undefined && length > max) {
    return false;
  }
  return true;
}

/**
 * Validate number range
 */
export function validateRange(
  value: number,
  min?: number,
  max?: number
): boolean {
  if (min !== undefined && value < min) {
    return false;
  }
  if (max !== undefined && value > max) {
    return false;
  }
  return true;
}

/**
 * Validate password strength
 * - At least 8 characters
 * - Contains lowercase letter
 * - Contains uppercase letter
 * - Contains number
 * - Contains special character
 */
export function validatePassword(password: string): {
  isValid: boolean;
  strength: 'weak' | 'medium' | 'strong';
  errors: string[];
} {
  const errors: string[] = [];

  if (password.length < 8) {
    errors.push('密码长度至少为8位');
  }
  if (!/[a-z]/.test(password)) {
    errors.push('密码必须包含小写字母');
  }
  if (!/[A-Z]/.test(password)) {
    errors.push('密码必须包含大写字母');
  }
  if (!/\d/.test(password)) {
    errors.push('密码必须包含数字');
  }
  if (!/[!@#$%^&*(),.?":{}|<>]/.test(password)) {
    errors.push('密码必须包含特殊字符');
  }

  const score = errors.length;
  let strength: 'weak' | 'medium' | 'strong' = 'weak';

  if (score === 0) {
    strength = 'strong';
  } else if (score <= 2) {
    strength = 'medium';
  }

  return {
    isValid: score === 0,
    strength,
    errors,
  };
}

/**
 * Validate form data
 */
export interface ValidationRule {
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  pattern?: RegExp;
  custom?: (value: any) => boolean | string;
}

export interface ValidationResult {
  isValid: boolean;
  errors: Record<string, string>;
}

export function validateForm(
  data: Record<string, any>,
  rules: Record<string, ValidationRule>
): ValidationResult {
  const errors: Record<string, string> = {};

  Object.entries(rules).forEach(([field, rule]) => {
    const value = data[field];

    // Required validation
    if (rule.required && !validateRequired(value)) {
      errors[field] = '此字段为必填项';
      return;
    }

    // Skip other validations if value is empty and not required
    if (!validateRequired(value)) {
      return;
    }

    // Length validation
    if (typeof value === 'string') {
      if (rule.minLength && !validateLength(value, rule.minLength)) {
        errors[field] = `最少需要${rule.minLength}个字符`;
        return;
      }
      if (rule.maxLength && !validateLength(value, undefined, rule.maxLength)) {
        errors[field] = `最多允许${rule.maxLength}个字符`;
        return;
      }
    }

    // Pattern validation
    if (rule.pattern && typeof value === 'string' && !rule.pattern.test(value)) {
      errors[field] = '格式不正确';
      return;
    }

    // Custom validation
    if (rule.custom) {
      const result = rule.custom(value);
      if (result === true) {
        return;
      }
      if (typeof result === 'string') {
        errors[field] = result;
      } else {
        errors[field] = '验证失败';
      }
    }
  });

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}

/**
 * Validate JSON string
 */
export function validateJson(str: string): boolean {
  try {
    JSON.parse(str);
    return true;
  } catch {
    return false;
  }
}

/**
 * Validate IPv4 address
 */
export function validateIPv4(ip: string): boolean {
  const ipv4Regex = /^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;
  return ipv4Regex.test(ip);
}

/**
 * Validate port number
 */
export function validatePort(port: number): boolean {
  return validateRange(port, 1, 65535);
}
