import { Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder } from 'discord.js';
import { Queue } from 'bullmq';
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
const monitorQueue = new Queue('monitorQueue', {
    connection: {
        url: REDIS_URL,
    },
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
                .setRequired(true))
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
            await monitorQueue.add('check-website', jobData, {
                repeat: {
                    every: 10 * 60 * 1000 // Every 10 minutes
                }
            });

            await interaction.reply(`Monitoramento agendado! \nURL: ${url}\nSeletor: ${selector}`);
        } catch (e) {
            console.error(e);
            await interaction.reply({ content: 'Erro ao agendar monitoramento.', ephemeral: true });
        }
    }
});

client.login(DISCORD_TOKEN);
