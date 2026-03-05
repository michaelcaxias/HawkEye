import { SlashCommandBuilder, ChatInputCommandInteraction } from 'discord.js';
import * as crypto from 'crypto';
import { monitorQueue, connection, syncRepeatableJobs } from '../queue';
import { MonitorJobData } from '../../../shared/types';

export const data = new SlashCommandBuilder()
    .setName('monitor')
    .setDescription('Monitor a website for changes')
    .addStringOption(option =>
        option.setName('url')
            .setDescription('URL to monitor')
            .setRequired(true))
    .addStringOption(option =>
        option.setName('selector')
            .setDescription('CSS Selector to hash')
            .setRequired(true));

export async function execute(interaction: ChatInputCommandInteraction) {
    const url = interaction.options.getString('url', true);
    const selector = interaction.options.getString('selector', true);

    const webhookExists = await connection.get('hawkeye:config:webhookUrl');
    if (!webhookExists) {
        return interaction.reply({ content: '⚠️ Nenhum Webhook global configurado! Use `/config` primeiro para definir o canal de alertas.', ephemeral: true });
    }

    const jobData: MonitorJobData = { url, selector, interval: 10 };
    const monitorId = crypto.createHash('md5').update(url + selector).digest('hex');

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
