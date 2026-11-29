process.env.KAFKAJS_NO_PARTITIONER_WARNING = '1';
import { Kafka, logLevel, type Consumer, type Producer, type SASLOptions } from 'kafkajs';
import { TOPIC_PREFIX } from './topics';
import { log, sleep } from './util';

/** Condense sandbox ACL: topics AND consumer groups must start with `swapstate_`. */
export function assertPrefix(name: string, kind: 'topic' | 'group') {
  if (!name.startsWith(TOPIC_PREFIX)) throw new Error(`Refusing ${kind} "${name}": must start with "${TOPIC_PREFIX}" (Condense ACL)`);
  return name;
}

export function createKafka(clientId: string): Kafka {
  const brokers = (process.env.KAFKA_BROKERS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!brokers.length) throw new Error('KAFKA_BROKERS is required');
  const protocol = (process.env.KAFKA_SECURITY_PROTOCOL ?? 'SASL_PLAINTEXT').toUpperCase();
  const mechanism = (process.env.KAFKA_SASL_MECHANISM ?? 'SCRAM-SHA-512').toLowerCase() as 'plain' | 'scram-sha-256' | 'scram-sha-512';
  const username = process.env.KAFKA_USERNAME ?? 'swapstate';
  const password = process.env.KAFKA_PASSWORD;
  if (!password) throw new Error('KAFKA_PASSWORD is required (never hardcode it)');
  const sasl = { mechanism, username, password } as SASLOptions;
  return new Kafka({
    clientId,
    brokers,
    ssl: protocol === 'SASL_SSL' || protocol === 'SSL',
    sasl,
    connectionTimeout: 10_000,
    authenticationTimeout: 10_000,
    requestTimeout: 30_000,
    retry: { initialRetryTime: 300, retries: 12, maxRetryTime: 30_000, factor: 0.2, multiplier: 2 },
    logLevel: logLevel.WARN,
  });
}

// ── graceful shutdown registry ────────────────────────────────────────────────────────────
const shutdownHooks: (() => Promise<void> | void)[] = [];
let shuttingDown = false;
export const stopping = () => shuttingDown;
export function onShutdown(fn: () => Promise<void> | void) {
  shutdownHooks.push(fn);
}
export function installSignalHandlers(service: string) {
  const go = async (sig: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log(service, `${sig} received — shutting down gracefully`);
    const t = setTimeout(() => process.exit(0), 8000);
    for (const h of shutdownHooks.reverse()) {
      try { await h(); } catch (e) { log(service, 'shutdown hook error', (e as Error).message); }
    }
    clearTimeout(t);
    process.exit(0);
  };
  process.on('SIGTERM', () => void go('SIGTERM'));
  process.on('SIGINT', () => void go('SIGINT'));
  process.on('unhandledRejection', (e) => log(service, 'unhandledRejection (non-fatal)', (e as Error)?.message ?? e));
  process.on('uncaughtException', (e) => log(service, 'uncaughtException (non-fatal)', e.message));
}

// ── producer with batching + exponential-backoff reconnect ────────────────────────────────
interface Queued { topic: string; key: string; value: string }

export class BatchedProducer {
  private producer: Producer;
  private queue: Queued[] = [];
  private connected = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private flushing = false;
  sent = 0;
  constructor(private kafka: Kafka, private service: string, private maxQueue = 20_000) {
    this.producer = kafka.producer({ allowAutoTopicCreation: false, retry: { retries: 8, initialRetryTime: 300 } });
  }

  async connect() {
    let attempt = 0;
    while (!shuttingDown) {
      try {
        await this.producer.connect();
        this.connected = true;
        this.producer.on(this.producer.events.DISCONNECT, () => { this.connected = false; log(this.service, 'producer disconnected — will reconnect'); void this.reconnect(); });
        break;
      } catch (e) {
        const wait = Math.min(30_000, 500 * 2 ** attempt++);
        log(this.service, `producer connect failed (${(e as Error).message}) — retry in ${wait}ms`);
        await sleep(wait);
      }
    }
    this.timer = setInterval(() => void this.flush(), 100);
    onShutdown(async () => {
      if (this.timer) clearInterval(this.timer);
      await this.flush();
      await this.producer.disconnect();
    });
  }

  private reconnecting = false;
  private async reconnect() {
    if (this.reconnecting || shuttingDown) return;
    this.reconnecting = true;
    let attempt = 0;
    while (!this.connected && !shuttingDown) {
      try { await this.producer.connect(); this.connected = true; log(this.service, 'producer reconnected'); }
      catch (e) { const w = Math.min(30_000, 500 * 2 ** attempt++); log(this.service, `reconnect failed (${(e as Error).message}) retry ${w}ms`); await sleep(w); }
    }
    this.reconnecting = false;
  }

  /** queue a JSON message. Topic prefix is validated up-front. */
  publish(topic: string, key: string, value: unknown) {
    assertPrefix(topic, 'topic');
    if (this.queue.length >= this.maxQueue) this.queue.splice(0, 1000); // shed oldest on sustained outage
    this.queue.push({ topic, key, value: JSON.stringify(value) });
  }

  async flush() {
    if (this.flushing || !this.connected || !this.queue.length) return;
    this.flushing = true;
    const batch = this.queue.splice(0, 2000);
    try {
      const byTopic = new Map<string, { key: string; value: string }[]>();
      for (const m of batch) {
        if (!byTopic.has(m.topic)) byTopic.set(m.topic, []);
        byTopic.get(m.topic)!.push({ key: m.key, value: m.value });
      }
      await this.producer.sendBatch({ acks: 1, topicMessages: [...byTopic].map(([topic, messages]) => ({ topic, messages })) });
      this.sent += batch.length;
    } catch (e) {
      this.queue.unshift(...batch); // retry on next tick
      log(this.service, `send failed (${(e as Error).message}) — ${this.queue.length} queued`);
    } finally {
      this.flushing = false;
    }
  }
}

// ── consumer with crash recovery ──────────────────────────────────────────────────────────
export interface InMsg<T = unknown> {
  topic: string;
  partition: number;
  key: string | null;
  value: T;
  offset: string;
  timestamp: number;
}

export interface ConsumerHandle {
  /** total offset lag across all assigned partitions, from the latest processed batches */
  lag(): number;
  stop(): Promise<void>;
}

export function runConsumer(opts: {
  kafka: Kafka;
  service: string;
  groupId: string;
  topics: string[];
  onMessage: (m: InMsg) => void | Promise<void>;
  onMalformed?: (topic: string) => void;
}): ConsumerHandle {
  assertPrefix(opts.groupId, 'group');
  opts.topics.forEach((t) => assertPrefix(t, 'topic'));
  const lags = new Map<string, number>();
  let stopped = false;
  let consumer: Consumer | null = null;

  const loop = async () => {
    let attempt = 0;
    while (!stopped && !shuttingDown) {
      let crashed!: () => void;
      const crash = new Promise<void>((r) => (crashed = r));
      try {
        consumer = opts.kafka.consumer({
          groupId: opts.groupId,
          allowAutoTopicCreation: false,
          sessionTimeout: 30_000,
          heartbeatInterval: 3_000,
          maxWaitTimeInMs: 250,
          retry: { retries: 10, initialRetryTime: 300 },
        });
        consumer.on(consumer.events.CRASH, (e) => { log(opts.service, `consumer crash: ${e.payload.error?.message}`); crashed(); });
        consumer.on(consumer.events.END_BATCH_PROCESS, (e) => lags.set(`${e.payload.topic}:${e.payload.partition}`, Number(e.payload.offsetLag) || 0));
        await consumer.connect();
        for (const t of opts.topics) await consumer.subscribe({ topic: t, fromBeginning: false });
        await consumer.run({
          eachMessage: async ({ topic, partition, message }) => {
            let value: unknown;
            try {
              value = JSON.parse(message.value?.toString('utf8') ?? 'null');
            } catch {
              opts.onMalformed?.(topic);
              return; // malformed payload: count + skip, never crash
            }
            try {
              await opts.onMessage({ topic, partition, key: message.key?.toString('utf8') ?? null, value, offset: message.offset, timestamp: Number(message.timestamp) });
            } catch (e) {
              log(opts.service, `handler error on ${topic}: ${(e as Error).message}`); // per-message isolation
            }
          },
        });
        log(opts.service, `consuming ${opts.topics.join(', ')} as ${opts.groupId}`);
        attempt = 0;
        await crash;
      } catch (e) {
        log(opts.service, `consumer setup failed: ${(e as Error).message}`);
      }
      try { await consumer?.disconnect(); } catch { /* ignore */ }
      if (stopped || shuttingDown) break;
      const wait = Math.min(30_000, 1000 * 2 ** attempt++);
      log(opts.service, `restarting consumer in ${wait}ms`);
      await sleep(wait);
    }
  };
  void loop();

  const handle: ConsumerHandle = {
    lag: () => [...lags.values()].reduce((a, b) => a + b, 0),
    stop: async () => { stopped = true; try { await consumer?.disconnect(); } catch { /* ignore */ } },
  };
  onShutdown(() => handle.stop());
  return handle;
}
