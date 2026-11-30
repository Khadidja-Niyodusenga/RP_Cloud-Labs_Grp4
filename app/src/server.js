const { createApp } = require('./app');
const { createSessionService } = require('./sessionService');
const { createDb } = require('./db');
const { createCache } = require('./cache');
const { createPublisher } = require('./events');

async function main() {
  const db = createDb(process.env.DATABASE_URL || 'postgresql://rpcloud:rpcloud@db:5432/rpcloud');
  const cache = createCache(process.env.REDIS_URL || 'redis://redis:6379');
  const publisher = await createPublisher(process.env.KAFKA_BROKERS || 'kafka:9092');
  const app = createApp({ sessionService: createSessionService({ db, cache, publisher }) });
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`Tool-Session Service on :${port}`));
}

main().catch((err) => { console.error('Startup failed', err); process.exit(1); });
