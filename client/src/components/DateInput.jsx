// Поле даты в формате дд.мм.гггг (design.md, раздел 7) на любом компьютере.
// Наружу отдаёт «ГГГГ-ММ-ДД» или '' — так даты принимает сервер.
import { useEffect, useState } from 'react';

const toText = (iso) => (iso ? iso.split('-').reverse().join('.') : '');

function toIso(text) {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(text);
  if (!m) return null;
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  const d = new Date(iso + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
}

// «05122026» -> «05.12.2026»: точки ставятся сами
function mask(raw) {
  const d = raw.replace(/\D/g, '').slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join('.');
}

export default function DateInput({ id, value, onChange }) {
  const [text, setText] = useState(toText(value));
  useEffect(() => {
    if ((toIso(text) ?? '') !== (value ?? '')) setText(toText(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const bad = text !== '' && text.length === 10 && !toIso(text);
  return (
    <input
      id={id} className={`input date ${bad ? 'bad' : ''}`} inputMode="numeric" placeholder="дд.мм.гггг" value={text}
      onChange={(e) => {
        const t = mask(e.target.value);
        setText(t);
        if (t === '') onChange('');
        else if (toIso(t)) onChange(toIso(t));
      }}
    />
  );
}
