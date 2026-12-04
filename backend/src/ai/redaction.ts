// Free-form business text may include pasted contact details or credentials.
export function redactAiText(value: string): string {
  return value
    .replace(/\b1[3-9]\d{9}\b/g, '[手机号已隐藏]')
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '[邮箱已隐藏]')
    .replace(/\b\d{17}[\dXx]\b/g, '[证件号已隐藏]')
    .replace(/\b(?:sk-|Bearer\s+)[A-Za-z0-9_./+\-=]{8,}/gi, '[密钥已隐藏]')
    .replace(/(?:password|passwd|token|api[_-]?key|secret|密码|密钥)\s*[:=：]\s*[^\s,，;；]+/gi, '[敏感配置已隐藏]')
    .replace(/\b(?:mysql|postgres(?:ql)?|mongodb|redis):\/\/[^\s]+/gi, '[连接信息已隐藏]')
    .slice(0, 1200);
}
