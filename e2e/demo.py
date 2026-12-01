# Сценарий демонстрации из docs/architecture.md, раздел 11.2, в настоящем браузере.
# Запускать на ЧИСТОЙ базе после `npm run db:seed`, сервер и клиент должны работать.
#   pip install playwright && playwright install chromium
#   ADMIN_PASSWORD=<пароль из SEED_ADMIN_PASSWORD> python e2e/demo.py
# Скриншоты сохраняются в e2e/out/.
import os, re
from playwright.sync_api import sync_playwright, expect

B = os.environ.get("BASE_URL", "http://localhost:5173")
ADMIN = os.environ.get("ADMIN_LOGIN", "admin")
ADMIN_PW = os.environ.get("ADMIN_PASSWORD", "Admin12345")
OUT = os.path.join(os.path.dirname(__file__), "out") + "/"
os.makedirs(OUT, exist_ok=True)
errors = []

def shot(p, name):
    p.screenshot(path=OUT + name + ".png", full_page=True)

with sync_playwright() as pw:
    br = pw.chromium.launch(executable_path=os.environ.get("CHROME") or None, args=["--lang=ru-RU"] + (["--no-sandbox"] if os.environ.get("NO_SANDBOX") else []))
    ctx = br.new_context(viewport={"width": 1280, "height": 800}, locale="ru-RU", timezone_id="Asia/Almaty")
    p = ctx.new_page()
    p.on("console", lambda m: m.type == "error" and "fonts" not in m.text and "401" not in m.text and errors.append("console: " + m.text))
    p.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
    p.on("response", lambda r: r.status >= 400 and not r.url.endswith("/api/auth/login") and errors.append(f"{r.status} {r.request.method} {r.url}"))

    def login(u, pw_):
        p.goto(B + "/login")
        p.get_by_label("Логин").fill(u); p.get_by_label("Пароль").fill(pw_)
        p.get_by_role("button", name="Войти").click()
        expect(p.get_by_role("link", name="+ Новый заказ")).to_be_visible()

    def logout():
        p.get_by_role("button", name="Выйти").click()
        expect(p.get_by_role("button", name="Войти")).to_be_visible()

    # 1. админ, каталог
    p.goto(B + "/login"); shot(p, "00-login")
    bad = p.get_by_label("Логин"); bad.fill(ADMIN); p.get_by_label("Пароль").fill("wrong")
    p.get_by_role("button", name="Войти").click()
    expect(p.get_by_text("Неверный логин или пароль")).to_be_visible()
    login(ADMIN, ADMIN_PW)
    p.goto(B + "/services"); expect(p.get_by_text("Дубликат обычного ключа")).to_be_visible(); shot(p, "07-services-admin")

    # 2. сотрудник и клиент
    p.goto(B + "/admin/users")
    p.get_by_label("ФИО").fill("Алия Сеитова"); p.get_by_label("Логин").fill("aliya")
    p.get_by_label("Пароль (от 8 символов)").fill("Aliya12345")
    p.get_by_role("button", name="Добавить").click()
    expect(p.get_by_role("cell", name="aliya", exact=True)).to_be_visible(); shot(p, "10-users")
    p.goto(B + "/clients")
    p.get_by_label("Имя").fill("Ержан Сапаров"); p.get_by_label("Телефон").fill("8 701 123-45-67")
    p.get_by_role("button", name="Добавить").click()
    expect(p.get_by_role("cell", name="+7 701 123-45-67")).to_be_visible()
    logout()
    login("aliya", "Aliya12345")
    expect(p.get_by_role("link", name="Статистика")).to_have_count(0)
    p.goto(B + "/stats"); expect(p.get_by_text("Недостаточно прав")).to_be_visible()

    # 3. быстрый заказ и заказ с клиентом
    p.goto(B + "/orders/new")
    p.get_by_label("Быстрый заказ без клиента").check()
    row = p.locator("tr", has_text="Дубликат обычного ключа"); row.get_by_role("button", name="Больше").click()
    p.get_by_role("button", name="Создать заказ").click()
    expect(p.get_by_text("Без карточки клиента")).to_be_visible()
    quick_url = p.url

    p.goto(B + "/orders/new")
    p.get_by_label("Поиск клиента по имени или телефону").fill("701 123")
    p.get_by_text("Ержан Сапаров").click()
    row = p.locator("tr", has_text="Дубликат обычного ключа")
    row.get_by_role("button", name="Больше").click(); row.get_by_role("button", name="Больше").click()
    p.locator("tr", has_text="Программирование домофонного ключа").get_by_role("button", name="Больше").click()
    p.get_by_label("Срок готовности").press_sequentially("05122026")
    expect(p.get_by_text("3 100 ₸").last).to_be_visible(); shot(p, "03-order-new")
    p.get_by_role("button", name="Создать заказ").click()
    expect(p.get_by_role("heading", name=re.compile("Заказ №"))).to_be_visible()
    order_url = p.url
    expect(p.get_by_text("3 100 ₸").first).to_be_visible()

    # 4-5. статусы, выдача без оплаты запрещена
    p.get_by_role("button", name="Взять в работу").click()
    expect(p.locator(".badge", has_text="В работе")).to_be_visible()
    p.get_by_role("button", name="Отметить готовым").click()
    expect(p.locator("h1 ~ .badge", has_text="Готов")).to_be_visible()
    expect(p.get_by_role("button", name="Выдать клиенту")).to_be_disabled()
    expect(p.get_by_text("Выдать можно только после оплаты")).to_be_visible()
    expect(p.get_by_role("button", name="Отменить заказ")).to_be_disabled()
    shot(p, "04-order-card")
    p.get_by_role("button", name="Отметить оплату").click()
    expect(p.get_by_role("button", name="Выдать клиенту")).to_be_enabled()
    p.get_by_role("button", name="Выдать клиенту").click()
    expect(p.get_by_text("Заказ выдан клиенту.")).to_be_visible()
    expect(p.get_by_text("Статус изменён на «Выдан»")).to_be_visible()

    # переделка
    p.get_by_role("button", name="Оформить переделку").click()
    p.get_by_label(re.compile("Причина переделки")).fill("Ключ не подошёл к замку")
    shot(p, "06-order-rework")
    p.get_by_role("button", name="+ Создать переделку").click()
    expect(p.get_by_text(re.compile("Переделка по заказу № \\d+: Ключ не подошёл к замку"))).to_be_visible()
    expect(p.locator(".total").first).to_have_text("0 ₸")

    # список и главная
    p.goto(B + "/orders"); expect(p.get_by_text("Найдено: 3")).to_be_visible()
    p.get_by_label("Создан с").press_sequentially("01012020"); p.get_by_label("по", exact=True).press_sequentially("31122020")
    expect(p.get_by_text("Найдено: 0")).to_be_visible(); p.get_by_role("button", name="Сбросить").click()
    expect(p.get_by_text("Найдено: 3")).to_be_visible(); shot(p, "02-orders")
    p.goto(B + "/"); expect(p.locator(".counter")).to_have_count(4); expect(p.locator("tbody tr")).to_have_count(3); shot(p, "01-home")
    logout()

    # 6-7. админ: статистика, новая цена не меняет старый заказ
    login(ADMIN, ADMIN_PW)
    p.goto(B + "/stats"); expect(p.get_by_text("Выручка (оплаченные)")).to_be_visible(); expect(p.locator(".bar")).to_have_count(5); shot(p, "05-stats")
    p.goto(B + "/services")
    p.locator("tr", has_text="Дубликат обычного ключа").get_by_role("button", name="Изменить").click()
    p.get_by_label("Цена", exact=True).fill("900"); p.get_by_role("button", name="Сохранить").click()
    expect(p.locator("tr", has_text="Дубликат обычного ключа").get_by_text("900 ₸")).to_be_visible()
    p.goto(order_url); expect(p.get_by_text("800 ₸").first).to_be_visible(); expect(p.locator(".total").first).to_have_text("3 100 ₸")
    p.goto(B + "/"); expect(p.locator(".counter")).to_have_count(4); expect(p.get_by_text("оплачено сегодня")).to_be_visible(); shot(p, "01-home-admin")
    br.close()

print("ERRORS:", errors if errors else "нет")
print("OK" if not errors else "FAIL")
