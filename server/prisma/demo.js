// Демонстрационные данные для показа комиссии: сотрудники, клиенты и заказы
// в разных статусах за последний месяц. Все имена и телефоны вымышленные.
// Запуск после `npm run db:seed`: npm run db:demo
// Работает только на пустой базе заказов, чтобы не перемешать с настоящими данными.
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const DAY = 24 * 60 * 60 * 1000;
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || 'Demo12345';

// момент «n дней назад в hh:mm по Алматы» (UTC+5)
function at(daysAgo, hhmm) {
  const today = new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);
  const d = new Date(`${today}T${hhmm}:00+05:00`);
  return new Date(d.getTime() - daysAgo * DAY);
}
const dateOnly = (daysFromToday) => {
  const t = new Date(Date.now() + 5 * 3600e3 + daysFromToday * DAY).toISOString().slice(0, 10);
  return new Date(t + 'T00:00:00Z');
};
const addMin = (d, m) => new Date(d.getTime() + m * 60e3);

const EMPLOYEES = [
  { fullName: 'Нурлан Ахметов', login: 'nurlan' },
  { fullName: 'Алия Сеитова', login: 'aliya' },
  { fullName: 'Тимур Касымов', login: 'timur' },
];

const CLIENTS = [
  ['Ержан Сапаров', '+77011234567'],
  ['Айгерим Нурланова', '+77071452390'],
  ['Бауыржан Тлеуов', '+77053012247'],
  ['Дина Ким', '+77776543210'],
  ['Сергей Петров', '+77019876543'],
  ['Гульнара Абдуллаева', '+77474411223'],
  ['Марат Жумабаев', '+77022233445'],
  ['Ольга Иванова', '+77753300118'],
];

// услуги из seed: Д — дубликат обычного, А — автомобильный, Р — ремонт, П — домофон
// [дней назад, время, клиент (индекс или null), позиции, итоговое состояние, срок (дней от сегодня) | null, исполнитель]
// состояние: NEW, IN_PROGRESS, READY, READY_PAID, ISSUED, CANCELLED
const ORDERS = [
  [27, '10:15', 1, { Д: 3 }, 'ISSUED', null, 0],
  [26, '12:40', 3, { А: 1 }, 'ISSUED', -22, 2],
  [25, '15:05', null, { Д: 1 }, 'ISSUED', null, null],
  [23, '11:30', 4, { Р: 1, Д: 1 }, 'ISSUED', -20, 0],
  [21, '09:50', 5, { П: 2 }, 'ISSUED', null, 1],
  [20, '17:20', 2, { Д: 2 }, 'CANCELLED', null, null],
  [18, '13:10', 6, { А: 1, П: 1 }, 'ISSUED', -14, 2],
  [16, '10:00', null, { Д: 2 }, 'ISSUED', null, null],
  [14, '16:45', 7, { Р: 1 }, 'ISSUED', -12, 0],
  [12, '11:05', 3, { Д: 4 }, 'ISSUED', null, 1],
  [10, '14:30', 1, { П: 1 }, 'ISSUED', -8, 0],
  [8, '12:15', 4, { А: 1 }, 'ISSUED', -5, 2],
  [6, '10:40', null, { Д: 1, П: 1 }, 'ISSUED', null, null],
  [5, '15:55', 5, { Р: 2 }, 'READY_PAID', -2, 1],
  // № 105 — как на экранах: готов, не оплачен, 3 100 ₸
  [4, '10:40', 0, { Д: 2, П: 1 }, 'READY', 1, 0],
  [3, '11:20', 2, { А: 1, Р: 1 }, 'READY', null, 1],
  [3, '16:00', 6, { А: 1 }, 'IN_PROGRESS', 2, 2],
  // срок прошёл, заказ ещё в работе (отметка «срок прошёл», статус прежний)
  [3, '17:35', 7, { Р: 1, Д: 1 }, 'IN_PROGRESS', -1, 0],
  [2, '09:45', null, { Д: 3 }, 'IN_PROGRESS', null, 1],
  [1, '12:25', 7, { П: 1 }, 'NEW', 3, null],
  [0, '09:20', 4, { Д: 2 }, 'NEW', 2, null],
  [0, '10:05', null, { Д: 1 }, 'ISSUED', null, null], // выдан сегодня: видна выручка за день
];

async function main() {
  if ((await prisma.order.count()) > 0) {
    throw new Error('В базе уже есть заказы. Демо-данные заливаются только в пустую базу.');
  }
  const admin = await prisma.user.findFirst({ where: { role: 'ADMIN', isActive: true }, orderBy: { id: 'asc' } });
  if (!admin) throw new Error('Сначала выполните npm run db:seed');

  const services = await prisma.service.findMany();
  const svc = {
    Д: services.find((s) => s.name === 'Дубликат обычного ключа'),
    А: services.find((s) => s.name === 'Дубликат автомобильного ключа'),
    Р: services.find((s) => s.name === 'Ремонт ключа'),
    П: services.find((s) => s.name === 'Программирование домофонного ключа'),
  };
  if (Object.values(svc).some((s) => !s)) throw new Error('Нет услуг из seed, выполните npm run db:seed');

  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const staff = [];
  for (const e of EMPLOYEES) {
    staff.push(await prisma.user.upsert({
      where: { login: e.login }, update: {}, create: { ...e, role: 'EMPLOYEE', passwordHash: hash },
    }));
  }
  const clients = [];
  for (const [fullName, phone] of CLIENTS) {
    clients.push(await prisma.client.create({ data: { fullName, phone, createdAt: at(30, '09:00') } }));
  }

  // номера подобраны так, чтобы совпасть с макетами: № 105, 106, 108
  const first = 105 - ORDERS.findIndex((o) => o[4] === 'READY');
  await prisma.$executeRawUnsafe(`ALTER SEQUENCE "Order_id_seq" RESTART WITH ${first}`);

  for (const [ago, time, ci, items, state, due, ai] of ORDERS) {
    const created = at(ago, time);
    const author = staff[(ago + time.length) % staff.length];
    const lines = Object.entries(items).map(([k, q]) => ({
      serviceId: svc[k].id, serviceNameSnapshot: svc[k].name, unitPriceSnapshot: svc[k].price, quantity: q,
    }));
    const total = lines.reduce((a, l) => a + l.unitPriceSnapshot * l.quantity, 0);

    // путь заказа по статусам и момент каждого шага
    const path = { NEW: [], IN_PROGRESS: ['IN_PROGRESS'], READY: ['IN_PROGRESS', 'READY'], READY_PAID: ['IN_PROGRESS', 'READY'], ISSUED: ['IN_PROGRESS', 'READY', 'ISSUED'], CANCELLED: ['CANCELLED'] }[state];
    const paid = state === 'READY_PAID' || state === 'ISSUED';
    const step = ago === 0 ? 20 : Math.min(ago * 300, 1440); // минут между шагами

    const events = [{ type: 'CREATED', newValue: 'NEW', actorId: author.id, createdAt: created }];
    let t = created;
    let prev = 'NEW';
    let paidAt = null;
    let issuedAt = null;
    for (const s of path) {
      t = addMin(t, step);
      if (s === 'ISSUED') {
        paidAt = addMin(t, -10);
        events.push({ type: 'PAYMENT_CHANGED', oldValue: 'UNPAID', newValue: 'PAID', actorId: author.id, createdAt: paidAt });
        issuedAt = t;
      }
      events.push({
        type: 'STATUS_CHANGED', oldValue: prev, newValue: s, actorId: s === 'CANCELLED' ? admin.id : author.id, createdAt: t,
        comment: s === 'CANCELLED' ? 'Клиент отказался от заказа' : null,
      });
      prev = s;
    }
    if (state === 'READY_PAID') {
      paidAt = addMin(t, 30);
      events.push({ type: 'PAYMENT_CHANGED', oldValue: 'UNPAID', newValue: 'PAID', actorId: author.id, createdAt: paidAt });
    }

    await prisma.order.create({
      data: {
        clientId: ci === null ? null : clients[ci].id,
        createdById: author.id,
        assigneeId: ai === null ? null : staff[ai].id,
        dueDate: due === null ? null : dateOnly(due),
        status: path.at(-1) ?? 'NEW',
        paymentStatus: paid ? 'PAID' : 'UNPAID',
        paidAt,
        paidById: paid ? author.id : null,
        issuedAt,
        cancelReason: state === 'CANCELLED' ? 'Клиент отказался от заказа' : null,
        totalAmount: total,
        createdAt: created,
        items: { create: lines },
        events: { create: events },
      },
    });
  }

  // переделка по выданному заказу (BR-25): ключ не подошёл к замку
  const source = await prisma.order.findFirst({ where: { status: 'ISSUED', clientId: clients[3].id }, include: { items: true }, orderBy: { id: 'desc' } });
  const when = at(1, '15:30');
  const comment = `Переделка по заказу № ${source.id}: Ключ не подошёл к замку`;
  const rework = await prisma.order.create({
    data: {
      clientId: source.clientId, createdById: staff[0].id, comment, status: 'IN_PROGRESS', paymentStatus: 'PAID',
      paidAt: when, paidById: staff[0].id, totalAmount: 0, createdAt: when,
      items: { create: source.items.map((i) => ({ serviceId: i.serviceId, serviceNameSnapshot: i.serviceNameSnapshot, unitPriceSnapshot: 0, quantity: i.quantity })) },
      events: { create: [
        { type: 'CREATED', newValue: 'NEW', actorId: staff[0].id, comment, createdAt: when },
        { type: 'STATUS_CHANGED', oldValue: 'NEW', newValue: 'IN_PROGRESS', actorId: staff[0].id, createdAt: addMin(when, 15) },
      ] },
    },
  });
  await prisma.orderEvent.create({
    data: { orderId: source.id, actorId: staff[0].id, type: 'ORDER_UPDATED', comment: `Оформлена переделка № ${rework.id}`, createdAt: when },
  });

  console.log(`Готово. Сотрудников: ${EMPLOYEES.length}, клиентов: ${CLIENTS.length}, заказов: ${ORDERS.length + 1} (№ ${first}–${rework.id}).`);
  console.log(`Вход сотрудников: ${EMPLOYEES.map((e) => e.login).join(', ')}, пароль ${DEMO_PASSWORD}`);
}

main()
  .catch((e) => { console.error(e.message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
