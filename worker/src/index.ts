import { Worker, Job } from 'bullmq';
import puppeteer from 'puppeteer-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
import Redis from 'ioredis';
import axios from 'axios';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as dotenv from 'dotenv';
import FormData from 'form-data';
import { MonitorJobData } from '../../shared/types';

dotenv.config();

puppeteer.use(StealthPlugin());

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
const redis = new Redis(REDIS_URL);

// Create temp directory for screenshots
const tmpDir = path.join(__dirname, '..', 'tmp');
if (!fs.existsSync(tmpDir)) {
    fs.mkdirSync(tmpDir, { recursive: true });
}

const processJob = async (job: Job<MonitorJobData>) => {
    const { url, selector, webhookUrl } = job.data;
    console.log(`Processing job ${job.id} for ${url}`);

    const browser = await puppeteer.launch({
        executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined, // Useful if we use system chromium
        headless: true,
        args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-gpu',
        ]
    });

    try {
        const page = await browser.newPage();
        // Set viewport
        await page.setViewport({ width: 1280, height: 800 });

        // Navigate and wait for network to be idle
        await page.goto(url, { waitUntil: 'networkidle2', timeout: 30000 });

        // Wait for the selector to appear
        await page.waitForSelector(selector, { timeout: 15000 });

        // Extract HTML content of the selector
        const elementHTML = await page.$eval(selector, (el) => el.innerHTML);

        // Calculate MD5
        const hash = crypto.createHash('md5').update(elementHTML).digest('hex');

        const redisKey = `hawkeye:hash:${url}:${selector}`;
        const previousHash = await redis.get(redisKey);

        if (previousHash !== hash) {
            console.log(`[${job.id}] Change detected! Hash changed from ${previousHash} to ${hash}.`);

            // Take screenshots
            const fullPagePath = path.join(tmpDir, `full_${job.id}.png`);
            const elementPath = path.join(tmpDir, `elem_${job.id}.png`);

            // Full page screenshot
            await page.screenshot({ path: fullPagePath, fullPage: true });

            // Element screenshot
            const element = await page.$(selector);
            if (element) {
                await element.screenshot({ path: elementPath });
            }

            // Prepare Discord Webhook payload
            const form = new FormData();
            form.append('payload_json', JSON.stringify({
                content: `🚨 **Alteração Detectada!**\n**URL:** ${url}\n**Seletor:** \`${selector}\``
            }));

            form.append('file1', fs.createReadStream(fullPagePath), 'full_page.png');
            if (fs.existsSync(elementPath)) {
                form.append('file2', fs.createReadStream(elementPath), 'element.png');
            }

            // Send to webhook
            await axios.post(webhookUrl, form, {
                headers: form.getHeaders()
            });

            console.log(`[${job.id}] Webhook sent successfully.`);

            // Update Redis hash
            await redis.set(redisKey, hash);

            // Cleanup
            fs.unlinkSync(fullPagePath);
            if (fs.existsSync(elementPath)) fs.unlinkSync(elementPath);

        } else {
            console.log(`[${job.id}] No changes detected.`);
        }

    } catch (error) {
        console.error(`[${job.id}] Error:`, error);
        throw error;
    } finally {
        await browser.close();
    }
};

const workerConfig = new Redis(REDIS_URL, { maxRetriesPerRequest: null });

const worker = new Worker('monitorQueue', processJob, {
    connection: workerConfig,
    concurrency: 2
});

worker.on('failed', (job, err) => {
    console.error(`Job ${job?.id} failed with error ${err.message}`);
});

console.log('Worker is running and waiting for jobs...');
