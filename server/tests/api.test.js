// Сценарии T-01…T-27 из docs/architecture.md (раздел 11.1).
// Нужна запущенная PostgreSQL из .env (лучше отдельная тестовая база).
// Запуск: npm run test:api
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { app } from '../src/app.js';
import { prisma } from '../src/database/prisma.js';

let server;
let base;
const tag = Date.now().toString(36); // чтобы логины и названия не повторялись между запусками
const PASS = 'Test12345!';
let admin;
let worker;
let svcA; // «дубликат», 800 ₸
let svcB; // «домофон», 1500 ₸
let clientId;

async function call(method, url, { token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
}

async function makeUser(role) {
  const login = `${role.toLowerCase()}_${tag}`;
  await prisma.user.create({
    data: { fullName: role === 'ADMIN' ? 'Тест Админ' : 'Тест Сотрудник', login, role, passwordHash: await bcrypt.hash(PASS, 4) },
  });
  const r = await call('POST', '/api/auth/login', { body: { login, password: PASS } });
  return { ...r.body.user, token: r.body.token };
}

const newOrder = (body, token = worker.token) => call('POST', '/api/orders', { token, body });
const setStatus = (id, status, token = worker.token, reason) =>
  call('POST', `/api/orders/${id}/status`, { token, body: reason ? { status, reason } : { status } });
const pay = (id, paymentStatus = 'PAID', token = worker.token) =>
  call('POST', `/api/orders/${id}/payment`, { token, body: { paymentStatus } });

// заказ на 2 × 800 + 1 × 1500 = 3100, доведённый до нужного статуса
async function orderIn(status) {
  const o = (await newOrder({ clientId, items: [{ serviceId: svcA.id, quantity: 2 }, { serviceId: svcB.id, quantity: 1 }] })).body;
  const path = ['NEW', 'IN_PROGRESS', 'READY'];
  for (const s of path.slice(1, path.indexOf(status) + 1)) await setStatus(o.id, s);
  return o;
}

before(async () => {
  server = app.listen(0);
  base = `http://localhost:${server.address().port}`;
  admin = await makeUser('ADMIN');
  worker = await makeUser('EMPLOYEE');
  svcA = (await call('POST', '/api/services', { token: admin.token, body: { name: `Дубликат ключа ${tag}`, price: 800 } })).body;
  svcB = (await call('POST', '/api/services', { token: admin.token, body: { name: `Домофонный ключ ${tag}`, price: 1500 } })).body;
  clientId = (await call('POST', '/api/clients', { token: worker.token, body: { fullName: `Ержан ${tag}`, phone: '8 701 123-45-67' } })).body.id;
});

after(async () => {
  // убираем всё, что создали тесты (и в своих 2020-х датах статистики тоже)
  const users = await prisma.user.findMany({ where: { login: { endsWith: tag } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const orders = { createdById: { in: ids } };
  await prisma.orderEvent.deleteMany({ where: { order: orders } });
  await prisma.orderItem.deleteMany({ where: { order: orders } });
  await prisma.order.deleteMany({ where: orders });
  await prisma.client.deleteMany({ where: { fullName: { endsWith: tag } } });
  await prisma.service.deleteMany({ where: { name: { endsWith: tag } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
  server.close();
  await prisma.$disconnect();
});

test('T-01 вход с правильным логином и паролем', async () => {
  const r = await call('POST', '/api/auth/login', { body: { login: worker.login, password: PASS } });
  assert.equal(r.status, 200);
  assert.equal(r.body.tokenType, 'Bearer');
  assert.equal(r.body.user.role, 'EMPLOYEE');
  assert.equal(r.body.user.passwordHash, undefined);
  const me = await call('GET', '/api/auth/me', { token: r.body.token });
  assert.equal(me.body.user.login, worker.login);
  const bad = await call('POST', '/api/auth/login', { body: { login: worker.login, password: 'wrong-pass' } });
  assert.equal(bad.status, 401);
});

test('T-02 список клиентов без входа — 401', async () => {
  const r = await call('GET', '/api/clients');
  assert.equal(r.status, 401);
  assert.equal(r.body.items, undefined);
});

test('T-03 сотрудник не может менять цену услуги — 403', async () => {
  const r = await call('PATCH', `/api/services/${svcA.id}`, { token: worker.token, body: { price: 1 } });
  assert.equal(r.status, 403);
  const s = await prisma.service.findUnique({ where: { id: svcA.id } });
  assert.equal(s.price, 800);
});

test('T-04 заказ без услуг или с количеством 0 — 400', async () => {
  const before = await prisma.order.count();
  assert.equal((await newOrder({ items: [] })).status, 400);
  assert.equal((await newOrder({ items: [{ serviceId: svcA.id, quantity: 0 }] })).status, 400);
  assert.equal(await prisma.order.count(), before);
});

test('T-05 поддельный totalAmount — 400', async () => {
  const r = await newOrder({ totalAmount: 1, items: [{ serviceId: svcA.id, quantity: 1 }] });
  assert.equal(r.status, 400);
});

test('T-06 заказ на две услуги — итого 3100', async () => {
  const r = await newOrder({ clientId, items: [{ serviceId: svcA.id, quantity: 2 }, { serviceId: svcB.id, quantity: 1 }] });
  assert.equal(r.status, 201);
  assert.equal(r.body.totalAmount, 3100);
  assert.equal(r.body.items.length, 2);
  assert.deepEqual(r.body.items.map((i) => i.lineTotal), [1600, 1500]);
});

test('T-07 новая цена услуги не меняет старый заказ', async () => {
  const o = await orderIn('NEW');
  const svc = (await call('POST', '/api/services', { token: admin.token, body: { name: `Временная ${tag}`, price: 500 } })).body;
  const withSvc = (await newOrder({ items: [{ serviceId: svc.id, quantity: 2 }] })).body;
  assert.equal((await call('PATCH', `/api/services/${svc.id}`, { token: admin.token, body: { price: 900 } })).status, 200);
  const after = (await call('GET', `/api/orders/${withSvc.id}`, { token: worker.token })).body;
  assert.equal(after.items[0].unitPriceSnapshot, 500);
  assert.equal(after.totalAmount, 1000);
  assert.ok(o.id);
});

test('T-08 переход NEW → ISSUED — 409', async () => {
  const o = await orderIn('NEW');
  const r = await setStatus(o.id, 'ISSUED');
  assert.equal(r.status, 409);
  assert.equal((await prisma.order.findUnique({ where: { id: o.id } })).status, 'NEW');
});

test('T-09 переход NEW → IN_PROGRESS записан в журнал', async () => {
  const o = await orderIn('NEW');
  assert.equal((await setStatus(o.id, 'IN_PROGRESS')).status, 200);
  const ev = (await call('GET', `/api/orders/${o.id}/events`, { token: worker.token })).body.items;
  const last = ev.at(-1);
  assert.equal(last.type, 'STATUS_CHANGED');
  assert.equal(last.oldValue, 'NEW');
  assert.equal(last.newValue, 'IN_PROGRESS');
  assert.equal(last.actorId, worker.id);
  assert.ok(Date.now() - new Date(last.createdAt).getTime() < 60_000);
});

test('T-10 оплаченный заказ нельзя редактировать — 409', async () => {
  const o = await orderIn('IN_PROGRESS');
  await pay(o.id);
  const r = await call('PATCH', `/api/orders/${o.id}`, { token: worker.token, body: { items: [{ serviceId: svcA.id, quantity: 5 }] } });
  assert.equal(r.status, 409);
  const same = (await call('GET', `/api/orders/${o.id}`, { token: worker.token })).body;
  assert.equal(same.totalAmount, 3100);
  assert.equal(same.items.length, 2);
});

test('T-11 выдача неоплаченного заказа — 409 ORDER_NOT_PAID', async () => {
  const o = await orderIn('READY');
  const [a, b] = await Promise.all([setStatus(o.id, 'ISSUED'), setStatus(o.id, 'ISSUED')]);
  for (const r of [a, b]) {
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, 'ORDER_NOT_PAID');
  }
  assert.equal((await prisma.order.findUnique({ where: { id: o.id } })).status, 'READY');
});

test('T-12 отметка оплаты ставит PAID и paidAt', async () => {
  const o = await orderIn('READY');
  const r = await pay(o.id);
  assert.equal(r.status, 200);
  assert.equal(r.body.paymentStatus, 'PAID');
  assert.ok(r.body.paidAt);
  assert.equal(r.body.paidById, worker.id);
  assert.equal((await setStatus(o.id, 'ISSUED')).status, 200);
});

test('T-13 сотрудник не может снять отметку оплаты — 403', async () => {
  const o = await orderIn('IN_PROGRESS');
  await pay(o.id);
  assert.equal((await pay(o.id, 'UNPAID')).status, 403);
  assert.equal((await pay(o.id, 'UNPAID', admin.token)).status, 200); // администратору можно до выдачи
});

test('T-14 отключённый сотрудник со старым токеном — 401', async () => {
  const login = `off_${tag}`; // окончание на tag — для очистки после тестов
  const created = await call('POST', '/api/users', { token: admin.token, body: { fullName: 'Уволенный', login, password: PASS, role: 'EMPLOYEE' } });
  assert.equal(created.status, 201);
  const token = (await call('POST', '/api/auth/login', { body: { login, password: PASS } })).body.token;
  assert.equal((await call('GET', '/api/orders', { token })).status, 200);
  await call('PATCH', `/api/users/${created.body.id}`, { token: admin.token, body: { isActive: false } });
  assert.equal((await call('GET', '/api/orders', { token })).status, 401);
});

test('T-15 поиск клиента и его история заказов', async () => {
  const found = await call('GET', `/api/clients?search=${encodeURIComponent('Ержан ' + tag)}`, { token: worker.token });
  assert.equal(found.body.total, 1);
  const card = await call('GET', `/api/clients/${clientId}`, { token: worker.token });
  const hist = await call('GET', `/api/orders?clientId=${clientId}&pageSize=100`, { token: worker.token });
  assert.equal(card.body.ordersCount, hist.body.total);
  assert.ok(hist.body.items.every((o) => o.client.id === clientId));
  const one = await call('GET', `/api/orders/${hist.body.items[0].id}`, { token: worker.token });
  assert.equal(one.status, 200);
});

test('T-16 статистика: заказы по createdAt, выручка по paidAt', async () => {
  // два заказа: создан в марте 2020, оплачен в апреле 2020
  const o1 = await orderIn('NEW');
  const o2 = await orderIn('NEW');
  await pay(o1.id);
  await prisma.order.updateMany({ where: { id: { in: [o1.id, o2.id] } }, data: { createdAt: new Date('2020-03-10T06:00:00Z') } });
  await prisma.order.update({ where: { id: o1.id }, data: { paidAt: new Date('2020-04-02T06:00:00Z') } });

  const march = (await call('GET', '/api/stats/overview?from=2020-03-01&to=2020-03-31', { token: admin.token })).body;
  const april = (await call('GET', '/api/stats/overview?from=2020-04-01&to=2020-04-30', { token: admin.token })).body;
  assert.equal(march.ordersCreated, 2);
  assert.equal(march.byStatus.NEW, 2);
  assert.equal(march.revenuePaid, 0);
  assert.equal(april.ordersCreated, 0);
  assert.equal(april.paidOrders, 1);
  assert.equal(april.revenuePaid, 3100);
  assert.equal((await call('GET', '/api/stats/overview', { token: worker.token })).status, 403);
});

test('T-17 быстрый заказ без клиента', async () => {
  const r = await newOrder({ items: [{ serviceId: svcA.id, quantity: 1 }] });
  assert.equal(r.status, 201);
  assert.equal(r.body.client, null);
  const list = await call('GET', `/api/orders?pageSize=100`, { token: worker.token });
  assert.ok(list.body.items.some((o) => o.id === r.body.id && o.client === null));
});

test('T-18 несуществующий clientId — заказ не сохранён', async () => {
  const before = await prisma.order.count();
  const r = await newOrder({ clientId: 999999, items: [{ serviceId: svcA.id, quantity: 1 }] });
  assert.ok([400, 404].includes(r.status));
  assert.equal(await prisma.order.count(), before);
});

test('T-19 у выданного заказа оплату не снять — 409', async () => {
  const o = await orderIn('READY');
  await pay(o.id);
  await setStatus(o.id, 'ISSUED');
  const r = await pay(o.id, 'UNPAID', admin.token);
  assert.equal(r.status, 409);
  assert.equal((await prisma.order.findUnique({ where: { id: o.id } })).paymentStatus, 'PAID');
});

test('T-20 дробная цена услуги — 400', async () => {
  const r = await call('POST', '/api/services', { token: admin.token, body: { name: `Дробная ${tag}`, price: 800.5 } });
  assert.equal(r.status, 400);
});

test('T-21 срок в прошлом — отметка «срок прошёл», статус прежний', async () => {
  const r = await newOrder({ dueDate: '2020-01-15', items: [{ serviceId: svcA.id, quantity: 1 }] });
  assert.equal(r.status, 201);
  assert.equal(r.body.dueDate, '2020-01-15');
  assert.equal(r.body.isOverdue, true);
  assert.equal(r.body.status, 'NEW');
  const late = await call('GET', '/api/orders?overdue=true&pageSize=100', { token: worker.token });
  assert.ok(late.body.items.some((o) => o.id === r.body.id));
  assert.equal((await newOrder({ dueDate: '2020-01-15T10:00', items: [{ serviceId: svcA.id, quantity: 1 }] })).status, 400);
});

test('T-22 заказ без исполнителя', async () => {
  const r = await newOrder({ items: [{ serviceId: svcA.id, quantity: 1 }] });
  assert.equal(r.status, 201);
  assert.equal(r.body.assignee, null);
  assert.equal(r.body.createdBy.id, worker.id);
});

test('T-23 сотрудник не может отменить готовый заказ — 403', async () => {
  const o = await orderIn('READY');
  assert.equal((await setStatus(o.id, 'CANCELLED', worker.token, 'Клиент передумал')).status, 403);
  assert.equal((await prisma.order.findUnique({ where: { id: o.id } })).status, 'READY');
});

test('T-24 администратор отменяет готовый заказ без причины — 400', async () => {
  const o = await orderIn('READY');
  assert.equal((await setStatus(o.id, 'CANCELLED', admin.token)).status, 400);
  assert.equal((await prisma.order.findUnique({ where: { id: o.id } })).status, 'READY');
});

test('T-25 администратор отменяет готовый заказ с причиной', async () => {
  const o = await orderIn('READY');
  const r = await setStatus(o.id, 'CANCELLED', admin.token, 'Клиент не пришёл');
  assert.equal(r.status, 200);
  const ev = (await call('GET', `/api/orders/${o.id}/events`, { token: admin.token })).body.items.at(-1);
  assert.equal(ev.newValue, 'CANCELLED');
  assert.equal(ev.comment, 'Клиент не пришёл');
});

test('T-26 переделка: новый заказ на 0 ₸, исходный не изменён', async () => {
  const o = await orderIn('READY');
  const notReady = await orderIn('NEW');
  assert.equal((await call('POST', `/api/orders/${notReady.id}/rework`, { token: worker.token, body: {} })).status, 409);

  const before = await prisma.order.findUnique({ where: { id: o.id }, include: { items: true } });
  const r = await call('POST', `/api/orders/${o.id}/rework`, { token: worker.token, body: { reason: 'Ключ не подошёл' } });
  assert.equal(r.status, 201);
  assert.equal(r.body.totalAmount, 0);
  assert.equal(r.body.paymentStatus, 'PAID');
  assert.equal(r.body.comment, `Переделка по заказу № ${o.id}: Ключ не подошёл`);

  const copy = (await call('GET', `/api/orders/${r.body.id}`, { token: worker.token })).body;
  assert.equal(copy.items.length, 2);
  assert.ok(copy.items.every((i) => i.unitPriceSnapshot === 0));
  const after = await prisma.order.findUnique({ where: { id: o.id }, include: { items: true } });
  assert.equal(after.totalAmount, before.totalAmount);
  assert.equal(after.status, 'READY');
  assert.deepEqual(after.items, before.items);
});

test('T-27 телефон нормализуется и находится поиском', async () => {
  const c = await prisma.client.findUnique({ where: { id: clientId } });
  assert.equal(c.phone, '+77011234567');
  const r = await call('GET', '/api/clients?search=8%20701%20123-45-67', { token: worker.token });
  assert.ok(r.body.items.some((x) => x.id === clientId));
});
