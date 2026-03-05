import { Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder, ActionRowBuilder, StringSelectMenuBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle, Interaction } from 'discord.js';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import * as dotenv from 'dotenv';
import * as crypto from 'crypto';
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
        .setDescription('Clear all current monitoring schedules and queues'),
    new SlashCommandBuilder()
        .setName('monitors')
        .setDescription('List and manage active monitors')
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

async function syncRepeatableJobs() {
    const repeatableJobs = await monitorQueue.getRepeatableJobs();
    for (const job of repeatableJobs) {
        await monitorQueue.removeRepeatableByKey(job.key);
    }
    const monitors = await connection.hgetall('hawkeye:monitors');
    for (const dataStr of Object.values(monitors)) {
        const data = JSON.parse(dataStr);
        await monitorQueue.add('check-website-repeticao', data, {
            repeat: { every: 10 * 60 * 1000 }
        });
    }
}

client.on('interactionCreate', async (interaction: Interaction) => {
    if (interaction.isChatInputCommand()) {
        if (interaction.commandName === 'monitor') {
            const url = interaction.options.getString('url', true);
            const selector = interaction.options.getString('selector', true);
            const webhookUrl = interaction.options.getString('webhook', true);

            const jobData: MonitorJobData = { url, selector, webhookUrl };
            const monitorId = crypto.createHash('md5').update(url + selector + webhookUrl).digest('hex');

            try {
                console.log(`[Bot] Agendando monitoramento para: ${url} (${selector})`);
                await connection.hset('hawkeye:monitors', monitorId, JSON.stringify(jobData));
                await monitorQueue.add('check-website-imediato', jobData);
                await syncRepeatableJobs();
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
                await connection.del('hawkeye:monitors');
                await monitorQueue.resume();
                await interaction.reply({ content: '🧹 Todas as filas e agendamentos foram limpos.', ephemeral: true });
            } catch (e) {
                console.error(e);
                await interaction.reply({ content: 'Erro ao limpar a fila.', ephemeral: true });
            }
        }

        if (interaction.commandName === 'monitors') {
            const monitors = await connection.hgetall('hawkeye:monitors');
            const keys = Object.keys(monitors);

            if (keys.length === 0) {
                await interaction.reply({ content: 'Nenhum monitor ativo no momento.', ephemeral: true });
                return;
            }

            const options = keys.slice(0, 25).map(id => {
                const data = JSON.parse(monitors[id]);
                return {
                    label: data.url.length > 50 ? data.url.substring(0, 47) + '...' : data.url,
                    description: `Selector: ${data.selector.substring(0, 50)}`,
                    value: id
                };
            });

            const select = new StringSelectMenuBuilder()
                .setCustomId('select_monitor')
                .setPlaceholder('Selecione um monitor para gerenciar')
                .addOptions(options);

            const row = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select);

            await interaction.reply({
                content: 'Selecione abaixo o monitor que deseja gerenciar:',
                components: [row],
                ephemeral: true
            });
        }
    } else if (interaction.isStringSelectMenu()) {
        if (interaction.customId === 'select_monitor') {
            const monitorId = interaction.values[0];
            const dataStr = await connection.hget('hawkeye:monitors', monitorId);

            if (!dataStr) {
                await interaction.reply({ content: 'Monitor não encontrado. Talvez já tenha sido deletado.', ephemeral: true });
                return;
            }

            const data = JSON.parse(dataStr);

            const btnForce = new ButtonBuilder()
                .setCustomId(`force_${monitorId}`)
                .setLabel('Print Forçado')
                .setStyle(ButtonStyle.Primary);

            const btnEdit = new ButtonBuilder()
                .setCustomId(`edit_${monitorId}`)
                .setLabel('Alterar Link')
                .setStyle(ButtonStyle.Secondary);

            const btnDelete = new ButtonBuilder()
                .setCustomId(`delete_${monitorId}`)
                .setLabel('Deletar Monitor')
                .setStyle(ButtonStyle.Danger);

            const row = new ActionRowBuilder<ButtonBuilder>().addComponents(btnForce, btnEdit, btnDelete);

            await interaction.update({
                content: `**Monitor Selecionado:**\n**URL:** ${data.url}\n**Seletor:** \`${data.selector}\`\n\nO que deseja fazer?`,
                components: [row]
            });
        }
    } else if (interaction.isButton()) {
        const [action, id] = interaction.customId.split('_');

        if (action === 'force') {
            const dataStr = await connection.hget('hawkeye:monitors', id);
            if (!dataStr) return interaction.reply({ content: 'Monitor não encontrado!', ephemeral: true });

            const data = JSON.parse(dataStr);
            console.log(`[Bot] Forcing check via button: ${data.url}`);
            await monitorQueue.add('force-check-website', { ...data, force: true });
            await interaction.reply({ content: '🚀 Verificação forçada encaminhada para a fila!', ephemeral: true });
        }

        if (action === 'delete') {
            await connection.hdel('hawkeye:monitors', id);
            await syncRepeatableJobs();
            await interaction.reply({ content: '🗑️ Monitor deletado com sucesso!', ephemeral: true });
        }

        if (action === 'edit') {
            const dataStr = await connection.hget('hawkeye:monitors', id);
            if (!dataStr) return interaction.reply({ content: 'Monitor não encontrado!', ephemeral: true });
            const data = JSON.parse(dataStr);

            const modal = new ModalBuilder()
                .setCustomId(`modal_edit_${id}`)
                .setTitle('Editar Monitor');

            const urlInput = new TextInputBuilder()
                .setCustomId('urlInput')
                .setLabel('Nova URL')
                .setStyle(TextInputStyle.Short)
                .setValue(data.url)
                .setRequired(true);

            const selectorInput = new TextInputBuilder()
                .setCustomId('selectorInput')
                .setLabel('Novo Seletor')
                .setStyle(TextInputStyle.Short)
                .setValue(data.selector)
                .setRequired(true);

            modal.addComponents(
                new ActionRowBuilder<TextInputBuilder>().addComponents(urlInput),
                new ActionRowBuilder<TextInputBuilder>().addComponents(selectorInput)
            );

            await interaction.showModal(modal);
        }
    } else if (interaction.isModalSubmit()) {
        if (interaction.customId.startsWith('modal_edit_')) {
            const id = interaction.customId.replace('modal_edit_', '');
            const newUrl = interaction.fields.getTextInputValue('urlInput');
            const newSelector = interaction.fields.getTextInputValue('selectorInput');

            const oldDataStr = await connection.hget('hawkeye:monitors', id);
            if (oldDataStr) {
                const oldData = JSON.parse(oldDataStr);
                const newData: MonitorJobData = { url: newUrl, selector: newSelector, webhookUrl: oldData.webhookUrl };
                const newId = crypto.createHash('md5').update(newUrl + newSelector + oldData.webhookUrl).digest('hex');

                await connection.hdel('hawkeye:monitors', id); // Remove old
                await connection.hset('hawkeye:monitors', newId, JSON.stringify(newData)); // Set new
                await syncRepeatableJobs();

                await interaction.reply({ content: `✅ Monitor atualizado com sucesso!\n**Nova URL:** ${newUrl}\n**Novo Seletor:** \`${newSelector}\``, ephemeral: true });
            } else {
                await interaction.reply({ content: 'O monitor original não foi encontrado para edição.', ephemeral: true });
            }
        }
    }
});

client.login(DISCORD_TOKEN);

