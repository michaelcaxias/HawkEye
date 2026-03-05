import { SlashCommandBuilder, ChatInputCommandInteraction } from 'discord.js';
import { monitorQueue } from '../queue';
import { MonitorJobData } from '../../../shared/types';

export const data = new SlashCommandBuilder()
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
            .setRequired(true));

export async function execute(interaction: ChatInputCommandInteraction) {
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
