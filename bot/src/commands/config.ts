import { SlashCommandBuilder, ChatInputCommandInteraction, ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { connection } from '../queue';

export const data = new SlashCommandBuilder()
    .setName('config')
    .setDescription('Configure HawkEye global settings');

export async function execute(interaction: ChatInputCommandInteraction) {
    const btnClear = new ButtonBuilder()
        .setCustomId('config_clear')
        .setLabel('Limpar Monitores')
        .setStyle(ButtonStyle.Danger);

    const btnWebhook = new ButtonBuilder()
        .setCustomId('config_webhook')
        .setLabel('Configurar Webhook')
        .setStyle(ButtonStyle.Primary);

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(btnClear, btnWebhook);

    const currentWebhook = await connection.get('hawkeye:config:webhookUrl');
    const webhookStatus = currentWebhook ? `✅ Configurado` : `❌ Não configurado`;

    await interaction.reply({
        content: `**Painel de Configuração - HawkEye**\n\n**Status do Webhook:** ${webhookStatus}\n\nO que deseja fazer?`,
        components: [row],
        ephemeral: true
    });
}
