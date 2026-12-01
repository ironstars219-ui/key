// «+77011234567» -> «+7 701 123-45-67» (как в design.md)
export function formatPhone(p) {
  const m = /^\+7(\d{3})(\d{3})(\d{2})(\d{2})$/.exec(p ?? '');
  return m ? `+7 ${m[1]} ${m[2]}-${m[3]}-${m[4]}` : p ?? '—';
}
