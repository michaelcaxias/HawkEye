import { Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder } from 'discord.js';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import * as dotenv from 'dotenv';
import { MonitorJobData } from '../../shared/types';

dotenv.config();

const DISCORD_TOKEN = process.env.DISCORD_TOKEN;
const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';

if (!DISCORD_TOKEN) {
    console.error("DISCORD_TOKEN is missing in environment variables!");
    process.exit(1);
}

// Initialize BullMQ Queue
const connection = new Redis(REDIS_URL, { maxRetriesPerRequest: null });
const monitorQueue = new Queue('monitorQueue', {
    connection
});

// Initialize Discord Client
const client = new Client({ intents: [GatewayIntentBits.Guilds] });

// Setup Slash Commands
const commands = [
    new SlashCommandBuilder()
        .setName('monitor')
        .setDescription('Monitor a website for changes')
        .addStringOption(option =>
            option.setName('url')
                .setDescription('URL to monitor')
                .setRequired(true))
        .addStringOption(option =>
            option.setName('selector')
                .setDescription('CSS Selector to hash')
                .setRequired(true))
        .addStringOption(option =>
            option.setName('webhook')
                .setDescription('Discord Webhook URL for alerts')
                .setRequired(true)),
    new SlashCommandBuilder()
        .setName('force-check')
        .setDescription('Force an immediate check regardless of changes')
        .addStringOption(option =>
            option.setName('url')
                .setDescription('URL to monitor')
                .setRequired(true))
        .addStringOption(option =>
            option.setName('selector')
                .setDescription('CSS Selector to hash')
                .setRequired(true))
        .addStringOption(option =>
            option.setName('webhook')
                .setDescription('Discord Webhook URL for alerts')
                .setRequired(true)),
    new SlashCommandBuilder()
        .setName('clear-jobs')
        .setDescription('Clear all current monitoring schedules and queues')
].map(command => command.toJSON());

const rest = new REST({ version: '10' }).setToken(DISCORD_TOKEN);

client.once('ready', async () => {
    console.log(`Bot logged in as ${client.user?.tag}`);

    try {
        console.log('Started refreshing application (/) commands.');
        await rest.put(
            Routes.applicationCommands(client.user?.id || ''),
            { body: commands },
        );
        console.log('Successfully reloaded application (/) commands.');
    } catch (error) {
        console.error(error);
    }
});

client.on('interactionCreate', async interaction => {
    if (!interaction.isChatInputCommand()) return;

    if (interaction.commandName === 'monitor') {
        const url = interaction.options.getString('url', true);
        const selector = interaction.options.getString('selector', true);
        const webhookUrl = interaction.options.getString('webhook', true);

        const jobData: MonitorJobData = { url, selector, webhookUrl };

        try {
            console.log(`[Bot] Agendando monitoramento para: ${url} (${selector})`);

            // Job imediato
            await monitorQueue.add('check-website-imediato', jobData);

            // Job de repetição
            await monitorQueue.add('check-website-repeticao', jobData, {
                repeat: {
                    every: 10 * 60 * 1000 // Every 10 minutes
                }
            });

            await interaction.reply(`✅ Monitoramento agendado e primeira verificação a caminho!\n**URL:** ${url}\n**Seletor:** \`${selector}\``);
        } catch (e) {
            console.error(e);
            await interaction.reply({ content: 'Erro ao agendar monitoramento.', ephemeral: true });
        }
    }

    if (interaction.commandName === 'force-check') {
        const url = interaction.options.getString('url', true);
        const selector = interaction.options.getString('selector', true);
        const webhookUrl = interaction.options.getString('webhook', true);

        const jobData: MonitorJobData = { url, selector, webhookUrl, force: true };

        try {
            console.log(`[Bot] Forcing check for: ${url} (${selector})`);
            await monitorQueue.add('force-check-website', jobData);
            await interaction.reply(`🚀 Forced check initiated!\n**URL:** ${url}\n**Selector:** \`${selector}\``);
        } catch (e) {
            console.error(e);
            await interaction.reply({ content: 'Failed to schedule forced check.', ephemeral: true });
        }
    }

    if (interaction.commandName === 'clear-jobs') {
        try {
            await monitorQueue.pause();
            await monitorQueue.drain();
            const repeatableJobs = await monitorQueue.getRepeatableJobs();
            for (const job of repeatableJobs) {
                await monitorQueue.removeRepeatableByKey(job.key);
            }
            await monitorQueue.resume();
            await interaction.reply({ content: '🧹 Todas as filas e agendamentos foram limpos.', ephemeral: true });
        } catch (e) {
            console.error(e);
            await interaction.reply({ content: 'Erro ao limpar a fila.', ephemeral: true });
        }
    }
});

client.login(DISCORD_TOKEN);
