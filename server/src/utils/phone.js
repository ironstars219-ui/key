import { badRequest } from './AppError.js';

// BR-03: приводим телефон к виду +7XXXXXXXXXX
// «8 701 123-45-67» -> «+77011234567»
export function normalizePhone(raw) {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length === 11 && (digits[0] === '7' || digits[0] === '8')) {
    return '+7' + digits.slice(1);
  }
  throw badRequest('Телефон должен быть в формате +7 XXX XXX-XX-XX', 'INVALID_PHONE');
}

// цифры для поиска по телефону: «8 701 123-45-67» ищется как «77011234567»
// если в запросе есть буквы, это поиск по имени, а не по телефону -> ''
export function phoneSearchDigits(search) {
  if (/\p{L}/u.test(String(search ?? ''))) return '';
  const digits = String(search ?? '').replace(/\D/g, '');
  return digits.length === 11 && digits[0] === '8' ? '7' + digits.slice(1) : digits;
}
