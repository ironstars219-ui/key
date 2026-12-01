// Запуск автотестов API на ОТДЕЛЬНОЙ базе TEST_DATABASE_URL:
// к ней применяются миграции, рабочая база не трогается.
// Тесты сами удаляют созданные ими записи.
import 'dotenv/config';
import { execSync } from 'node:child_process';

const url = process.env.TEST_DATABASE_URL;
if (!url) {
  console.error('Задайте TEST_DATABASE_URL в .env (отдельная база для тестов)');
  process.exit(1);
}
if (url === process.env.DATABASE_URL) {
  console.error('TEST_DATABASE_URL совпадает с DATABASE_URL: тесты нужно запускать на отдельной базе');
  process.exit(1);
}

const env = { ...process.env, DATABASE_URL: url, NODE_ENV: 'test' };
execSync('npx prisma migrate deploy', { stdio: 'inherit', env });
execSync('node --test --test-concurrency=1 tests/api.test.js', { stdio: 'inherit', env });
