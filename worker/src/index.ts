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
    const { url, selector } = job.data;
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

        try {
            // Navigate and wait for DOM to be loaded
            await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });

            // Wait for the selector to appear
            await page.waitForSelector(selector, { timeout: 15000 });

            // Extract HTML content of the selector
            const elementHTML = await page.$eval(selector, (el) => el.innerHTML);

            // Calculate MD5
            const hash = crypto.createHash('md5').update(elementHTML).digest('hex');

            const redisKey = `hawkeye:hash:${url}:${selector}`;
            const previousHash = await redis.get(redisKey);

            const force = job.data.force === true;

            if (force || previousHash !== hash) {
                if (force) {
                    console.log(`[${job.id}] Forced check executed.`);
                } else {
                    console.log(`[${job.id}] Change detected! Hash changed from ${previousHash} to ${hash}.`);
                }

                // Take screenshots
                const fullPagePath = path.join(tmpDir, `full_${job.id}.png`);
                const elementPath = path.join(tmpDir, `elem_${job.id}.png`);

                // Full page screenshot
                await page.screenshot({ path: fullPagePath, fullPage: true });

                // Element screenshot
                const element = await page.$(selector);
                let elementPathExists = false;
                if (element) {
                    await element.screenshot({ path: elementPath });
                    elementPathExists = true;
                }

                const globalWebhookUrl = await redis.get('hawkeye:config:webhookUrl');
                if (!globalWebhookUrl) {
                    console.log(`[${job.id}] Missing global webhook URL. Skipping Discord notification.`);
                    fs.unlinkSync(fullPagePath);
                    if (elementPathExists) fs.unlinkSync(elementPath);
                    return;
                }

                // Prepare Discord Webhook payload
                const form = new FormData();
                const messageContent = force
                    ? `🚀 **Forced Check!**\n**URL:** ${url}\n**Selector:** \`${selector}\``
                    : `🚨 **Alteração Detectada!**\n**URL:** ${url}\n**Seletor:** \`${selector}\``;

                form.append('payload_json', JSON.stringify({
                    content: messageContent
                }));

                form.append('file1', fs.createReadStream(fullPagePath), 'full_page.png');
                if (fs.existsSync(elementPath)) {
                    form.append('file2', fs.createReadStream(elementPath), 'element.png');
                }

                // Send to webhook
                try {
                    await axios.post(globalWebhookUrl, form, {
                        headers: form.getHeaders()
                    });
                    console.log(`[${job.id}] Webhook sent successfully.`);
                } catch (webhookErr: any) {
                    console.error(`[${job.id}] Error sending webhook: ${webhookErr.message}`);
                }

                // Update Redis hash
                await redis.set(redisKey, hash);

                // Cleanup
                fs.unlinkSync(fullPagePath);
                if (elementPathExists) fs.unlinkSync(elementPath);

            } else {
                console.log(`[${job.id}] No changes detected.`);
            }
        } catch (err: any) {
            console.error(`[${job.id}] Navigation or selector error:`, err.message);

            // Take screenshot to show the current page state
            const errorPath = path.join(tmpDir, `error_${job.id}.png`);
            await page.screenshot({ path: errorPath, fullPage: true });

            const globalWebhookUrlError = await redis.get('hawkeye:config:webhookUrl');
            if (globalWebhookUrlError) {
                const form = new FormData();
                form.append('payload_json', JSON.stringify({
                    content: `⚠️ **Erro na Verificação!**\nOcorreu um timeout ao acessar a página ou o seletor não pôde ser encontrado!\n**URL:** ${url}\n**Seletor:** \`${selector}\`\n**Detalhe:** ${err.message}`
                }));
                form.append('file1', fs.createReadStream(errorPath), 'error.png');

                try {
                    await axios.post(globalWebhookUrlError, form, {
                        headers: form.getHeaders()
                    });
                } catch (webhookErr: any) {
                    console.error(`[${job.id}] Error sending error webhook: ${webhookErr.message}`);
                }
            } else {
                console.log(`[${job.id}] Missing global webhook URL. Cannot send error notification.`);
            }

            if (fs.existsSync(errorPath)) fs.unlinkSync(errorPath);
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
