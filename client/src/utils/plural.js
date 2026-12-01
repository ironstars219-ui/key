// plural(2, ['заказ', 'заказа', 'заказов']) -> «заказа»
export function plural(n, [one, few, many]) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b === 1) return one;
  if (b >= 2 && b <= 4) return few;
  return many;
}
export const ORDERS = ['заказ', 'заказа', 'заказов'];
