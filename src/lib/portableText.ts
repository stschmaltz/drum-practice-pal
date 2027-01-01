const privateText = [
  /[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}/i,
  // An address, not a sentence that ends in "YouTube." or a "//" repeat mark.
  /\w:\/\/|\/\/[\w-]+\.\w|\b(?:www|youtube|youtu|spotify)\.\w|\b(?:https?|ftp|data|javascript|mailto|spotify|blob):\S/i,
  /\S+@\S+\.\S+/,
  /\b(?:access_token|refresh_token|token|api_key)\s*=\s*\S+|\bBearer\s+\S+/i,
  /\beyJ[\w-]+\.[\w-]+\.[\w-]+|\b(?:sb_secret_|sb_publishable_|sk-)\S+/i,
];

export function isPortableText(
  value: unknown,
  max = Infinity,
  allowEmpty = false,
): value is string {
  return (
    typeof value === 'string' &&
    value.length <= max &&
    (allowEmpty || !!value.trim()) &&
    !/[\p{Cs}\p{Cc}]/u.test(value.replace(/[\r\n\t]/g, ' ')) &&
    !privateText.some((pattern) => pattern.test(value))
  );
}
