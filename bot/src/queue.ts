import { Queue } from 'bullmq';
import Redis from 'ioredis';
import * as dotenv from 'dotenv';

dotenv.config();

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';

export const connection = new Redis(REDIS_URL, { maxRetriesPerRequest: null });
export const monitorQueue = new Queue('monitorQueue', {
    connection
});

export async function syncRepeatableJobs() {
    const repeatableJobs = await monitorQueue.getRepeatableJobs();
    for (const job of repeatableJobs) {
        await monitorQueue.removeRepeatableByKey(job.key);
    }
    const monitors = await connection.hgetall('hawkeye:monitors');
    for (const dataStr of Object.values(monitors)) {
        const data = JSON.parse(dataStr);
        const intervalMs = (data.interval && data.interval >= 10) ? data.interval * 60 * 1000 : 10 * 60 * 1000;
        await monitorQueue.add('check-website-repeticao', data, {
            repeat: { every: intervalMs }
        });
    }
}
